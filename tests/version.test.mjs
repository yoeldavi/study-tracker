import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
test('version.txt and every file address match the page version', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8'), page = html.match(/PAGE_VERSION = '(\d+)'/)[1];
  assert.equal(readFileSync(new URL('../version.txt', import.meta.url), 'utf8').trim(), page);
  const used = [...html.matchAll(/\?v=(\d+)/g)].map((m) => m[1]);
  assert.equal(used.length, 5);
  assert.ok(used.every((v) => v === page), used.join());
});
