import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSchedule, missionsOf, addDays, diffDays, weekday } from '../js/planner.js';

const mk = (id, n) => Array.from({ length: n }, (_, i) => ({ id: `${id}:${i}`, course: id, done: false }));
const real = () => [
  { id: 'db', exam: '2027-01-17', missions: mk('db', 22) }, { id: 'ecs', exam: '2027-01-24', missions: mk('ecs', 45) },
  { id: 'spl', exam: '2027-01-31', missions: mk('spl', 30) }, { id: 'hpsp', exam: '2027-02-05', missions: mk('hpsp', 25) }];

test('every mission is scheduled once, before the review days', () => {
  const cs = real(), days = buildSchedule(cs, '2026-12-23', { reserve: 2 });
  const seen = new Set();
  for (const d of days) for (const m of d.missions) {
    assert.ok(!seen.has(m.id)); seen.add(m.id);
    assert.ok(diffDays(d.date, cs.find((c) => c.id === m.course).exam) >= 3, `${m.id} on ${d.date}`);
  }
  assert.equal(seen.size, 122);
});
test('load stays level: no day is much heavier than the first', () => {
  const loads = buildSchedule(real(), '2026-12-23').map((d) => d.missions.length);
  assert.ok(Math.max(...loads) <= loads[0] + 1, loads.join());
});
test('exam days carry no new material and review days are not heavier', () => {
  const days = buildSchedule(real(), '2026-12-23');
  assert.ok(days.filter((d) => d.exams.length).every((d) => !d.missions.length));
  const loads = days.map((d) => d.missions.length + d.reviews.length);
  assert.ok(Math.max(...loads) <= loads[0] + 1, loads.join());
});
test('courses are mixed: no course fills a whole day while others wait', () => {
  for (let n = 15; n < 60; n += 3) {
    const cs = real(); cs[1].missions = mk('ecs', n);
    const days = buildSchedule(cs, '2026-12-23').slice(0, 14);
    for (const d of days) if (d.missions.length > 2) assert.ok(new Set(d.missions.map((m) => m.course)).size > 1, `${n} ${d.date}`);
    assert.equal(buildSchedule(cs, '2026-12-23').flatMap((d) => d.missions).length, 77 + n);
  }
});
test('days off stay empty and deadlines still hold', () => {
  const days = buildSchedule(real(), '2026-12-23', { reserve: 2, off: [5, 6] });
  assert.ok(days.filter((d) => [5, 6].includes(weekday(d.date))).every((d) => !d.missions.length && !d.reviews.length));
  assert.equal(days.flatMap((d) => d.missions).length, 122);
});
test('missing days raises the daily load, finishing work lowers it', () => {
  const at = (day, n) => buildSchedule([{ id: 'a', exam: '2027-01-20', missions: mk('a', n) }], day)[0].missions.length;
  assert.ok(at('2027-01-10', 30) > at('2026-12-23', 30));
  assert.ok(at('2027-01-10', 5) < at('2027-01-10', 30));
});
test('inside the review window leftovers are still planned; past exams vanish', () => {
  const days = buildSchedule([{ id: 'a', exam: '2027-01-02', missions: mk('a', 3) }, { id: 'old', exam: '2026-12-01', missions: mk('old', 3) }], '2027-01-01');
  assert.equal(days[0].missions.length, 3); assert.equal(days[0].reviews.length, 1); assert.deepEqual(days[1].exams, ['a']);
  assert.deepEqual(buildSchedule([], '2027-01-01'), []);
});
test('missions slice a unit fully and follow the finished count', () => {
  const lec = [{ n: 1, title: 't', ready: true, units: [{ id: 'learn', kind: 'learn', label: 'l', total: 50 }] }, { n: 2, title: '', ready: false, units: [] }];
  const ms = missionsOf('ecs', lec, () => 30);
  assert.deepEqual(ms.filter((m) => !m.future).map((m) => [m.from, m.to, m.got, m.done]), [[0, 25, 25, true], [25, 50, 5, false]]);
  assert.equal(ms.filter((m) => m.future).length, 2);
  assert.equal(missionsOf('ecs', lec, () => 0, false).length, 2);
});
test('dates survive the clock change', () => assert.equal(addDays('2027-03-25', 3), '2027-03-28'));

test('perDay caps the courses that share a day, and still meets every deadline', () => {
  for (const perDay of [1, 2, 3]) {
    const cs = real(), days = buildSchedule(cs, '2026-12-23', { reserve: 2, perDay });
    const seen = new Set();
    for (const d of days) {
      for (const m of d.missions) { assert.ok(!seen.has(m.id)); seen.add(m.id); assert.ok(diffDays(d.date, cs.find((c) => c.id === m.course).exam) >= 3); }
      if (!d.spill) assert.ok(new Set(d.missions.map((m) => m.course)).size <= perDay, `${d.date} perDay=${perDay}`);
    }
    assert.equal(seen.size, 122);
    assert.ok(days.filter((d) => d.spill).length <= (perDay === 1 ? 8 : 3), `spill ${perDay}`);
  }
});
test('perDay: every active course gets days in turn, none is starved', () => {
  const days = buildSchedule(real(), '2026-12-23', { perDay: 2 }).slice(0, 8), seen = new Set(days.flatMap((d) => d.missions.map((m) => m.course)));
  assert.equal(seen.size, 4);
});
test("today's list can be fixed by hand and the rest still fits", () => {
  const cs = real(), ids = cs[0].missions.slice(0, 3).map((m) => m.id);
  const days = buildSchedule(cs, '2026-12-23', { perDay: 2, perDayFirst: 1 });
  assert.equal(new Set(days[0].missions.map((m) => m.course)).size, 1);
  assert.equal(days.flatMap((d) => d.missions).length, 122);
  const f = buildSchedule(cs, '2026-12-23', { perDay: 2, fixed: { ids, reviews: [] } });
  assert.deepEqual(f[0].missions.map((m) => m.id), ids);
  assert.equal(f.flatMap((d) => d.missions).length, 122);
});
