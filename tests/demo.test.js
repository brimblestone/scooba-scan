import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCsv } from '../src/csv.js';
import { Inventory } from '../src/inventory.js';
import { isValidCas } from '../src/cas.js';

const text = readFileSync(new URL('../web/demo-inventory.csv', import.meta.url), 'utf8');
const rows = parseCsv(text);

// The demo file is the one CSV allowed into this public repo. These guard against real inventory data landing in it.
test('demo inventory holds only made-up containers', () => {
  assert.ok(rows.length >= 10 && rows.length <= 30, String(rows.length));
  for (const r of rows) {
    assert.match(r['Container ID'], /^DEMO-\d{4}$/);
    assert.equal(r['Location (space)'], 'Demo Lab');
  }
  assert.deepEqual(Object.keys(rows[0]), ['Chemical Name', 'CAS Number', 'Location (space)', 'Bench', 'Shelf', 'Specific Location Note', 'Amount', 'Units', 'Container ID']);
});

test('every demo container is found by its barcode, and its CAS number is valid', () => {
  const inv = Inventory.fromCsv(text);
  assert.equal(new Set(inv.all.map((c) => c.id)).size, inv.size);
  for (const c of inv.all) {
    assert.deepEqual(inv.lookupBarcode(c.id).map((x) => x.id), [c.id]);
    assert.ok(isValidCas(c.cas), c.cas);
  }
});

test('the searches the demo page suggests work', () => {
  const inv = Inventory.fromCsv(text);
  assert.equal(inv.search('DBU')[0].containers.length, 1);
  assert.equal(inv.search('acetone')[0].containers.length, 2);
  assert.deepEqual(inv.search('demo-0009').map((r) => [r.kind, r.tag]), [['tag', 'DEMO-0009']]);
});
