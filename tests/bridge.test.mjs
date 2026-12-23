import test from 'node:test';
import assert from 'node:assert/strict';
import { toLectures, finishedItems } from '../bridge/bridge.mjs';

const r = (item, value, ts) => ({ type: 'rating', item, value, ts });
test('finished means rated, last rating wins, reset clears', () => {
  const done = finishedItems([r('a', 'alone', '1'), r('b', 'unclear', '1'), r('c', 'unclear', '1'), r('c', 'hints', '2'), r('d', 'alone', '1'), { type: 'reset', steps: ['item:d'], ts: '2' }, { type: 'open', item: 'e', ts: '1' }]);
  assert.deepEqual([...done].sort(), ['a', 'c']);
});
test('stages become lectures, empty stages are dropped, numbers stay', () => {
  const l = toLectures([{ title: 'x', queue: [{ item: 'a' }, { item: 'a' }] }, { title: 'none', queue: [] }, { title: 's', queue: [], sim: { items: ['q'] } }]);
  assert.deepEqual(l.map((x) => [x.n, x.units.map((u) => `${u.id}${u.total}`)]), [[1, ['practice1']], [3, ['sim1']]]);
});
