/* Pure planning logic: no DOM, no storage. Dates are local 'YYYY-MM-DD' strings. */

export const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const toDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
export const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); };
export const diffDays = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5);
export const weekday = (s) => toDate(s).getDay();

/* One mission is a sitting-sized slice of a unit. */
const SLICE = {
  ecs: { learn: 25, tut: 12, practice: 20 },
  spl: { learn: 5, tut: 8, practice: 12 },
  hpsp: { learn: 6, tut: 6, practice: 25 },
  db: { learn: 14, tut: 14, practice: 20 },
  algo: { learn: 4, tut: 4, practice: 4 },
};
const FALLBACK = { learn: 8, tut: 10, practice: 15 };
export const FUTURE_MISSIONS = 2;

/* doneOf(lecture, unit) -> number of finished steps */
export function missionsOf(courseId, lectures, doneOf, includeFuture = true) {
  const out = [];
  for (const L of [...lectures].sort((a, b) => a.n - b.n)) {
    const units = L.ready ? L.units : includeFuture ? [{ id: 'future', kind: 'learn', label: 'עוד לא באתר', total: FUTURE_MISSIONS, future: true }] : [];
    for (const u of units) {
      const size = u.future ? 1 : (SLICE[courseId] || FALLBACK)[u.kind];
      const parts = u.whole ? 1 : Math.max(1, Math.round(u.total / size));
      const done = Math.min(u.total, doneOf(L, u));
      for (let k = 0; k < parts; k++) {
        const from = Math.round((u.total * k) / parts), to = Math.round((u.total * (k + 1)) / parts);
        out.push({ id: `${courseId}:${L.n}.${u.id}:${k}/${parts}`, course: courseId, n: L.n, unit: u.id, kind: u.kind, label: u.label, title: L.title, future: !!u.future,
          part: k, parts, from, to, got: Math.max(0, Math.min(to, done) - from), done: done >= to });
      }
    }
  }
  return out;
}

/* courses: [{ id, exam, missions }] -> [{ date, off, exams, reviews, missions }]
   No new material on an exam day, and a review session counts as one mission.
   Every day gets the smallest load that still meets all the deadlines, and the load
   is shared between courses in proportion to how urgent each one is.

   perDay (0 = no limit) caps how many different courses share one day. Courses take turns:
   each day every course earns credit equal to the pace it needs, the courses with the most
   credit are studied, and credit is spent per mission. So nobody is starved, and the
   deadlines still hold. perDayFirst overrides the cap for the first day only (the student's
   choice for today, followed strictly). A day exceeds the cap only when a deadline cannot
   be met otherwise (day.spill). fixed = { ids, reviews } is today's list that was already
   handed out: it is taken as given and only used to carry the credits forward. */
export function buildSchedule(courses, today, { reserve = 2, off = [], extra = 0, perDay = 0, perDayFirst, fixed } = {}) {
  const live = courses.filter((c) => c.exam && c.exam >= today).sort((a, b) => (a.exam < b.exam ? -1 : a.exam > b.exam ? 1 : 0))
    .map((c) => ({ ...c, queue: c.missions.filter((m) => !m.done), lastLearn: addDays(c.exam, -reserve - 1) }));
  const days = [];
  const credit = Object.fromEntries(live.map((c) => [c.id, 0]));
  let yest = new Set();
  if (!live.length) return days;
  const end = live[live.length - 1].exam;
  const isFree = (d) => !off.includes(weekday(d)) && !live.some((c) => c.exam === d);
  const reviewsOn = (d) => (isFree(d) ? live.filter((c) => { const n = diffDays(d, c.exam); return n >= 1 && n <= reserve; }) : []);
  const count = (from, to, f) => { let n = 0; for (let d = from; d <= to; d = addDays(d, 1)) n += f(d); return n; };
  for (let d = today; d <= end; d = addDays(d, 1)) {
    const day = { date: d, off: off.includes(weekday(d)), exams: live.filter((c) => c.exam === d).map((c) => c.id), reviews: [], missions: [], spill: false };
    days.push(day);
    day.reviews = reviewsOn(d).map((c) => ({ course: c.id, left: diffDays(d, c.exam) }));
    const first = d === today;
    if (first && fixed) {
      // Today's list was handed out in the morning: take it as given, and carry the credits forward.
      day.reviews = fixed.reviews || [];
      const ids = new Set(fixed.ids);
      for (const c of live) {
        const left = Math.max(1, count(d, c.lastLearn >= d ? c.lastLearn : addDays(c.exam, -1), (x) => (isFree(x) ? 1 : 0)));
        if (isFree(d) && d < c.exam) credit[c.id] += c.queue.length / left;
        const given = c.missions.filter((m) => ids.has(m.id));
        credit[c.id] -= given.length;
        c.queue = c.queue.filter((m) => !ids.has(m.id));
        day.missions.push(...given);
      }
      const order = fixed.ids; day.missions.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
      continue;
    }
    if (!isFree(d)) continue;
    const act = live.filter((c) => c.queue.length && d < c.exam);
    if (!act.length) continue;
    const until = act.map((c) => (c.lastLearn >= d ? c.lastLearn : addDays(c.exam, -1)));
    const left = until.map((u) => Math.max(1, count(d, u, (x) => (isFree(x) ? 1 : 0))));
    const revs = until.map((u) => count(d, u, (x) => reviewsOn(x).length));
    let level = 0, cum = 0;
    const cums = act.map((c, i) => { cum += c.queue.length; level = Math.max(level, (cum + revs[i]) / left[i]); return cum; });
    const load = Math.ceil(level - 1e-9), now = day.reviews.length;
    let total = Math.min(cum, Math.max(0, load - now) + extra);
    act.forEach((c, i) => { credit[c.id] += c.queue.length / left[i]; });
    // Which courses may share today.
    const cap = first && perDayFirst != null ? perDayFirst : perDay;
    const strict = first && perDayFirst != null;
    let allowed = new Set(act.map((_, i) => i));
    if (cap > 0 && act.length > cap) {
      const order = act.map((_, i) => i).sort((a, b) => credit[act[b].id] - credit[act[a].id] || a - b);
      allowed = new Set(order.slice(0, cap));
      const room = () => [...allowed].reduce((n, i) => n + act[i].queue.length, 0);
      const needOk = () => act.every((_, k) => {
        const need = cums[k] - (load * (left[k] - 1) - (revs[k] - now));
        return need <= 0 || [...allowed].filter((i) => i <= k).reduce((n, i) => n + act[i].queue.length, 0) >= need;
      });
      if (strict) total = Math.min(total, room());
      else for (const i of order.slice(cap)) { if (room() >= total && needOk()) break; allowed.add(i); day.spill = true; }
    }
    const given = act.map(() => 0);
    const give = (i) => { day.missions.push(act[i].queue.shift()); given[i]++; credit[act[i].id] -= 1; };
    const size = () => given.reduce((a, b) => a + b, 0);
    // The most urgent allowed course per slot already given today, among the first k+1 deadlines.
    const pick = (k) => {
      let best = -1, score = -1;
      act.forEach((c, i) => { if (i > k || !c.queue.length || !allowed.has(i)) return; const s = (c.queue.length + given[i]) / left[i] / (given[i] + 1) + 1e-6 * credit[c.id]; if (s > score + 1e-9) { score = s; best = i; } });
      return best;
    };
    // First what cannot wait: slots without which some deadline would need a heavier day later.
    act.forEach((_, k) => {
      const need = cums[k] - (load * (left[k] - 1) - (revs[k] - now));
      for (let g = given.slice(0, k + 1).reduce((a, b) => a + b, 0); g < need && size() < total; g++) {
        const i = pick(k);
        if (i < 0) break;
        give(i);
      }
    });
    while (size() < total) { const i = pick(act.length - 1); if (i < 0) break; give(i); }
    const order = [...new Set(day.missions.map((m) => m.course))];
    yest = new Set(order);
    day.missions.sort((a, b) => order.indexOf(a.course) - order.indexOf(b.course));
  }
  return days;
}
