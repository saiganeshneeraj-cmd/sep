// Study Groups — join with a code, share files, compare progress, see who is strong where.
//
// Data lives in backend/lib/store.js (Redis on Vercel, memory locally), so every serverless
// instance sees the same groups. Each group is one JSON document; each shared file is stored
// under its own key as base64 so the group document stays small.
const express = require('express');
const crypto = require('crypto');
const store = require('../lib/store');

const router = express.Router();

const MB = 1024 * 1024;
// Vercel limits request bodies to ~4.5 MB and a KV value/request is also capped, so files are
// kept small. Override with SG_MAX_FILE_MB in the environment if your KV plan allows more.
const MAX_FILE_BYTES = Math.min(Math.max(Number(process.env.SG_MAX_FILE_MB) || 1, 0.1), 3) * MB;
const MAX_FILES = 20;     // per group
const MAX_MEMBERS = 30;   // per group
const MAX_SUBJECTS = 12;
const IDLE_SECONDS = 7 * 24 * 3600; // groups nobody touches for 7 days expire automatically
const BLOCKED_EXT = /\.(exe|bat|cmd|sh|msi|scr|com|vbs|js|jar|apk|dll|ps1)$/i;

// ---------- helpers ----------
const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);
const newId = () => crypto.randomBytes(6).toString('hex');
const newToken = () => crypto.randomBytes(16).toString('hex');
const groupKey = code => `sg:g:${code}`;
const fileKey = (code, fid) => `sg:f:${code}:${fid}`;
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

async function newCode() {
  for (let i = 0; i < 20; i++) {
    const c = crypto.randomBytes(4).toString('hex').slice(0, 6).toUpperCase();
    if (!(await store.get(groupKey(c)))) return c;
  }
  throw new Error('code generation failed');
}

async function loadGroup(code) {
  const raw = await store.get(groupKey(code));
  return raw ? JSON.parse(raw) : null;
}

async function saveGroup(g) {
  g.lastActive = Date.now();
  await store.set(groupKey(g.code), JSON.stringify(g), IDLE_SECONDS);
}

// subjects: [{name, pct}] — pct is 0-100
function cleanSubjects(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const s of list.slice(0, MAX_SUBJECTS)) {
    const name = clean(s && s.name, 40);
    const pct = Number(s && s.pct);
    if (!name || !isFinite(pct)) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, pct: Math.max(0, Math.min(100, Math.round(pct))) });
  }
  return out;
}
const average = subs => subs.length ? Math.round(subs.reduce((a, s) => a + s.pct, 0) / subs.length) : 0;

// Load a group and the member who owns `x-member-token`. Sends the error response itself.
async function auth(req, res) {
  const code = String(req.params.code || '').toUpperCase();
  const g = await loadGroup(code);
  if (!g) { res.status(404).json({ error: 'Group not found. Check the code.' }); return null; }
  const token = req.get('x-member-token') || req.query.token;
  const me = token ? g.members.find(m => m.token === token) : null;
  if (!me) { res.status(401).json({ error: 'You are not a member of this group. Join with the code first.' }); return null; }
  return { g, me };
}

// "Who is strong in which subject"
function buildStrengths(g) {
  const bySubject = new Map(); // lowercase name -> {name, entries}
  for (const m of g.members) {
    for (const s of m.subjects) {
      const k = s.name.toLowerCase();
      if (!bySubject.has(k)) bySubject.set(k, { name: s.name, entries: [] });
      bySubject.get(k).entries.push({ id: m.id, name: m.name, pct: s.pct });
    }
  }
  const subjects = [];
  for (const { name, entries } of bySubject.values()) {
    entries.sort((a, b) => b.pct - a.pct || a.name.localeCompare(b.name));
    const top = entries[0].pct;
    const strongest = entries.filter(e => e.pct === top).map(e => e.name);   // ties allowed
    const low = entries[entries.length - 1];
    const needsHelp = entries.length > 1 && low.pct < top ? low.name : null;
    subjects.push({
      name,
      compared: entries.length > 1,                 // "strongest" only means something with 2+ students
      strongest, strongestPct: top,
      needsHelp, needsHelpPct: needsHelp ? low.pct : null,
      ranking: entries
    });
  }
  subjects.sort((a, b) => a.name.localeCompare(b.name));

  const strongIn = {};
  for (const m of g.members) strongIn[m.id] = [];
  for (const s of subjects) {
    if (!s.compared) continue;
    for (const e of s.ranking) if (e.pct === s.strongestPct) strongIn[e.id].push(s.name);
  }
  return { subjects, strongIn };
}

function publicView(g, me) {
  const { subjects, strongIn } = buildStrengths(g);
  const members = g.members
    .map(m => ({
      id: m.id, name: m.name, branch: m.branch, avg: m.avg, subjects: m.subjects,
      isOwner: m.id === g.ownerId, isMe: m.id === me.id,
      strongIn: strongIn[m.id] || [], updatedAt: m.updatedAt
    }))
    .sort((a, b) => b.avg - a.avg || a.name.localeCompare(b.name));
  const groupAvg = members.length ? Math.round(members.reduce((a, m) => a + m.avg, 0) / members.length) : 0;
  return {
    code: g.code, name: g.name, createdAt: g.createdAt, groupAvg,
    members, strengths: subjects,
    files: g.files.map(f => ({
      id: f.id, name: f.name, size: f.size, uploaderName: f.uploaderName,
      mine: f.uploaderId === me.id, at: f.at
    })),
    limits: { maxFileBytes: MAX_FILE_BYTES, maxFiles: MAX_FILES, maxMembers: MAX_MEMBERS },
    me: { id: me.id, isOwner: me.id === g.ownerId }
  };
}

function addMember(g, name, branch, subjects) {
  const subs = cleanSubjects(subjects);
  const m = {
    id: newId(), token: newToken(), name, branch,
    subjects: subs, avg: average(subs), joinedAt: Date.now(), updatedAt: Date.now()
  };
  g.members.push(m);
  return m;
}

// ---------- routes ----------
router.post('/create', wrap(async (req, res) => {
  const groupName = clean(req.body.groupName, 40);
  const name = clean(req.body.name, 30);
  if (!groupName) return res.status(400).json({ error: 'Enter a group name.' });
  if (!name) return res.status(400).json({ error: 'Enter your name.' });
  const g = { code: await newCode(), name: groupName, createdAt: Date.now(), lastActive: Date.now(), members: [], files: [], ownerId: null };
  const m = addMember(g, name, clean(req.body.branch, 20), req.body.subjects);
  g.ownerId = m.id;
  await saveGroup(g);
  res.json({ code: g.code, token: m.token, memberId: m.id });
}));

router.post('/join', wrap(async (req, res) => {
  const code = clean(req.body.code, 10).toUpperCase();
  const name = clean(req.body.name, 30);
  if (!code) return res.status(400).json({ error: 'Enter the group code.' });
  if (!name) return res.status(400).json({ error: 'Enter your name.' });
  const g = await loadGroup(code);
  if (!g) return res.status(404).json({ error: 'No group with that code. Check the code and try again.' });

  // Rejoin: this browser already belongs to the group (e.g. page reloaded). Re-use that membership
  // and refresh the subject scores instead of failing with "name already used".
  const returning = req.body.token ? g.members.find(m => m.token === req.body.token) : null;
  if (returning) {
    const fresh = cleanSubjects(req.body.subjects);
    if (fresh.length) returning.subjects = fresh;
    returning.avg = average(returning.subjects);
    returning.updatedAt = Date.now();
    await saveGroup(g);
    return res.json({ code: g.code, token: returning.token, memberId: returning.id });
  }

  if (g.members.length >= MAX_MEMBERS) return res.status(400).json({ error: `Group is full (${MAX_MEMBERS} students).` });
  if (g.members.some(m => m.name.toLowerCase() === name.toLowerCase()))
    return res.status(409).json({ error: 'That name is already used in this group. Add your surname or a number.' });

  const m = addMember(g, name, clean(req.body.branch, 20), req.body.subjects);
  await saveGroup(g);
  res.json({ code: g.code, token: m.token, memberId: m.id });
}));

router.get('/:code', wrap(async (req, res) => {
  const a = await auth(req, res); if (!a) return;
  res.json(publicView(a.g, a.me));
}));

router.post('/:code/progress', wrap(async (req, res) => {
  const a = await auth(req, res); if (!a) return;
  a.me.subjects = cleanSubjects(req.body.subjects);
  a.me.avg = average(a.me.subjects);
  a.me.updatedAt = Date.now();
  await saveGroup(a.g);
  res.json({ ok: true });
}));

// Upload: raw body (no extra npm package). Filename in ?name=
router.post('/:code/files',
  wrap(async (req, res, next) => { // auth BEFORE reading the body
    const a = await auth(req, res); if (!a) return;
    req.grp = a.g; req.me = a.me; next();
  }),
  express.raw({ type: () => true, limit: MAX_FILE_BYTES }),
  wrap(async (req, res) => {
    const g = req.grp, me = req.me;
    const name = clean(String(req.query.name || '').replace(/[\\/]/g, '_'), 100);
    if (!name) return res.status(400).json({ error: 'File name missing.' });
    if (BLOCKED_EXT.test(name)) return res.status(400).json({ error: 'This file type is not allowed.' });
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) return res.status(400).json({ error: 'Empty file.' });
    if (g.files.length >= MAX_FILES) return res.status(400).json({ error: `File limit reached (${MAX_FILES}). Delete an old file first.` });
    const fid = newId();
    await store.set(fileKey(g.code, fid), req.body.toString('base64'), IDLE_SECONDS);
    g.files.push({ id: fid, name, size: req.body.length, uploaderId: me.id, uploaderName: me.name, at: Date.now() });
    await saveGroup(g);
    res.json({ ok: true, id: fid });
  })
);

router.get('/:code/files/:fid', wrap(async (req, res) => {
  const a = await auth(req, res); if (!a) return;
  const f = a.g.files.find(x => x.id === req.params.fid);
  if (!f) return res.status(404).json({ error: 'File not found.' });
  const b64 = await store.get(fileKey(a.g.code, f.id));
  if (!b64) return res.status(404).json({ error: 'File data is no longer available.' });
  const buf = Buffer.from(b64, 'base64');
  res.set({
    'Content-Type': 'application/octet-stream',   // never let the browser render uploads
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`,
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': buf.length
  });
  res.send(buf);
}));

router.delete('/:code/files/:fid', wrap(async (req, res) => {
  const a = await auth(req, res); if (!a) return;
  const i = a.g.files.findIndex(x => x.id === req.params.fid);
  if (i < 0) return res.status(404).json({ error: 'File not found.' });
  const f = a.g.files[i];
  if (f.uploaderId !== a.me.id && a.me.id !== a.g.ownerId)
    return res.status(403).json({ error: 'Only the uploader or the group owner can delete this file.' });
  a.g.files.splice(i, 1);
  await store.del(fileKey(a.g.code, f.id));
  await saveGroup(a.g);
  res.json({ ok: true });
}));

router.post('/:code/leave', wrap(async (req, res) => {
  const a = await auth(req, res); if (!a) return;
  const { g, me } = a;
  g.members = g.members.filter(m => m.id !== me.id);
  if (g.members.length === 0) {
    await Promise.all(g.files.map(f => store.del(fileKey(g.code, f.id))));
    await store.del(groupKey(g.code));
    return res.json({ ok: true, closed: true });
  }
  if (g.ownerId === me.id) g.ownerId = g.members[0].id; // oldest member becomes owner
  await saveGroup(g);
  res.json({ ok: true });
}));

// Friendly errors (oversized upload etc.) as JSON
router.use((err, req, res, next) => {
  if (err && (err.type === 'entity.too.large' || err.status === 413))
    return res.status(413).json({ error: `File too big (max ${Math.round(MAX_FILE_BYTES / MB * 10) / 10} MB).` });
  console.error('studygroup error:', err && err.message);
  res.status(500).json({ error: 'Server error. Please try again.' });
});

module.exports = router;
