// Small key-value store used by Study Groups.
//
// WHY THIS EXISTS: on Vercel every request can run on a different serverless instance,
// so anything kept in a plain JavaScript Map is lost between requests. That is why students
// who tried to join a group got "Group not found". Groups are therefore stored in Redis
// (Vercel KV / Upstash) whenever its credentials are present.
//
// Without credentials it falls back to an in-memory Map, which is fine for `npm run dev`.
//
// Uses Upstash's REST API directly with fetch, so no extra npm package is needed.

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
const REMOTE = !!(URL_ && TOKEN);

const memory = new Map(); // key -> { value, expiresAt }

async function redis(args) {
  const r = await fetch(URL_, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args)
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || data.error) throw new Error('KV request failed: ' + (data.error || r.status));
  return data.result;
}

async function get(key) {
  if (REMOTE) return redis(['GET', key]);
  const hit = memory.get(key);
  if (!hit) return null;
  if (hit.expiresAt && Date.now() > hit.expiresAt) { memory.delete(key); return null; }
  return hit.value;
}

async function set(key, value, ttlSeconds) {
  if (REMOTE) {
    const args = ['SET', key, value];
    if (ttlSeconds) args.push('EX', String(ttlSeconds));
    await redis(args);
    return;
  }
  memory.set(key, { value, expiresAt: ttlSeconds ? Date.now() + ttlSeconds * 1000 : 0 });
}

async function del(key) {
  if (REMOTE) { await redis(['DEL', key]); return; }
  memory.delete(key);
}

const mode = REMOTE ? 'redis' : 'memory';
if (!REMOTE && process.env.VERCEL) {
  console.warn('[store] No KV credentials found. Study groups will NOT persist on Vercel. Add a KV/Upstash database to the project.');
}

module.exports = { get, set, del, mode };
