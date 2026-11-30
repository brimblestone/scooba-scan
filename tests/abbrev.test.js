import test from 'node:test';
import assert from 'node:assert/strict';
import { ABBREVIATIONS, findAbbreviation, abbrevKey } from '../src/abbrev.js';
import { isValidCas } from '../src/cas.js';
import { Inventory } from '../src/inventory.js';

const casOf = (q) => findAbbreviation(q).map((m) => m.cas[0]);

test('every CAS number in the list passes its check digit', () => {
  const bad = ABBREVIATIONS.flatMap((e) => e.cas.filter((c) => !isValidCas(c)).map((c) => e.abbrs[0] + ' ' + c));
  assert.deepEqual(bad, []);
});

test('every entry has a name and abbreviations that can be typed', () => {
  for (const e of ABBREVIATIONS) {
    assert.ok(e.name, e.abbrs[0]);
    for (const a of e.abbrs) assert.ok(abbrevKey(a).length >= 2, a);
  }
});

test('only the known abbreviations have two meanings (a new clash is probably a mistake)', () => {
  const meanings = new Map();
  for (const e of ABBREVIATIONS) for (const a of e.abbrs) (meanings.get(abbrevKey(a)) || meanings.set(abbrevKey(a), new Set()).get(abbrevKey(a))).add(e.cas[0]);
  const shared = [...meanings].filter(([, set]) => set.size > 1).map(([k]) => k).sort();
  assert.deepEqual(shared, ['bsa', 'dea', 'dma', 'dmp', 'dms', 'etbr', 'grubbs', 'nscl', 'tea', 'tmp']);
});

test('abbreviations ignore case, spaces, hyphens, dots and subscripts', () => {
  assert.deepEqual(casOf('DBU'), ['6674-22-2']);
  assert.deepEqual(casOf(' dbu '), ['6674-22-2']);
  for (const q of ['m-CPBA', 'mcpba', 'M CPBA', 'm–CPBA']) assert.deepEqual(casOf(q), ['937-14-4'], q);
  for (const q of ["Hunig's base", 'Hünig’s base', 'hunigs base']) assert.deepEqual(casOf(q), ['7087-68-5'], q);
  for (const q of ['BF3·OEt2', 'BF3.OEt2', 'BF₃ OEt₂']) assert.deepEqual(casOf(q), ['109-63-7'], q);
});

test('parentheses matter: oxalyl chloride is not cobalt chloride', () => {
  assert.deepEqual(casOf('(COCl)2'), ['79-37-8']);
  assert.deepEqual(casOf('CoCl2'), []);
});

test('part of an abbreviation, or an unknown one, matches nothing', () => {
  for (const q of ['DB', 'DBUX', 'sodium', '', undefined]) assert.deepEqual(findAbbreviation(q), [], String(q));
});

// ---- in Find (synthetic data only) ----
const CSV = 'Chemical Name,CAS Number,Container ID\n' +
  '"1,8-Diazabicyclo[5.4.0]undec-7-ene",6674-22-2,0000000001\n' +
  'Triethylamine,121-44-8,0000000002\n' +
  'Stearic acid,57-11-4,0000000003\n' +
  'p-Toluenesulfonic acid,104-15-4,0000000004\n' +
  'p-Toluenesulfonic acid monohydrate,6192-52-5,0000000005\n';

test('search: an abbreviation finds the chemical whatever the file calls it', () => {
  const r = Inventory.fromCsv(CSV).search('DBU');
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].cas, r[0].abbr, r[0].containers[0].id], ['6674-22-2', 'DBU', '0000000001']);
});

test('search: abbreviation matches come before name matches and are not listed twice', () => {
  const inv = Inventory.fromCsv(CSV);
  assert.deepEqual(inv.search('TEA').map((x) => x.cas), ['121-44-8', '57-11-4']); // "stearic" contains "tea"
  assert.deepEqual(inv.search('et3n').map((x) => x.cas), ['121-44-8']);
});

test('search: other forms of a chemical are offered too', () => {
  assert.deepEqual(Inventory.fromCsv(CSV).search('TsOH').map((x) => x.cas), ['6192-52-5', '104-15-4']);
});

test('search: an abbreviation with nothing in the inventory returns nothing from it', () => {
  assert.deepEqual(Inventory.fromCsv(CSV).search('DIAD'), []);
});
