/* The course sites: where they live, how to read what they contain (scan)
   and how to read what the student has already done (progress).

   Everything here relies on one fact: all the sites and this tracker are served
   from the same origin (yoeldavi.github.io), so they share one localStorage. */

export const BASE = new URL('../', new URL('./', document.baseURI)).href;

export const COURSES = [
  { id: 'db', repo: 'Db-site', name: 'בסיסי נתונים', short: 'DB', color: 'blue', exam: '2027-01-17', time: '13:30' },
  // Not a site: a desktop app on this computer, read through bridge/bridge.mjs.
  { id: 'algo', local: 'http://127.0.0.1:5318/progress', app: 'http://127.0.0.1:5317/', name: 'תכנון אלגוריתמים', short: 'ALGO', color: 'violet', exam: '2027-01-20', time: '17:30' },
  { id: 'ecs', repo: 'ecs-site', name: 'מבנה מערכות מחשוב', short: 'ECS', color: 'orange', exam: '2027-01-24', time: '13:30' },
  { id: 'spl', repo: 'spl-lab', name: 'תכנות מערכות', short: 'SPL', color: 'green', exam: '2027-01-31', time: '13:30' },
  { id: 'hpsp', repo: 'High-Performance-Systems-Programming', name: 'תכנות מערכות עתירות ביצועים', short: 'HPSP', color: 'pink', exam: '2027-02-05', time: '09:00' },
];

export const siteUrl = (c) => (c.url ? c.url : `${BASE}${c.repo}/`);

const ls = (k, d) => {
  try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; }
};
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full or blocked */ } };
const len = (v) => (Array.isArray(v) ? v.length : 0);

/* ---------- scanning ----------
   Three sites are one HTML file whose data sits in top-level constants. We load a
   copy in a sandboxed frame with an opaque origin (it cannot touch localStorage),
   and swap the final render call for a message with the numbers we need. */
const PROBES = {
  db: `
    const cnt = (p) => p.length;
    out = WEEKS.map((w) => ({ n: w.n, title: w.title, ready: !!w.ready, units: !w.ready ? [] : [
      ...Object.entries(DECKS_BY_WEEK[w.n] || {}).map(([k, d]) => ({ id: 'learn.' + k, kind: 'learn', label: d.label || 'הרצאה', sub: d.sub, total: cnt(d.pages) })),
      ...(() => { const T = TUTS_BY_WEEK[w.n]; if (!T) return []; if (!T.parts) return [{ id: 'tut', kind: 'tut', label: 'תרגול', sub: w.tutSub, total: cnt(T.pages) }];
        return [T.parts.p1 && { id: 'tut', kind: 'tut', label: 'תרגול ' + T.parts.p1.tab.replace(/\D+/g, ''), sub: T.parts.p1.sub, total: cnt(T.parts.p1.pages) }, T.parts.p2 && { id: 'tut2', key: w.n + 'b.tut', kind: 'tut', label: 'תרגול ' + T.parts.p2.tab.replace(/\D+/g, ''), sub: T.parts.p2.sub, total: cnt(T.parts.p2.pages) }].filter(Boolean); })(),
      { id: 'practice', kind: 'practice', label: 'שאלות בקיאות', ids: TRIVIA.filter((t) => t['w' + w.n]).map((t) => t.id) },
    ] }));`,
  ecs: `
    out = COURSE.map((c) => { const C = CONTENT[c.n]; const T = TUTS[TUT_DEFAULT[c.n]]; return { n: c.n, title: c.he, ready: !!C, units: !C ? [] : [
      { id: 'learn', kind: 'learn', label: 'שקפים', total: C.slides.length },
      ...(T ? [{ id: 'tut', kind: 'tut', label: 'תרגול', sub: T.subtitle, ref: T.id, total: T.sections.length }] : []),
      { id: 'practice', kind: 'practice', label: 'שאלות', ids: C.questions.map((q) => q.id) },
    ] }; });`,
  hpsp: `
    const has = (f) => { try { return f(); } catch (e) { return null; } };
    out = WEEKS.map((w) => { const g = (n) => has(() => eval(n)); const L = w.ready && g('LECTURE_' + w.id), T = w.ready && g('TUTORIAL_' + w.id), Q = w.ready && (w.id === 1 ? g('CARDS') : g('CARDS_' + w.id));
      return { n: w.id, title: w.ready ? w.title : '', ready: !!w.ready, units: [
        ...(L ? [{ id: 'learn', kind: 'learn', label: 'הרצאה', total: L.length }] : []),
        ...(T ? [{ id: 'tut', kind: 'tut', label: 'תרגול', total: T.length }] : []),
        ...(Q ? [{ id: 'practice', kind: 'practice', label: 'שאלות בקיאות', total: Q.length }] : []),
      ] }; });`,
};

function runProbe(html, probe, base) {
  const at = html.lastIndexOf('ReactDOM.createRoot(');
  if (at < 0) return Promise.reject(new Error('לא נמצאה נקודת הפתיחה של האתר'));
  const code = `;{ let out; ${probe}\n parent.postMessage({ studyProbe: JSON.parse(JSON.stringify(out)) }, '*'); throw new Error('probe done'); }\n`;
  const doc = html.slice(0, at) + code + html.slice(at);
  return new Promise((resolve, reject) => {
    const f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-scripts');
    f.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;inset:auto auto 0 0;border:0';
    f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1;
    const stop = () => { clearTimeout(timer); window.removeEventListener('message', on); f.remove(); };
    const on = (e) => { if (e.source === f.contentWindow && e.data && e.data.studyProbe) { stop(); resolve(e.data.studyProbe); } };
    const timer = setTimeout(() => { stop(); reject(new Error('האתר לא ענה בזמן')); }, 45000);
    window.addEventListener('message', on);
    f.srcdoc = doc.replace(/<head([^>]*)>/i, `<head$1><base href="${base}">`);
    document.body.append(f);
  });
}

async function scanSpl(c, tag) {
  const root = `${siteUrl(c)}src/data/`;
  const v = `?v=${encodeURIComponent(tag)}`;
  const [{ LECTURES }, { EXAMS }, { TUTS }] = await Promise.all([import(`${root}index.js${v}`), import(`${root}exams.js${v}`), import(`${root}tut1.js${v}`)]);
  return LECTURES.map((L) => ({ n: L.n, title: L.title, ready: true, units: [
    { id: 'learn', kind: 'learn', label: 'הרצאה', total: L.topics.length },
    ...(TUTS[L.n] ? [{ id: 'tut', kind: 'tut', label: 'תרגול', total: TUTS[L.n].sections.length }] : []),
    { id: 'practice', kind: 'practice', label: 'פתרון תרגילים', mcq: L.mcq.length, ids: EXAMS.filter((e) => e.lec === L.n).map((e) => e.id) },
  ] }));
}

/* A site that follows CONNECT.md simply ships a study-manifest.json. */
async function scanManifest(c) {
  const r = await fetch(`${siteUrl(c)}study-manifest.json`, { cache: 'no-cache' });
  if (!r.ok) return null;
  const j = await r.json();
  if (!Array.isArray(j.lectures)) throw new Error('study-manifest.json בלי lectures');
  return j.lectures;
}

const normalize = (lectures) => lectures.map((L) => ({
  n: Number(L.n), title: String(L.title || ''), ready: L.ready !== false && !!(L.units || []).length,
  units: (L.units || []).map((u) => ({ ...u, kind: ['learn', 'tut', 'practice'].includes(u.kind) ? u.kind : 'learn', label: String(u.label || 'לימוד'), total: Number(u.total ?? (u.mcq || 0) + len(u.ids)) }))
    .filter((u) => u.total > 0),
}));

/* Returns null when the site has not changed since `prevTag`. */
export async function scan(c, prevTag) {
  const url = siteUrl(c);
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`האתר החזיר ${r.status}`);
  const tag = r.headers.get('etag') || r.headers.get('last-modified') || r.headers.get('content-length') || '';
  if (tag && tag === prevTag) return null;
  let lectures = PROBES[c.id] || c.id === 'spl' ? null : await scanManifest(c);
  if (!lectures && PROBES[c.id]) lectures = await runProbe(await r.text(), PROBES[c.id], url);
  if (!lectures && c.id === 'spl') lectures = await scanSpl(c, tag || String(Date.now()));
  if (!lectures) throw new Error('אין באתר study-manifest.json');
  return { tag, lectures: normalize(lectures) };
}

/* The desktop app. Its progress is kept under the shared contract key, so it stays visible when the app is off. */
export async function readLocal(c, prevTag) {
  const r = await fetch(c.local, { cache: 'no-store' });
  if (!r.ok) throw new Error(`המחבר החזיר ${r.status}`);
  const j = await r.json();
  if (!Array.isArray(j.lectures) || typeof j.progress !== 'object') throw new Error('תשובה לא מוכרת מהמחבר');
  const lectures = normalize(j.lectures), tag = JSON.stringify(lectures);
  lsSet(`study:v1:${c.id}`, j.progress);
  return tag === prevTag ? null : { tag, lectures };
}

/* ---------- progress ----------
   Each reader answers: how many steps of this unit are done, according to the site.
   `null` means the site does not record this unit, so it is marked by hand. */
const READERS = {
  db: (L, u) => {
    if (u.kind !== 'practice') return null;
    const s = ls('db-week1-trivia-v1', {}) || {};
    return u.ids.filter((id) => s[id] === 'known').length;
  },
  ecs: (L, u) => {
    const p = ls('ecs.progress', {}) || {};
    if (u.kind === 'learn') return len((p.seen || {})['L' + L.n]);
    if (u.kind === 'tut') return len((p.tut || {})[u.ref]);
    return u.ids.filter((id) => (p.answered || {})[id] !== undefined).length;
  },
  spl: (L, u) => {
    if (u.kind === 'learn') return len(ls(`splLab:v1:lec:${L.n}`, []));
    if (u.kind === 'tut') return len(ls(`splLab:v1:tut:${L.n}`, []));
    return Object.keys(ls(`splLab:v1:mcq:${L.n}`, {}) || {}).length + u.ids.filter((id) => ls(`splLab:v1:ex:${id}`, false)).length;
  },
  hpsp: (L, u) => {
    if (u.kind === 'practice') return len(ls(`hpsp.known.w${L.n}`, []));
    // The site keeps only the current section, so everything before it counts as read.
    const i = Number(ls(`hpsp.${u.kind === 'tut' ? 't' : ''}section.w${L.n}`, 0)) || 0;
    return i >= u.total - 1 && u.total > 1 ? u.total : i;
  },
};

export function siteProgress(c, L, u) {
  const shared = (ls(`study:v1:${c.id}`, {}) || {})[u.key || `${L.n}.${u.id}`];
  const viaContract = Array.isArray(shared) ? shared.length : typeof shared === 'number' ? shared : null;
  const own = READERS[c.id] ? READERS[c.id](L, u) : null;
  if (own == null && viaContract == null) return null;
  return Math.min(u.total, Math.max(own || 0, viaContract || 0));
}

/* Opens the site on the right lecture and tab where the site allows it. */
export function openUnit(c, n, kind) {
  let url = c.app || siteUrl(c);
  if (n != null) {
    if (c.id === 'spl') url += `#l${n}-${{ learn: 'lecture', tut: 'tutorial', practice: 'lab' }[kind] || 'home'}`;
    if (c.id === 'ecs') { lsSet('ecs.lecture', n); url += `#${{ learn: 'learn', tut: 'tutorial', practice: 'arena' }[kind] || 'learn'}`; }
    if (c.id === 'hpsp') { lsSet('hpsp.week', n); lsSet('hpsp.tab', { learn: 'lectures', tut: 'tutorials', practice: 'quiz' }[kind] || 'lectures'); }
  }
  window.open(url, '_blank', 'noopener');
}
