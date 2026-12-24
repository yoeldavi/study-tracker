import { COURSES, scan, readLocal, siteProgress, openUnit, siteUrl } from './sites.js';
import { iso, toDate, addDays, diffDays, weekday, missionsOf, buildSchedule } from './planner.js';
import SNAPSHOT from './snapshot.js';

/* ---------- state ---------- */
const KEY = 'study-tracker:v1';
const DEFAULTS = { settings: { reserve: 2, off: [], extra: 0, future: true, perDay: 2 }, exams: {}, custom: [], manual: {}, peak: {}, reviews: {}, log: {}, known: null, plan: null, sites: {}, open: {}, local: {}, start: null, theme: null };
const load = () => { try { const s = JSON.parse(localStorage.getItem(KEY) || '{}'); return { ...structuredClone(DEFAULTS), ...s, settings: { ...DEFAULTS.settings, ...(s.settings || {}) } }; } catch { return structuredClone(DEFAULTS); } };
let S = load();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { toast('הדפדפן חסם את השמירה, אז השינויים לא יישמרו'); } };

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAY = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const fmt = (d) => { const x = toDate(d); return `${x.getDate()}.${x.getMonth() + 1}`; };
const inDays = (n) => (n === 0 ? 'היום' : n === 1 ? 'מחר' : n === 2 ? 'בעוד יומיים' : `בעוד ${n} ימים`);
const plural = (n, one, many) => (n === 1 ? one : `${n} ${many}`);
const today = () => iso(new Date());
const CHECK = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10.5 8.5 15 16 6"/></svg>';

let linking = false, linkFailed = false;
let courses = [], byId = {}, sched = [], weekFrom = 0, firstPaint = true;
const missions = () => courses.flatMap((c) => c.missions);
const findM = (id) => byId[id.split(':')[0]]?.missions.find((m) => m.id === id);

/* ---------- model ---------- */
const uKey = (c, L, u) => `${c.id}:${L.n}.${u.id}`;
function doneSteps(c, L, u) {
  const key = uKey(c, L, u);
  let auto = u.future ? null : siteProgress(c, L, u);
  // This site stores only the current page, so paging back must not lose progress.
  if (c.id === 'hpsp' && u.kind !== 'practice' && auto != null) { auto = Math.max(auto, S.peak[key] || 0); S.peak[key] = auto; }
  return { auto, done: Math.min(u.total, Math.max(auto || 0, S.manual[key] || 0)) };
}
function compute() {
  const t = today();
  courses = [...COURSES, ...S.custom].map((base) => {
    const c = { ...base, ...(S.exams[base.id] || {}) };
    c.lectures = S.sites[c.id]?.lectures || SNAPSHOT[c.id] || c.lectures || [];
    c.missions = missionsOf(c.id, c.lectures, (L, u) => doneSteps(c, L, u).done, S.settings.future);
    c.doneN = c.missions.filter((m) => m.done).length;
    c.pct = c.missions.length ? Math.floor((100 * c.doneN) / c.missions.length) : 0;
    c.left = diffDays(t, c.exam);
    return c;
  });
  byId = Object.fromEntries(courses.map((c) => [c.id, c]));
  if (!S.start) S.start = t;

  // Log what was newly finished since the last look (on a site or by hand).
  const now = missions().filter((m) => m.done).map((m) => m.id);
  let fresh = [];
  if (S.known) { const old = new Set(S.known); fresh = now.filter((id) => !old.has(id)); }
  if (fresh.length) S.log[t] = [...new Set([...(S.log[t] || []), ...fresh])];
  S.known = now;

  if (!S.plan || S.plan.date !== t) makePlan();
  // The future is planned as if today's list gets finished.
  const todays = new Set(S.plan.missions);
  const rest = courses.map((c) => ({ id: c.id, exam: c.exam, missions: c.missions.filter((m) => !todays.has(m.id)) }));
  const first = { date: t, off: S.settings.off.includes(weekday(t)), exams: courses.filter((c) => c.exam === t).map((c) => c.id), reviews: S.plan.reviews.filter((r) => byId[r.course]), missions: S.plan.missions.map(findM).filter(Boolean) };
  sched = [first, ...buildSchedule(rest, addDays(t, 1), S.settings)];
  return fresh;
}
/* Today's list is fixed in the morning, so finishing a task ticks it off instead of bringing a new one. */
function makePlan(keepDone = false) {
  const t = today(), kept = keepDone && S.plan?.date === t ? S.plan.missions.filter((id) => findM(id)?.done) : [];
  const live = courses.map((c) => ({ id: c.id, exam: c.exam, missions: c.missions }));
  const cap = S.plan?.date === t ? S.plan.cap : undefined, d = buildSchedule(live, t, { ...S.settings, perDayFirst: cap })[0];
  const add = d ? d.missions.map((m) => m.id) : [];
  S.plan = { date: t, cap, missions: [...kept, ...add.slice(0, Math.max(0, add.length - kept.length))], reviews: d ? d.reviews : [] };
}
const reviewKey = (r, d = today()) => `${d}:${r.course}`;
const taskState = () => {
  const ms = S.plan.missions.map(findM).filter(Boolean), rs = S.plan.reviews.filter((r) => byId[r.course]);
  return { ms, rs, total: ms.length + rs.length, done: ms.filter((m) => m.done).length + rs.filter((r) => S.reviews[reviewKey(r)]).length };
};
function streak() {
  let n = 0, d = today();
  if (!(S.log[d] || []).length) d = addDays(d, -1);
  while ((S.log[d] || []).length || (n && S.settings.off.includes(weekday(d)))) { if ((S.log[d] || []).length) n++; d = addDays(d, -1); }
  return n;
}

/* ---------- text ---------- */
const NOUN = { learn: 'חלקים', tut: 'חלקים', practice: 'שאלות' };
const unitName = (m) => (m.label.startsWith('מצגת') ? `הרצאה, ${m.label}` : m.label);
function mTitle(m) { return m.title ? `${m.n}. ${m.title}` : `הרצאה ${m.n}`; }
function mSub(c, m) {
  if (m.future) return m.part === 0 ? 'עוד לא באתר. ללמוד מהמצגת ולסמן כאן' : 'עוד לא באתר. לתרגל ולסמן כאן';
  if (m.unit === 'sim') return 'סימולציה מלאה בתנאי מבחן';
  const noun = c.id === 'algo' ? 'פריטים' : c.id === 'ecs' && m.kind === 'learn' ? 'שקפים' : NOUN[m.kind];
  const range = m.parts > 1 ? ` · ${noun} ${m.from + 1} עד ${m.to}` : ` · ${m.to - m.from} ${noun}`;
  return unitName(m) === noun ? range.slice(3) : unitName(m) + range;
}
const REVIEW = (left) => (left > 1 ? 'לפתור מבחן עבר מלא, בזמן אמת ובלי חומר' : 'לעבור על הטעויות מהמבחן ועל הסיכומים');

/* ---------- render ---------- */
function render() {
  const t = today();
  $('#dateline').textContent = `יום ${DAY[weekday(t)]}, ${toDate(t).toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: 'numeric' })}`;
  const dark = document.documentElement.dataset.theme === 'dark';
  $('#themeBtn').textContent = dark ? 'מצב בהיר' : 'מצב כהה';
  renderLink(); renderHero(); renderReady(); renderMap(); renderLines(); renderWeek(); renderTrail();
  firstPaint = false;
}
/* A course that is an app on this computer needs one click, so it gets a banner until it is connected. */
function renderLink() {
  const c = courses.find((x) => x.local && !S.local[x.id]);
  $('#link').innerHTML = !c ? '' : `<div class="link c-${c.color}"><div><h2>${linking ? 'מתחבר לתוכנה' : linkFailed ? 'החיבור לא הצליח' : `נשאר לחבר את ${esc(c.name)}`}</h2><p>${linking ? 'אם הדפדפן שואל על גישה לרשת המקומית או למכשיר, לוחצים "אישור".' : linkFailed ? 'כנראה הדפדפן חסם את הגישה. לוחצים על הסמל שמשמאל לכתובת האתר, מאשרים גישה לרשת המקומית, ומנסים שוב.' : 'הקורס הזה הוא תוכנה במחשב שלך (Algo Bootcamp). לחיצה אחת, והדפדפן יבקש אישור.'}</p></div><button data-act="link" data-c="${c.id}" ${linking ? 'disabled' : ''}>${linkFailed ? 'לנסות שוב' : 'חיבור'}</button></div>`;
}
function renderHero() {
  const { ms, rs, total, done } = taskState(), t = today();
  const C = 2 * Math.PI * 32, off = S.settings.off.includes(weekday(t));
  const rowsM = ms.map((m, i) => { const c = byId[m.course], size = m.to - m.from; return `<li class="row c-${c.color}${m.done ? ' done' : ''}" style="--i:${i}">
    <button class="check" data-act="toggle" data-id="${esc(m.id)}" aria-pressed="${m.done}" aria-label="${m.done ? 'ביטול סימון' : 'סימון כבוצע'}: ${esc(mTitle(m))}, ${esc(mSub(c, m))}">${CHECK}</button>
    <span class="tag">${esc(c.short)}</span><div><strong>${esc(mTitle(m))}</strong><small>${esc(mSub(c, m))}</small></div>
    <div><div class="meter"><i style="width:${(100 * m.got) / size}%"></i></div><small dir="ltr">${m.got} / ${size}</small></div>
    <button class="go" data-act="open" data-c="${c.id}" data-n="${m.future ? '' : m.n}" data-k="${m.kind}">${c.app ? 'לתוכנה' : 'לאתר'}</button></li>`; });
  const rowsR = rs.map((r, i) => { const c = byId[r.course], d = !!S.reviews[reviewKey(r)]; return `<li class="row c-${c.color}${d ? ' done' : ''}" style="--i:${ms.length + i}">
    <button class="check" data-act="review" data-c="${c.id}" aria-pressed="${d}" aria-label="סימון חזרה: ${esc(c.name)}">${CHECK}</button><span class="tag">${esc(c.short)}</span>
    <div><strong>חזרה למבחן ב${esc(c.name)}</strong><small>${REVIEW(r.left)}</small></div><div><small>המבחן ${inDays(c.left)}</small></div><button class="go" data-act="open" data-c="${c.id}" data-n="">${c.app ? 'לתוכנה' : 'לאתר'}</button></li>`; });
  const head = !total ? 'אין משימות להיום' : done === total ? 'סיימת את היום' : done ? (total - done === 1 ? 'נשארה תחנה אחת להיום' : `נשארו ${total - done} תחנות להיום`) : `${plural(total, 'תחנה אחת', 'תחנות')} להיום`;
  const sub = !total ? (off ? 'הגדרת את היום כיום חופש.' : 'אפשר לנוח, או להקדים משימה ממחר.') : done === total ? 'כל מה שתוסיף עכשיו מקל על הימים הבאים.' : 'סיום הרשימה שומר על כל המבחנים בזמן.';
  const nextM = sched.slice(1).flatMap((d) => d.missions)[0];
  const ex = courses.filter((c) => c.left >= 0).sort((a, b) => a.left - b.left), n = ex[0], st = streak();
  $('#hero').className = 'hero' + (firstPaint ? '' : ' still');
  $('#hero').innerHTML = `<div class="board"><div class="board-head"><div><h2>${head}</h2><p>${sub}</p></div>
    <div class="dial" role="img" aria-label="${done} מתוך ${total} משימות"><svg width="76" height="76"><circle cx="38" cy="38" r="32"/><circle class="v" cx="38" cy="38" r="32" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - (total ? done / total : 0))}" ${done ? '' : 'visibility="hidden"'}/></svg><b>${done}/${total}</b></div></div>
    ${total ? `<ul class="rows">${rowsM.join('')}${rowsR.join('')}</ul>` : ''}
    <div class="board-foot">${nextM ? '<button class="go" data-act="more">להוסיף משימה ממחר</button>' : ''}<button class="go" data-act="replan">לחלק מחדש את היום</button>
      <span class="focus" role="group" aria-label="כמה קורסים היום">היום: ${[1, 2, 3].map((n) => `<button class="go${(S.plan.cap ?? S.settings.perDay) === n ? ' on' : ''}" data-act="cap" data-n="${n}">${n === 1 ? 'קורס אחד' : `${n} קורסים`}</button>`).join('')}</span></div></div>
    <div class="side">${n ? `<div class="next c-${n.color}"><p>המבחן הבא</p><h3>${esc(n.name)}</h3><div class="num">${n.left}</div><p>${n.left === 0 ? `היום בשעה ${esc(n.time || '')}. בהצלחה!` : n.left === 1 ? `יום אחד נשאר, ${fmt(n.exam)}${n.time ? ` בשעה ${esc(n.time)}` : ''}` : `ימים, ב-${fmt(n.exam)}${n.time ? ` בשעה ${esc(n.time)}` : ''}`}</p>
      <ol>${ex.slice(1).map((c) => `<li><span>${esc(c.name)}</span><b>${c.left}</b></li>`).join('')}</ol></div>` : '<div class="next c-green"><h3>אין מבחנים לפניך</h3><p>אפשר להוסיף תאריכים בהגדרות.</p></div>'}
    <div class="panel streak"><b>${st}</b><p>${st === 1 ? 'יום רצוף של התקדמות' : st ? 'ימים רצופים של התקדמות' : 'ימים ברצף. המשימה הראשונה מתחילה אותו'}</p></div></div>`;
}
function plannedDates() {
  const at = {};
  for (const d of sched) for (const m of d.missions) at[m.id] = d.date;
  return at;
}
/* How far each course has come: material read, questions known, and whether the pace holds. */
function readiness(c) {
  const sz = (m) => m.to - m.from, part = (ms) => ms.reduce((a, m) => a + (m.done ? sz(m) : m.got), 0) / Math.max(1, ms.reduce((a, m) => a + sz(m), 0));
  const mat = c.missions.filter((m) => m.kind !== 'practice' && !m.future), pr = c.missions.filter((m) => m.kind === 'practice' && !m.future);
  const fut = c.missions.filter((m) => m.future).length, total = mat.length + pr.length + fut;
  const m = mat.length ? part(mat) : 0, q = pr.length ? part(pr) : null;
  // Material counts for the larger part; questions show it was understood, not just read.
  let score = q == null ? m : 0.6 * m + 0.4 * q;
  score *= total ? (mat.length + pr.length) / total : 1;
  const t = today(), rem = c.missions.filter((x) => !x.done).length;
  const free = Math.max(1, Array.from({ length: Math.max(0, diffDays(t, c.exam) - S.settings.reserve) }, (_, i) => addDays(t, i)).filter((d) => !S.settings.off.includes(weekday(d))).length);
  const need = rem / free;
  let recent = 0; for (let i = 0; i < 7; i++) recent += (S.log[addDays(t, -i)] || []).filter((id) => id.startsWith(`${c.id}:`) && !id.includes(':review:')).length;
  return { mat: Math.round(100 * m), q: q == null ? null : Math.round(100 * q), score: Math.round(100 * score), rem, need, pace: recent / 7, recent, hasFuture: fut };
}
function renderReady() {
  const live = courses.filter((c) => c.left >= 0).sort((a, b) => a.left - b.left);
  $('#ready').hidden = !live.length; if (!live.length) return;
  const at = plannedDates();
  const rows = live.map((c) => {
    const r = readiness(c), dates = c.missions.filter((m) => !m.done).map((m) => at[m.id]).filter(Boolean).sort(), end = dates.pop();
    const late = c.missions.some((m) => !m.done) && (!end || diffDays(end, c.exam) < S.settings.reserve + 1 || dates.length + 1 < c.missions.filter((m) => !m.done).length);
    const behind = r.pace + 0.05 < r.need && r.rem > 0;
    const state = !c.missions.length ? ['אין נתונים', 'mid'] : !r.rem ? ['הושלם', 'ok'] : late ? ['בסיכון', 'bad'] : behind ? ['צריך להאיץ', 'mid'] : ['על המסלול', 'ok'];
    return `<div class="rd c-${c.color}"><div class="rd-top"><b>${esc(c.name)}</b><span class="chip-s ${state[1]}">${state[0]}</span></div>
      <div class="rd-main"><div class="rd-n">${r.score}<small>%</small></div><div class="rd-b"><div class="bar" role="progressbar" aria-valuenow="${r.score}" aria-valuemin="0" aria-valuemax="100" aria-label="מוכנות למבחן ב${esc(c.name)}"><i style="width:${r.score}%"></i></div><small>מוכנות למבחן</small></div></div>
      <ul><li>חומר שנלמד <b>${r.mat}%</b></li><li>שאלות שנשלטות <b>${r.q == null ? 'אין' : `${r.q}%`}</b></li><li>המבחן בעוד <b>${c.left}</b> ימים</li><li>קצב נדרש <b>${r.need.toFixed(1)}</b> ביום, בפועל <b>${r.pace.toFixed(1)}</b></li>${r.hasFuture ? '<li>יש הרצאות שעוד לא באתר</li>' : ''}</ul></div>`;
  }).join('');
  const avg = Math.round(live.reduce((a, c) => a + readiness(c).score, 0) / live.length);
  $('#ready').innerHTML = `<div class="map-head"><h2 id="ready-h">כמה אני מוכן</h2><p>ממוצע כללי: <b>${avg}%</b>. מוכנות היא 60% חומר שנלמד ו-40% שאלות בקיאות שסומנו כידועות. קצב נדרש הוא כמה משימות ביום צריך עד תחילת ימי החזרה.</p></div><div class="rds">${rows}</div>`;
}
function renderMap() {
  const live = courses.filter((c) => c.left >= 0).sort((a, b) => a.left - b.left), t = today();
  if (!live.length) { $('#map').hidden = true; return; } $('#map').hidden = false;
  const W = 1240, RIGHT = W - 20, LEFT = 74, rowH = 84, top = 56, H = top + rowH * live.length + 4;
  const past = 7, span = past + Math.max(1, live[live.length - 1].left), px = (RIGHT - LEFT) / span;
  const X = (d) => RIGHT - (diffDays(t, d) + past) * px, xNow = X(t), at = plannedDates();
  let g = '';
  for (let i = -past; i <= span - past; i++) { const d = addDays(t, i); if (weekday(d) === 0 && Math.abs(i) > 1) g += `<line x1="${X(d)}" x2="${X(d)}" y1="34" y2="${H}" stroke="var(--line)"/><text class="ax" x="${X(d)}" y="24" text-anchor="middle">${fmt(d)}</text>`; }
  let rows = '';
  live.forEach((c, i) => {
    const y = top + rowH * i + 46, xe = X(c.exam), xr = Math.min(xNow, X(addDays(c.exam, -S.settings.reserve)));
    const stops = c.lectures.map((L) => ({ L, ms: c.missions.filter((m) => m.n === L.n) })).filter((s) => s.ms.length);
    const ok = stops.filter((s) => s.ms.every((m) => m.done)), todo = stops.filter((s) => !ok.includes(s));
    ok.forEach((s, k) => { s.x = RIGHT - 14 - ((k + 0.5) * (RIGHT - 14 - xNow - 16)) / ok.length; });
    todo.forEach((s) => { s.date = s.ms.filter((m) => !m.done).map((m) => at[m.id]).filter(Boolean).sort().pop(); s.x = s.date ? X(s.date) : xr; });
    todo.sort((a, b) => b.x - a.x || a.L.n - b.L.n);
    const gap = Math.min(25, (xNow - xe - 40) / (todo.length + 1));
    let prev = xNow; todo.forEach((s) => { s.x = Math.min(s.x, prev - gap); prev = s.x; });
    let lim = xe + 44; [...todo].reverse().forEach((s) => { if (s.x < lim) s.x = lim; lim = s.x + gap; });
    rows += `<g class="c-${c.color}"><text class="nm" x="${RIGHT}" y="${y - 23}" direction="rtl" text-anchor="start">${esc(c.name)}, ${c.pct}%</text>
      <path class="track" d="M${RIGHT - 4} ${y}H${xNow}"/><path class="track ahead" d="M${xNow} ${y}H${Math.max(xr, xe)}"/><path class="track rev" d="M${xr - 8} ${y}H${xe + 30}"/>
      ${[...ok, ...todo].map((s) => { const done = ok.includes(s), dn = s.ms.filter((m) => m.done).length; return `<g class="stop${done ? ' ok' : ''}${s.L.ready ? '' : ' wait'}" tabindex="0" role="button" data-act="open" data-c="${c.id}" data-n="${s.L.ready ? s.L.n : ''}" data-k="learn" aria-label="${esc(c.name)}, הרצאה ${s.L.n}" data-tip="${esc(s.L.title || `הרצאה ${s.L.n}`)}|${done ? 'הושלמה' : `${dn} מתוך ${s.ms.length} משימות${s.date ? `, סיום מתוכנן ב-${fmt(s.date)}` : ''}${s.L.ready ? '' : '. עוד לא באתר'}`}"><circle cx="${s.x}" cy="${y}" r="10.5"/><text x="${s.x}" y="${y + 4}">${s.L.n}</text></g>`; }).join('')}
      <g class="term"><rect x="${xe - 27}" y="${y - 21}" width="54" height="42" rx="9"/><text x="${xe}" y="${y - 3}">מבחן</text><text x="${xe}" y="${y + 13}">${fmt(c.exam)}</text></g></g>`;
  });
  const pos = $('.map-scroll')?.scrollLeft;
  $('#map').innerHTML = `<div class="map-head"><h2 id="map-h">מפת הקווים</h2><p>כל עיגול הוא הרצאה, במקום שבו היא מתוכננת להסתיים. מלא: הושלמה. מקווקו: עוד לא באתר.</p></div>
    <div class="map-scroll"><svg viewBox="0 0 ${W} ${H}" role="group" aria-label="מפת ההתקדמות עד המבחנים">${g}<line class="now" x1="${xNow}" x2="${xNow}" y1="30" y2="${H}"/>${rows}<rect class="now-l" x="${xNow - 27}" y="8" width="54" height="24" rx="8"/><text class="now-t" x="${xNow}" y="25">היום</text></svg></div>`;
  const sc = $('.map-scroll'); if (pos != null) sc.scrollLeft = pos;
}
function renderLines() {
  const at = plannedDates();
  $('#lines').innerHTML = courses.map((c) => {
    const rem = c.missions.filter((m) => !m.done), dates = rem.map((m) => at[m.id]).filter(Boolean).sort(), end = dates.pop();
    const missing = c.lectures.filter((L) => !L.ready).length, isOpen = !!S.open[c.id];
    const week = sched.slice(0, 7).flatMap((d) => d.missions).filter((m) => m.course === c.id && !m.done).length;
    const slack = end ? diffDays(end, c.exam) : null;
    const forecast = c.left < 0 ? 'המבחן עבר' : !c.missions.length ? 'החומר עוד לא נקרא' : !rem.length ? 'כל החומר הושלם' : !end || dates.length + 1 < rem.length ? '<span class="late">החומר לא נכנס לפני המבחן</span>' : `סיום החומר: <b>${fmt(end)}</b>, ${plural(slack, 'יום', 'ימים')} לפני המבחן`;
    return `<article class="line c-${c.color}"><div class="line-head"><h3>${esc(c.name)}</h3><span class="pct">${c.pct}%</span><p>${c.left < 0 ? 'המבחן היה' : 'מבחן'} ב-${fmt(c.exam)}${c.left >= 0 ? `, ${inDays(c.left)}` : ''}</p></div>
      <div class="line-body"><div class="bar" role="progressbar" aria-valuenow="${c.pct}" aria-valuemin="0" aria-valuemax="100" aria-label="התקדמות ב${esc(c.name)}"><i style="width:${c.pct}%"></i></div>
      <div class="facts"><span><b>${c.doneN}</b> מתוך <b>${c.missions.length}</b> משימות</span><span>השבוע: <b>${week}</b></span><span>${forecast}</span></div>
      ${missing ? `<p class="muted">${plural(missing, 'הרצאה אחת', 'הרצאות')} עוד לא באתר${S.settings.future ? ', ונשמר להן מקום בלוח' : ''}.</p>` : ''}
      ${c.local ? `<p class="muted">${localState[c.id] === 'ok' ? 'מחובר לתוכנה במחשב.' : S.local[c.id] ? 'התוכנה לא זמינה כרגע. מוצג המידע האחרון שנקרא.' : 'זו תוכנה במחשב. מחברים אותה בכפתור כאן, והדפדפן יבקש אישור.'}</p>` : ''}
      <div class="line-acts">${c.local && localState[c.id] !== 'ok' ? `<button class="btn solid" data-act="link" data-c="${c.id}">חיבור התוכנה</button>` : ''}<button class="btn main" data-act="open" data-c="${c.id}" data-n="">${c.app ? 'פתיחת התוכנה' : 'לאתר הקורס'}</button><button class="btn" data-act="expand" data-c="${c.id}" aria-expanded="${isOpen}">${isOpen ? 'הסתרת הרשימה' : c.app ? 'כל השלבים' : 'כל ההרצאות'}</button></div>
      ${isOpen ? `<ul class="lecs">${c.lectures.map((L) => { const ms = c.missions.filter((m) => m.n === L.n); if (!ms.length) return '';
        const us = L.ready ? L.units : [{ id: 'future', kind: 'learn', label: 'למדתי', total: 2, future: true }];
        return `<li class="${ms.every((m) => m.done) ? 'ok' : ''}"><span class="n">${L.n}</span><span>${esc(L.title || 'עוד לא באתר')}</span><div class="units">${us.map((u) => { const { done } = doneSteps(c, L, u), p = Math.round((100 * done) / u.total); return `<button class="unit${p >= 100 ? ' full' : ''}" style="--p:${p}%" data-act="unit" data-c="${c.id}" data-n="${L.n}" data-u="${esc(u.id)}" aria-pressed="${p >= 100}" title="${p >= 100 ? 'לחיצה מבטלת סימון ידני' : 'לחיצה מסמנת שהכול נלמד'}">${esc(u.label)} <bdi dir="ltr">${done}/${u.total}</bdi></button>`; }).join('')}</div></li>`; }).join('')}</ul>` : ''}
      </div></article>`; }).join('');
}
function renderWeek() {
  const days = sched.slice(weekFrom, weekFrom + 7), t = today();
  $('#week').innerHTML = `<div class="week-head"><h2 id="week-h">${weekFrom ? `מ-${fmt(days[0].date)}` : 'שבעת הימים הקרובים'}</h2><div><button class="btn" data-act="wk" data-d="-7" ${weekFrom ? '' : 'disabled'}>הקודם</button><button class="btn" data-act="wk" data-d="7" ${weekFrom + 7 < sched.length ? '' : 'disabled'}>הבא</button></div></div>
    <div class="days">${days.map((d) => `<div class="day${d.date === t ? ' today' : ''}"><h3>${d.date === t ? 'היום' : `יום ${['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'שבת'][weekday(d.date)]}`.replace('יום שבת', 'שבת')}<span>${fmt(d.date)}</span></h3>
      ${d.exams.map((id) => `<div class="chip exam c-${byId[id].color}"><b>מבחן ${esc(byId[id].time || '')}</b><br>${esc(byId[id].name)}</div>`).join('')}
      ${d.reviews.map((r) => `<div class="chip c-${byId[r.course].color}"><b>${esc(byId[r.course].short)}</b> חזרה למבחן</div>`).join('')}
      ${d.missions.map((m) => `<div class="chip c-${byId[m.course].color}${m.done ? ' done' : ''}"><b>${esc(byId[m.course].short)} ${m.n}</b> ${esc(m.future ? 'עוד לא באתר' : m.label)}${m.parts > 1 && !m.future ? ` <bdi dir="ltr">${m.part + 1}/${m.parts}</bdi>` : ''}</div>`).join('')}
      ${!d.exams.length && !d.reviews.length && !d.missions.length ? `<span class="muted">${d.off ? 'יום חופש' : 'פנוי'}</span>` : ''}</div>`).join('')}</div>`;
}
function renderTrail() {
  const t = today(), last = courses.map((c) => c.exam).filter(Boolean).sort().pop() || t, n = Math.max(1, Math.min(90, diffDays(S.start, last > t ? last : t) + 1));
  const total = Object.values(S.log).reduce((a, l) => a + l.length, 0);
  $('#trail').innerHTML = `<h2 id="trail-h">מה כבר עשית</h2><p class="muted">${total ? `${plural(total, 'משימה אחת', 'משימות')} מאז ${fmt(S.start)}. כל פס צבעוני הוא משימה שהושלמה.` : 'כל משימה שתסיים תוסיף כאן פס בצבע של הקורס.'}</p>
    <div class="cells">${Array.from({ length: n }, (_, i) => { const d = addDays(S.start, i), l = S.log[d] || []; return `<div class="cell${d === t ? ' today' : ''}" data-tip="${fmt(d)}|${plural(l.length, 'משימה אחת', 'משימות')}">${l.slice(0, 5).map((id) => `<i class="c-${byId[id.split(':')[0]]?.color || 'gold'}"></i>`).join('')}<span>${toDate(d).getDate()}</span></div>`; }).join('')}</div>`;
}

/* ---------- actions ---------- */
let toastT;
function toast(msg) { const el = $('#toast'); el.textContent = msg; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 3800); }
function confetti(color) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const r = $('.dial')?.getBoundingClientRect(); if (!r) return;
  const col = getComputedStyle(document.documentElement).getPropertyValue(`--${color}`);
  for (let i = 0; i < 36; i++) {
    const b = document.createElement('i'); b.className = 'bit'; b.style.cssText = `left:${r.x + 38}px;top:${r.y + 38}px;background:${i % 3 ? col : '#ffc531'}`; document.body.append(b);
    const a = Math.random() * 6.28, v = 80 + Math.random() * 190;
    b.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${Math.cos(a) * v}px,${Math.sin(a) * v + 170}px) rotate(${Math.random() * 900}deg)`, opacity: 0 }], { duration: 1000 + Math.random() * 700, easing: 'cubic-bezier(.15,.7,.4,1)' }).onfinish = () => b.remove();
  }
}
function refresh({ quiet = false } = {}) {
  const fresh = compute(); save(); render();
  if (fresh.length && !quiet) {
    const c = byId[fresh[0].split(':')[0]], { total, done } = taskState();
    confetti(c.color);
    toast(total && done === total ? 'כל התחנות של היום מאחוריך. כל הכבוד!' : fresh.length > 1 ? `${fresh.length} משימות הושלמו` : `עוד משימה הושלמה ב${c.name}`);
  }
}
/* Setting a unit by hand. Work the site itself recorded cannot be unmarked from here. */
function mark(key, L, u, c, to) {
  const { auto } = doneSteps(c, L, u);
  if (to > 0) S.manual[key] = to; else delete S.manual[key];
  if ((auto || 0) > to) toast('זה סומן באתר הקורס, אז אפשר לבטל רק שם');
  const ids = new Set(missionsOf(c.id, c.lectures, (l, x) => doneSteps(c, l, x).done, S.settings.future).filter((m) => m.done).map((m) => m.id));
  const t = today(); if (S.log[t]) S.log[t] = S.log[t].filter((id) => !id.startsWith(`${key}:`) || ids.has(id));
}
const unitOf = (c, n, uid) => { const L = c.lectures.find((x) => x.n === Number(n)); return [L, uid === 'future' ? { id: 'future', kind: 'learn', total: 2, future: true } : L.units.find((x) => x.id === uid)]; };
const ACT = {
  toggle(d) { const m = findM(d.id), c = byId[m.course], [L, u] = unitOf(c, m.n, m.unit); mark(uKey(c, L, u), L, u, c, m.done ? m.from : m.to); refresh(); },
  unit(d) { const c = byId[d.c], [L, u] = unitOf(c, d.n, d.u), full = doneSteps(c, L, u).done >= u.total; mark(uKey(c, L, u), L, u, c, full ? 0 : u.total); refresh(); },
  review(d) { const k = `${today()}:${d.c}`, id = `${d.c}:review:${today()}`, t = today(); S.reviews[k] = !S.reviews[k]; S.log[t] = (S.log[t] || []).filter((x) => x !== id); if (S.reviews[k]) { S.log[t].push(id); confetti(byId[d.c].color); } refresh(); },
  open(d) { const c = byId[d.c]; if (!c.repo && !c.url && !c.app) { toast('לקורס הזה לא הוגדר אתר'); return; } openUnit(byId[d.c], d.n ? Number(d.n) : null, d.k); },
  async link(d) { if (linking) return; linking = true; renderLink(); const ok = await syncLocal(byId[d.c], true); linking = false; linkFailed = !ok; renderLink(); if (ok) toast(`${byId[d.c].name} מחובר`); else if (S.local[d.c]) toast('אין תשובה מהמחבר במחשב'); },
  expand(d) { S.open[d.c] = !S.open[d.c]; save(); renderLines(); },
  more() { const m = sched.slice(1).flatMap((x) => x.missions)[0]; if (m) { S.plan.missions.push(m.id); refresh(); toast(`נוספה להיום: ${byId[m.course].short}, ${mTitle(m)}`); } },
  replan() { makePlan(true); refresh(); toast('היום חולק מחדש לפי מה שנשאר'); },
  cap(d) { S.plan.cap = Number(d.n); makePlan(); refresh({ quiet: true }); toast(`היום מחולק ל${d.n === '1' ? 'קורס אחד' : `עד ${d.n} קורסים`}`); },
  wk(d) { weekFrom = Math.max(0, weekFrom + Number(d.d)); renderWeek(); },
  theme() { S.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = S.theme; save(); render(); },
  settings() { renderSettings(); $('#dlg').showModal(); },
  close() { $('#dlg').close(); },
  rescan() { for (const k in S.sites) S.sites[k].tag = ''; $('#dlg').close(); scanAll(); },
  export() { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(backup(), null, 1)], { type: 'application/json' })); a.download = `study-backup-${today()}.json`; a.click(); URL.revokeObjectURL(a.href); },
  import() { $('#file').click(); },
  remove(d) { if (!confirm('להסיר את הקורס מהלוח? האתר עצמו לא יושפע.')) return; S.custom = S.custom.filter((c) => c.id !== d.c); delete S.sites[d.c]; delete S.exams[d.c]; compute(); makePlan(true); refresh({ quiet: true }); renderSettings(); },
};
document.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b && ACT[b.dataset.act]) ACT[b.dataset.act](b.dataset); });
document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('.stop')) { e.preventDefault(); ACT.open(e.target.dataset); } });
const showTip = (e) => { const el = e.target.closest?.('[data-tip]'), tip = $('#tip'); if (!el) { tip.hidden = true; return; } const [a, b] = el.dataset.tip.split('|'); tip.innerHTML = `<b>${esc(a)}</b>${esc(b)}`; tip.hidden = false; const r = el.getBoundingClientRect(), w = tip.offsetWidth; tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.x + r.width / 2 - w / 2))}px`; tip.style.top = `${r.top - tip.offsetHeight - 8 < 0 ? r.bottom + 8 : r.top - tip.offsetHeight - 8}px`; };
document.addEventListener('pointerover', showTip); document.addEventListener('focusin', showTip);
addEventListener('scroll', () => { $('#tip').hidden = true; }, true);

/* ---------- settings ---------- */
const sel = (name, val, opts) => `<select name="${name}">${opts.map(([v, l]) => `<option value="${v}" ${String(v) === String(val) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
function renderSettings() {
  const s = S.settings;
  $('#dlg').innerHTML = `<div class="dlg"><div class="dlg-head"><h2 id="dlg-h">הגדרות</h2><button class="btn" data-act="close">סגירה</button></div>
    <form id="cfg"><fieldset><legend>תאריכי המבחנים</legend>${courses.map((c) => `<div class="ex-row c-${c.color}"><span class="tag">${esc(c.short)}</span><span>${esc(c.name)}${S.custom.some((x) => x.id === c.id) ? ` <button type="button" class="btn danger" data-act="remove" data-c="${c.id}">הסרה</button>` : ''}</span><input type="date" name="exam:${c.id}" value="${c.exam}" required aria-label="תאריך המבחן ב${esc(c.name)}"><input type="time" name="time:${c.id}" value="${esc(c.time || '')}" aria-label="שעת המבחן ב${esc(c.name)}"></div>`).join('')}</fieldset>
    <fieldset style="margin-top:22px"><legend>חלוקת העבודה</legend>
      <label class="opt"><span>ימי חזרה לפני כל מבחן<small>החומר מסתיים לפניהם, והם מוקדשים למבחני עבר</small></span>${sel('reserve', s.reserve, [[0, 'בלי'], [1, 'יום אחד'], [2, 'יומיים'], [3, '3 ימים'], [4, '4 ימים']])}</label>
      <label class="opt"><span>כמה קורסים ביום<small>המתזמן מחלק את הלימוד כך שבכל יום עובדים על מספר קטן של קורסים, בתורות. הוא עובר את המספר רק אם אחרת מבחן לא ייכנס</small></span>${sel('perDay', s.perDay, [[1, 'קורס אחד'], [2, 'שני קורסים (מומלץ)'], [3, '3 קורסים'], [0, 'בלי הגבלה']])}</label>
      <label class="opt"><span>קצב<small>להקדים משימות כדי להשאיר אוויר בסוף</small></span>${sel('extra', s.extra, [[0, 'המינימום שמספיק'], [1, 'עוד משימה ביום'], [2, 'עוד 2 ביום'], [3, 'עוד 3 ביום']])}</label>
      <label class="opt"><span>לשמור מקום להרצאות שעוד לא באתר<small>בלי זה העומס יקפוץ כשהן יעלו</small></span><input type="checkbox" name="future" ${s.future ? 'checked' : ''} style="width:22px;height:22px"></label>
      <div class="opt"><span>ימים בלי לימודים</span><div class="wk">${['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'].map((d, i) => `<label><input type="checkbox" name="off" value="${i}" aria-label="יום ${DAY[i]}" ${s.off.includes(i) ? 'checked' : ''}><span>${d}</span></label>`).join('')}</div></div></fieldset></form>
    <form id="add"><fieldset><legend>הוספת קורס</legend><div class="add"><label>שם הקורס<input name="name" required maxlength="60"></label><label>שם הריפו או כתובת האתר<input name="repo" dir="ltr" placeholder="my-course-site"></label><label>תאריך המבחן<input type="date" name="exam" required></label><label>מספר הרצאות<input type="number" name="count" min="1" max="40" value="12" required></label></div>
      <p class="muted">אם באתר יש study-manifest.json, ההרצאות וההתקדמות ייקראו ממנו. אם לא, מסמנים כאן ידנית.</p><div class="btns"><button class="btn solid">הוספת הקורס</button></div></fieldset></form>
    <fieldset><legend>אתרים וגיבוי</legend><p class="muted">ההתקדמות נשמרת בדפדפן הזה בלבד. קובץ גיבוי מעביר אותה למחשב אחר, כולל ההתקדמות באתרי הקורסים.</p><div class="btns"><button class="btn" data-act="rescan">סריקה מחדש של האתרים</button><button class="btn" data-act="export">הורדת גיבוי</button><button class="btn" data-act="import">שחזור מגיבוי</button><input type="file" id="file" accept="application/json" hidden></div></fieldset></div>`;
}
$('#dlg').addEventListener('change', (e) => {
  if (e.target.id === 'file') { restore(e.target.files[0]); return; }
  if (e.target.form?.id !== 'cfg') return;
  const f = new FormData(e.target.form), off = f.getAll('off').map(Number);
  if (off.length === 7) { e.target.checked = false; toast('צריך להשאיר לפחות יום לימודים אחד'); return; }
  S.settings = { reserve: Number(f.get('reserve')), extra: Number(f.get('extra')), perDay: Number(f.get('perDay')), future: f.has('future'), off };
  if (S.plan) S.plan.cap = undefined;
  for (const c of courses) { const x = f.get(`exam:${c.id}`); if (x) S.exams[c.id] = { exam: x, time: f.get(`time:${c.id}`) || '' }; }
  weekFrom = 0; compute(); makePlan(true); refresh({ quiet: true });
});
$('#dlg').addEventListener('submit', (e) => {
  e.preventDefault(); if (e.target.id !== 'add') return;
  const f = new FormData(e.target), repo = f.get('repo').trim().replace(/^https?:\/\/yoeldavi\.github\.io\//, '').replace(/\/$/, ''), isUrl = /^https?:\/\//.test(repo);
  const used = courses.map((c) => c.color), color = ['violet', 'gold', 'pink', 'green', 'orange', 'blue'].find((c) => !used.includes(c)) || 'violet';
  const c = { id: `x${Date.now().toString(36)}`, name: f.get('name').trim(), short: `קורס ${courses.length + 1}`, color, exam: f.get('exam'), time: '', repo: isUrl ? '' : encodeURI(repo), url: isUrl ? repo : '',
    lectures: Array.from({ length: Number(f.get('count')) }, (_, i) => ({ n: i + 1, title: `הרצאה ${i + 1}`, ready: true, units: [{ id: 'learn', kind: 'learn', label: 'הרצאה', total: 1 }, { id: 'practice', kind: 'practice', label: 'תרגול', total: 1 }] })) };
  S.custom.push(c); compute(); makePlan(true); refresh({ quiet: true }); renderSettings(); toast(`${c.name} נוסף ללוח`); if (repo && !isUrl) scanAll();
});
$('#dlg').addEventListener('click', (e) => { if (e.target === $('#dlg')) $('#dlg').close(); });

/* The backup also carries the course sites' own progress, but never keys such as an AI token. */
const SITE_KEYS = /^(splLab:v1:|ecs\.(progress|slides|lecture|tut\.)|hpsp\.|db-week1-trivia|study:v1:)/;
function backup() { const sites = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (SITE_KEYS.test(k)) sites[k] = localStorage.getItem(k); } return { app: KEY, tracker: S, sites }; }
async function restore(file) {
  if (!file) return;
  try {
    const j = JSON.parse(await file.text());
    if (j.app !== KEY || !j.tracker || typeof j.sites !== 'object') throw 0;
    if (!confirm('השחזור יחליף את ההתקדמות השמורה בדפדפן הזה, כולל באתרי הקורסים. להמשיך?')) return;
    for (const [k, v] of Object.entries(j.sites)) if (SITE_KEYS.test(k) && typeof v === 'string') localStorage.setItem(k, v);
    localStorage.setItem(KEY, JSON.stringify(j.tracker)); location.reload();
  } catch { toast('זה לא קובץ גיבוי של הלוח'); }
}

/* ---------- live connection ---------- */
const localState = {};
async function syncLocal(c, connect = false) {
  if (!connect && !S.local[c.id]) return false;
  try {
    const r = await readLocal(c, S.sites[c.id]?.tag);
    const first = !S.local[c.id];
    S.local[c.id] = true; localState[c.id] = 'ok';
    // What was finished before connecting, or renumbered by an app update, is not today's work.
    if (r) { S.sites[c.id] = r; S.known = null; compute(); makePlan(true); }
    refresh({ quiet: first });
    return true;
  } catch (e) { console.warn('bridge', e.message); if (localState[c.id] !== 'off') { localState[c.id] = 'off'; renderLines(); } return false; }
}
const syncLocals = () => { for (const c of courses) if (c.local) syncLocal(c); };
let scanning = false;
async function scanAll() {
  if (scanning) return; scanning = true;
  const el = $('#sync'); el.className = 'sync busy'; el.textContent = 'בודק מה חדש באתרים';
  let changed = false; const bad = [], news = [], list = courses.filter((c) => c.repo);
  await Promise.all(list.map(async (c) => {
    try {
      const r = await scan(c, S.sites[c.id]?.tag); if (!r) return;
      const was = c.lectures.filter((L) => L.ready).length, now = r.lectures.filter((L) => L.ready).length;
      if (now > was) news.push(c.name);
      if (JSON.stringify(r.lectures) !== JSON.stringify(c.lectures)) changed = true;
      S.sites[c.id] = r;
    } catch (e) { if (!S.custom.some((x) => x.id === c.id)) bad.push(c.short); console.warn('scan', c.id, e); }
  }));
  // Content that changed shape gets new mission ids; those are not newly finished work.
  if (changed) S.known = null;
  scanning = false; refresh({ quiet: true });
  el.className = 'sync' + (bad.length ? ' bad' : ''); el.textContent = bad.length ? `אין חיבור אל ${bad.join(', ')}. מוצג המידע האחרון` : 'מחובר לכל האתרים';
  $('#notice').innerHTML = bad.length === list.length && list.length ? '<p class="notice">הלוח לא מוצא את אתרי הקורסים. הוא צריך לשבת באותה כתובת כמוהם: yoeldavi.github.io.</p>' : '';
  if (news.length) toast(`חומר חדש באתר: ${news.join(', ')}. הלוח חולק מחדש`);
}
// A course site open in another tab updates this board the moment something is finished there.
let t0; addEventListener('storage', (e) => { if (e.key === KEY) { S = load(); compute(); render(); return; } if (e.key && !SITE_KEYS.test(e.key)) return; clearTimeout(t0); t0 = setTimeout(refresh, 250); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(); syncLocals(); } });
setInterval(() => { if (S.plan?.date !== today()) { firstPaint = true; weekFrom = 0; refresh(); } if (!document.hidden) syncLocals(); }, 60000);

if (!S.theme && matchMedia('(prefers-color-scheme: dark)').matches) document.documentElement.dataset.theme = 'dark';
refresh(); scanAll(); syncLocals();
