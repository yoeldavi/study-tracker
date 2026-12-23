import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
test('version.txt matches the page', () => {
  const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8').match(/PAGE_VERSION = '(\d+)'/)[1];
  assert.equal(readFileSync(new URL('../version.txt', import.meta.url), 'utf8').trim(), page);
});
