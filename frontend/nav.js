/* NeuralPrep shared navigation + study journey bar.
   Included in <head> (synchronous) on every app page so the saved plan is ready before page scripts run.
   - Gives every page the same links in the same order.
   - Shows where the student is in the journey (Plan → Results → Timetable → Dashboard → Groups) and what's next.
   - Keeps the latest plan available on every page and in new tabs (planner saves it to localStorage too). */
(function () {
  // 1) Restore the latest plan into this tab if the tab doesn't have one yet.
  try {
    if (!sessionStorage.getItem('planResult')) {
      const saved = localStorage.getItem('lastPlan');
      if (saved) sessionStorage.setItem('planResult', saved);
    }
  } catch (e) {}

  const JOURNEY = [
    { href: 'planner.html',   label: 'Plan',      icon: '⚡', tip: 'Enter your subjects, marks and topics to generate a plan.' },
    { href: 'results.html',   label: 'Results',   icon: '📊', tip: 'See your predicted scores and study plan.' },
    { href: 'timetable.html', label: 'Timetable', icon: '🗓️', tip: 'Turn your plan into a day-by-day timetable.' },
    { href: 'dashboard.html', label: 'Dashboard', icon: '📈', tip: 'Track progress, streaks and study sessions.' },
    { href: 'groups.html',    label: 'Groups',    icon: '👥', tip: 'Compare progress with classmates and share notes.' }
  ];
  // Same order on every page. "Features" holds the extras (chatbot, pomodoro, email...).
  const NAV_LINKS = [
    { href: 'planner.html',   label: 'Planner' },
    { href: 'results.html',   label: 'Results' },
    { href: 'timetable.html', label: 'Timetable' },
    { href: 'dashboard.html', label: 'Dashboard' },
    { href: 'groups.html',    label: 'Groups' },
    { href: 'features.html',  label: 'Features' }
  ];
  const page = (location.pathname.split('/').pop() || 'index.html').toLowerCase();

  function planSummary() {
    try {
      const p = JSON.parse(sessionStorage.getItem('planResult') || 'null');
      if (!p || !Array.isArray(p.predictions)) return null;
      const mid = p.config && p.config.examMode === 'mid';
      return { subjects: p.predictions.length, mode: mid ? 'Mid exam' : 'Semester exam' };
    } catch (e) { return null; }
  }

  function injectStyle() {
    if (document.getElementById('np-style')) return;
    const css = `
      nav a.np-link{color:var(--muted,#8b8dab);text-decoration:none;font-size:.83rem;padding:.3rem .5rem;border-radius:8px;white-space:nowrap}
      nav a.np-link:hover{color:var(--text,#e8e9f3)}
      nav a.np-link[aria-current="page"]{color:var(--text,#e8e9f3);font-weight:700;background:rgba(127,127,127,.14)}
      nav select.lang-select{width:auto;max-width:170px}
      nav .nav-right,nav .nav-r{justify-content:flex-end;row-gap:.2rem}
      .np-journey{max-width:1100px;margin:.8rem auto 0;padding:.6rem .9rem;display:flex;align-items:center;gap:.8rem;flex-wrap:wrap;
        background:var(--surface,rgba(255,255,255,.04));border:1px solid var(--border,rgba(255,255,255,.09));border-radius:14px;font-family:'DM Sans',sans-serif;font-size:.8rem;color:var(--muted,#8b8dab)}
      .np-steps{display:flex;align-items:center;gap:.3rem;flex-wrap:wrap;flex:1;min-width:0}
      .np-step{display:inline-flex;align-items:center;gap:.35rem;padding:.3rem .6rem;border-radius:20px;text-decoration:none;color:var(--muted,#8b8dab);border:1px solid transparent;white-space:nowrap}
      .np-step .np-n{width:20px;height:20px;border-radius:50%;display:inline-grid;place-items:center;font-size:.7rem;font-weight:700;background:var(--surface2,rgba(255,255,255,.08))}
      .np-step.done{color:var(--text,#e8e9f3)}
      .np-step.done .np-n{background:rgba(0,230,118,.2);color:#00e676}
      .np-step.on{color:#fff;background:linear-gradient(135deg,var(--accent,#6c63ff),#8b5cf6)}
      .np-step.on .np-n{background:rgba(255,255,255,.25);color:#fff}
      .np-step:hover{border-color:var(--border,rgba(255,255,255,.09))}
      .np-sep{color:var(--muted,#8b8dab);opacity:.5}
      .np-status{flex:none;white-space:nowrap}
      .np-status a{color:var(--accent,#6c63ff);font-weight:700;text-decoration:none}
      .np-next{flex:none;text-decoration:none;font-weight:700;color:var(--text,#e8e9f3);padding:.4rem .85rem;border-radius:10px;border:1px solid var(--border,rgba(255,255,255,.09));background:var(--surface2,rgba(255,255,255,.08));white-space:nowrap}
      .np-next:hover{border-color:var(--accent,#6c63ff)}
      @media(max-width:640px){.np-status{width:100%}.np-next{width:100%;text-align:center}.np-step{padding:.25rem .45rem}.np-step:not(.on) .np-lbl{display:none}}
    `;
    const s = document.createElement('style');
    s.id = 'np-style'; s.textContent = css;
    document.head.appendChild(s);
  }

  // Replace the page-specific links in the nav with the shared list. Keeps each page's own
  // controls (language picker, colour picker, theme button) and the logo.
  function fixNav(nav) {
    const box = nav.querySelector('.nav-right, .nav-r');
    if (!box) return false;
    box.querySelectorAll('a[href$=".html"]').forEach(a => a.remove());
    const frag = document.createDocumentFragment();
    NAV_LINKS.forEach(l => {
      const a = document.createElement('a');
      a.href = l.href; a.textContent = l.label; a.className = 'np-link';
      if (l.href === page) a.setAttribute('aria-current', 'page');
      frag.appendChild(a);
    });
    const firstButton = box.querySelector(':scope > button');
    box.insertBefore(frag, firstButton || null);
    return true;
  }

  function buildJourney(afterEl, idx) {
    const bar = document.createElement('div');
    bar.className = 'np-journey';
    bar.setAttribute('role', 'navigation');
    bar.setAttribute('aria-label', 'Study journey');

    const steps = document.createElement('div');
    steps.className = 'np-steps';
    JOURNEY.forEach((s, i) => {
      if (i > 0) { const sep = document.createElement('span'); sep.className = 'np-sep'; sep.textContent = '›'; steps.appendChild(sep); }
      const a = document.createElement('a');
      a.href = s.href; a.className = 'np-step' + (i === idx ? ' on' : i < idx ? ' done' : '');
      a.title = s.tip;
      a.innerHTML = '<span class="np-n">' + (i < idx ? '✓' : i + 1) + '</span><span class="np-lbl">' + s.icon + ' ' + s.label + '</span>';
      if (i === idx) a.setAttribute('aria-current', 'step');
      steps.appendChild(a);
    });
    bar.appendChild(steps);

    const plan = planSummary();
    const status = document.createElement('div');
    status.className = 'np-status';
    status.innerHTML = plan
      ? '✅ Plan ready · ' + plan.subjects + ' subjects · ' + plan.mode
      : '⚠️ No plan yet · <a href="planner.html">Create your plan</a>';
    bar.appendChild(status);

    const next = idx < JOURNEY.length - 1 ? JOURNEY[idx + 1] : { href: 'features.html', label: 'Features', icon: '✨' };
    const nextA = document.createElement('a');
    nextA.className = 'np-next';
    nextA.href = next.href;
    nextA.textContent = 'Next: ' + next.label + ' →';
    bar.appendChild(nextA);

    afterEl.insertAdjacentElement('afterend', bar);
  }

  function init() {
    const nav = document.querySelector('nav');
    if (!nav || !fixNav(nav)) return;   // index.html and login.html keep their own navigation
    injectStyle();
    const idx = JOURNEY.findIndex(j => j.href === page);
    if (idx >= 0) buildJourney(nav, idx);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
