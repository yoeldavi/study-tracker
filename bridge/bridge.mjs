/* Connects the desktop app "Algo Bootcamp" to the study tracker.
   Read-only: it reads the app's study log and course path from disk, and offers the tracker
   (and no other site) the stage names and the ids of finished items. Notes, answers and
   keys are never read out. Listens on this computer only. */
import { createServer } from 'node:http';
import { readFileSync, openSync, readSync, closeSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';

const PORT = 5318;
const HOME = join(process.env.LOCALAPPDATA || '', 'AlgoBootcamp');
const ORIGINS = ['https://yoeldavi.github.io', ...(process.env.TRACKER_TEST_ORIGIN ? [process.env.TRACKER_TEST_ORIGIN] : [])];

function readPacked(file, key) {
  const fd = openSync(file, 'r');
  try {
    const at = (pos, n) => { const b = Buffer.alloc(n); readSync(fd, b, 0, n, pos); return b; };
    const head = at(0, 12);
    if (head.toString('latin1', 0, 8) !== 'ALGOBC01') throw new Error('unknown bootcamp.dat format');
    const size = head.readUInt32LE(8), entry = JSON.parse(at(12, size).toString('utf8'))[key];
    const raw = at(12 + size + entry[0], entry[1]);
    return JSON.parse((entry[2] ? gunzipSync(raw) : raw).toString('utf8'));
  } finally { closeSync(fd); }
}

export function toLectures(levels) {
  return levels.map((l, i) => {
    const queue = [...new Set((l.queue || []).map((q) => q.item))], sim = [...new Set(l.sim?.items || [])];
    return { n: i + 1, title: l.title, ready: true, units: [
      ...(queue.length ? [{ id: 'practice', kind: 'practice', label: 'פריטים', ids: queue, total: queue.length }] : []),
      ...(sim.length ? [{ id: 'sim', kind: 'practice', label: 'סימולציה', ids: sim, total: sim.length, whole: true }] : []),
    ] };
  }).filter((l) => l.units.length);
}

/* Same rule as the app: an item is finished once it is rated, unless the last rating is "unclear" or it was reset. */
export function finishedItems(events) {
  const rating = new Map();
  for (const e of [...events].sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0))) {
    if (e.type === 'rating') rating.set(e.item, e.value);
    if (e.type === 'reset' && Array.isArray(e.steps)) for (const s of e.steps) if (typeof s === 'string' && s.startsWith('item:')) rating.delete(s.slice(5));
  }
  return new Set([...rating].filter(([, v]) => v !== 'unclear').map(([k]) => k));
}

let cache = {};
function snapshot() {
  const dat = join(dirname(JSON.parse(readFileSync(join(HOME, 'shortcut.json'), 'utf8')).boot), 'bootcamp.dat');
  const stamp = `${dat}:${statSync(dat).mtimeMs}`;
  if (cache.stamp !== stamp) cache = { stamp, lectures: toLectures(readPacked(dat, 'packed.json').bundle.plan.levels) };
  const events = [];
  for (const line of readFileSync(join(HOME, 'data', 'events.jsonl'), 'utf8').split('\n')) if (line.trim()) try { events.push(JSON.parse(line)); } catch { /* a line still being written */ }
  const done = finishedItems(events), progress = {};
  for (const l of cache.lectures) for (const u of l.units) progress[`${l.n}.${u.id}`] = u.ids.filter((id) => done.has(id));
  return { lectures: cache.lectures, progress };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  createServer((req, res) => {
    const origin = req.headers.origin, okHost = [`127.0.0.1:${PORT}`, `localhost:${PORT}`].includes(req.headers.host);
    const send = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(body && JSON.stringify(body)); };
    if (!okHost || !ORIGINS.includes(origin)) return send(403, { error: 'forbidden' });
    res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin');
    if (req.method === 'OPTIONS') { res.setHeader('Access-Control-Allow-Methods', 'GET'); res.setHeader('Access-Control-Allow-Private-Network', 'true'); return send(204); }
    if (req.method !== 'GET' || req.url !== '/progress') return send(404, { error: 'not found' });
    try { send(200, snapshot()); } catch (e) { console.error(e.message); send(500, { error: 'cannot read Algo Bootcamp data' }); }
  }).on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? 'The bridge is already running.' : e.message); process.exit(e.code === 'EADDRINUSE' ? 0 : 1); })
    .listen(PORT, '127.0.0.1', () => console.log(`Bridge is running on 127.0.0.1:${PORT}`));
}
