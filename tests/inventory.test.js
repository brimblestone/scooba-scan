import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, parseCsvRows } from '../src/csv.js';
import { Inventory, normTag, toContainer, ageInDays } from '../src/inventory.js';

// Synthetic data only: never put real inventory rows in tests (this repo is public).
const CSV = '﻿"Chemical Name","CAS Number","Location (space)",Bench,Shelf,"Specific Location Note",Amount,Units,"Container ID","Container Status"\r\n' +
  '"Acetone, ACS",67-64-1,"Room 1",B2,S3,freezer,5.00000000,ml,0000000123,Normal\r\n' +
  '"Ethanol ""200 proof""\nline two",64-17-5,"Room 2",,,,1.50000000,L,00000000456,Normal\r\n' +
  'Old tag chemical,7647-14-5,,,,,10,g,000789,Normal\r\n' +
  'Odd id,,,,,,,,C-90000001,Normal\r\n' +
  '\r\n';

test('csv: quoted commas, escaped quotes, newlines in quotes, BOM, blank lines', () => {
  const rows = parseCsvRows(CSV);
  assert.equal(rows.length, 5);
  assert.equal(rows[1][0], 'Acetone, ACS');
  assert.equal(rows[2][0], 'Ethanol "200 proof"\nline two');
});

test('csv: objects keyed by header, short rows padded', () => {
  const objs = parseCsv('a,b,c\n1,2\n');
  assert.deepEqual(objs, [{ a: '1', b: '2', c: '' }]);
});

test('csv: a quotation mark in the middle of a field is ordinary text and drops no rows', () => {
  const rows = parseCsvRows('name,note,id\nTubing,6" long,1\nAcetone,ok,2\nEthanol,say "hi",3\n');
  assert.deepEqual(rows.map((r) => r[2]), ['id', '1', '2', '3']);
  assert.equal(rows[1][1], '6" long');
  assert.equal(rows[3][1], 'say "hi"');
});

test('csv: a quoted field that never closes, or closes mid-field, is refused rather than swallowing rows', () => {
  assert.throws(() => parseCsvRows('a,b\n1,"never closed\n2,x\n3,y\n'), /Row 2 .*does not close/);
  assert.throws(() => parseCsvRows('a,b\n1,"opened\n2,"x"\n3,y\n'), /does not close/);
  assert.deepEqual(parseCsvRows('a,b\n"1" ,""\n'), [['a', 'b'], ['1 ', '']]);
});

test('fromCsv: a broken file is refused with the reason', () => {
  assert.throws(() => Inventory.fromCsv('Chemical Name,CAS Number,Container ID\n"Acetone,67-64-1,0000000001\n'), /does not close/);
});

test('normTag: leading zeros and formats', () => {
  assert.equal(normTag('0000090001'), '90001');
  assert.equal(normTag('00000090001'), '90001');
  assert.equal(normTag(' 090001 '), '90001');
  assert.equal(normTag('0000'), '0');
  assert.equal(normTag('c-90000001'), 'C-90000001');
});

test('inventory: tag lookup tolerates zero padding and different tag lengths', () => {
  const inv = Inventory.fromCsv(CSV);
  assert.equal(inv.size, 4);
  assert.equal(inv.lookupTag('0000000123')[0].name, 'Acetone, ACS');
  assert.equal(inv.lookupTag('0000000456')[0].cas, '64-17-5'); // 11-digit id in the file, 10-digit barcode
  assert.equal(inv.lookupTag('000789')[0].cas, '7647-14-5'); // old 6-digit tag
  assert.equal(inv.lookupTag('C-90000001')[0].name, 'Odd id');
  assert.deepEqual(inv.lookupTag('0000099999'), []);
});

test('toSaved keeps only the details the app shows', () => {
  const inv = Inventory.fromCsv('Chemical Name,CAS Number,Container ID,Location (space),Amount,Units,Chemical Owner,Notes,Manufacturer,Container Status\n' +
    'Acetone,67-64-1,0000000001,Room 1,5,ml,OWNER-X,NOTE-X,MAKER-X,STATUS-X\n');
  const saved = inv.toSaved();
  assert.deepEqual(Object.keys(saved[0]).sort(), ['amount', 'bench', 'cas', 'id', 'name', 'note', 'shelf', 'space', 'where']);
  assert.ok(!/OWNER-X|NOTE-X|MAKER-X|STATUS-X/.test(JSON.stringify(saved)));
});

test('fromSaved rebuilds the same lookups', () => {
  const inv = Inventory.fromCsv(CSV);
  const back = Inventory.fromSaved(JSON.parse(JSON.stringify(inv.toSaved())));
  assert.equal(back.size, inv.size);
  assert.deepEqual(back.all, inv.all);
  assert.equal(back.lookupBarcode('0000000123')[0].name, 'Acetone, ACS');
  assert.equal(back.search('67641')[0].cas, '67-64-1');
});

test('fromSaved rejects unusable data and drops unexpected fields', () => {
  for (const bad of [undefined, null, 'text', [], [{ name: 'no id' }]]) assert.throws(() => Inventory.fromSaved(bad));
  const inv = Inventory.fromSaved([{ id: '0000000001', owner: 'x' }]);
  assert.deepEqual(inv.all[0], { id: '0000000001', cas: '', name: '', amount: '', where: '', space: '', bench: '', shelf: '', note: '' });
  assert.equal(inv.noPlaces, true); // saved before Shelf check
  assert.equal(Inventory.fromSaved(Inventory.fromCsv(CSV).toSaved()).noPlaces, false);
});

test('lookupBarcode: padded tags and exact IDs match', () => {
  const inv = Inventory.fromCsv(CSV);
  assert.equal(inv.lookupBarcode('0000000123')[0].name, 'Acetone, ACS');
  assert.equal(inv.lookupBarcode('0000000456')[0].cas, '64-17-5'); // 10-digit barcode, 11-digit id in the file
  assert.equal(inv.lookupBarcode('000789')[0].cas, '7647-14-5');   // old 6-digit label, exactly as in the file
  assert.equal(inv.lookupBarcode('c-90000001')[0].name, 'Odd id');
});

test('lookupBarcode: short vendor or lot numbers are not lab containers', () => {
  const inv = Inventory.fromCsv('Chemical Name,CAS Number,Container ID\nSodium thing,7647-14-5,0000045017\n');
  for (const scanned of ['45017', '045017', '0045017', '00045017', '1000045017', '4501', ''])
    assert.deepEqual(inv.lookupBarcode(scanned), [], scanned);
  assert.equal(inv.lookupBarcode('0000045017').length, 1);
  assert.equal(inv.lookupTag('45017').length, 1); // typing the number in Find still works
});

test('lookupBarcode: padded tags still match if a spreadsheet stripped the zeros from the file', () => {
  const inv = Inventory.fromCsv('Chemical Name,CAS Number,Container ID\nSodium thing,7647-14-5,45017\n');
  assert.equal(inv.lookupBarcode('0000045017').length, 1);
});

test('inventory: CAS lookup and tidy location/amount', () => {
  const inv = Inventory.fromCsv(CSV);
  const c = inv.lookupCas('67-64-1')[0];
  assert.equal(c.where, 'Room 1 · bench B2 · shelf S3 · freezer');
  assert.equal(c.amount, '5 ml');
  assert.deepEqual(inv.lookupCas('0-00-0'), []);
});

test('toContainer: column names are case-insensitive', () => {
  const c = toContainer({ 'container id': '0000000001', 'cas number': '50-00-0', 'chemical name': 'Formaldehyde' });
  assert.deepEqual([c.id, c.cas, c.name], ['0000000001', '50-00-0', 'Formaldehyde']);
});

test('amount: trailing zeros are trimmed only after a decimal point', () => {
  const shown = (a) => toContainer({ Amount: a, Units: 'g' }).amount;
  assert.equal(shown('2.50000000'), '2.5 g');
  assert.equal(shown('100.00000000'), '100 g');
  assert.equal(shown('0.00000000'), '0 g');
  assert.equal(shown('500'), '500 g');   // spreadsheet re-save: must not become "5 g"
  assert.equal(shown('10'), '10 g');
});

test('fromCsv: rejects files that are not the inventory export', () => {
  assert.throws(() => Inventory.fromCsv('Fruit,Colour\napple,red\n'), /Missing columns: Container ID, CAS Number, Chemical Name/);
  assert.throws(() => Inventory.fromCsv('Chemical Name,CAS Number\nAcetone,67-64-1\n'), /Missing column: Container ID/);
  assert.throws(() => Inventory.fromCsv(''), /no rows/);
  assert.throws(() => Inventory.fromCsv('Chemical Name,CAS Number,Container ID\n'), /no rows/);
  assert.throws(() => Inventory.fromCsv('Chemical Name,CAS Number,Container ID\nAcetone,67-64-1,\n'), /Container ID/);
});

test('fromCsv: required columns match regardless of case', () => {
  assert.equal(Inventory.fromCsv('chemical name,cas number,container id\nAcetone,67-64-1,0000000001\n').size, 1);
});

test('ageInDays counts calendar days', () => {
  const at = (d, h) => new Date(2026, 0, d, h).getTime();
  assert.equal(ageInDays(at(1, 1), at(1, 23)), 0);
  assert.equal(ageInDays(at(1, 23), at(2, 1)), 1);
  assert.equal(ageInDays(at(1, 12), at(31, 12)), 30);
  assert.equal(ageInDays(at(5, 12), at(1, 12)), 0); // clock moved backwards
});

// ---- Find mode search (synthetic data only) ----
const FIND_CSV = '"Chemical Name","CAS Number","Location (space)",Bench,Shelf,"Container ID"\r\n' +
  'Acetone,67-64-1,Room 1,B1,S1,0000000001\r\n' +
  '"Acetone, ACS",67-64-1,Room 2,B2,S2,0000000002\r\n' +
  'Acetone-d6,666-52-4,Room 1,B1,S3,0000000003\r\n' +
  'Ethyl acetate,141-78-6,Room 3,B3,S4,0000000004\r\n' +
  'Sodium chloride,7647-14-5,Room 4,B4,S5,0000000005\r\n' +
  'No cas thing,,Room 5,B5,S6,0000000006\r\n';

test('search: groups containers by chemical and ranks starts-with first', () => {
  const inv = Inventory.fromCsv(FIND_CSV);
  const r = inv.search('acetone');
  assert.equal(r[0].cas, '67-64-1');
  assert.equal(r[0].containers.length, 2);
  assert.equal(r[1].cas, '666-52-4');
  assert.equal(r.length, 2); // "Ethyl acetate" does not contain "acetone"
});

test('search: every word must match, any order', () => {
  const inv = Inventory.fromCsv(FIND_CSV);
  assert.equal(inv.search('chloride sodium')[0].cas, '7647-14-5');
  assert.deepEqual(inv.search('sodium zzz'), []);
});

test('search: CAS prefix and full CAS', () => {
  const inv = Inventory.fromCsv(FIND_CSV);
  assert.equal(inv.search('67-64')[0].cas, '67-64-1');
  assert.equal(inv.search('67-64-1')[0].containers.length, 2);
  assert.deepEqual(inv.search('99-99'), []);
});

test('search: tag number, with or without leading zeros', () => {
  const inv = Inventory.fromCsv(FIND_CSV);
  const r = inv.search('0000000004');
  assert.equal(r[0].kind, 'tag');
  assert.equal(r[0].label, 'Ethyl acetate');
  assert.equal(inv.search('4')[0] === undefined, true); // too short to search
  assert.equal(inv.search('000004')[0].tag, '0000000004');
});

test('search: groups chemicals without a CAS by name; short queries return nothing', () => {
  const inv = Inventory.fromCsv(FIND_CSV);
  assert.equal(inv.search('no cas')[0].label, 'No cas thing');
  assert.deepEqual(inv.search('a'), []);
  assert.deepEqual(inv.search(''), []);
});

test('search: respects the limit', () => {
  const rows = ['"Chemical Name","CAS Number","Container ID"'];
  for (let i = 0; i < 30; i++) rows.push(`Widget ${i},,${String(i).padStart(10, '0')}`);
  assert.equal(Inventory.fromCsv(rows.join('\n')).search('widget', 5).length, 5);
});

// ---- CAS typed without hyphens (the iPhone number pad has no hyphen key) ----
test('search: a CAS typed without hyphens finds it', () => {
  const inv = Inventory.fromCsv(FIND_CSV);
  assert.equal(inv.search('67641')[0].cas, '67-64-1');          // full CAS, digits only
  assert.equal(inv.search('6764')[0].cas, '67-64-1');           // partial, digits only
  assert.equal(inv.search('141786')[0].cas, '141-78-6');
  assert.equal(inv.search('7647145')[0].cas, '7647-14-5');
});

test('search: spaces, dots and typographic dashes in a CAS', () => {
  const inv = Inventory.fromCsv(FIND_CSV);
  assert.equal(inv.search('67 64 1')[0].cas, '67-64-1');
  assert.equal(inv.search('67\u201364\u20131')[0].cas, '67-64-1');  // en dashes from iOS smart punctuation
  assert.equal(inv.search('67\u201464\u20141')[0].cas, '67-64-1');  // em dashes
});

test('search: digits still find a tag, and short or unknown digits do not misfire', () => {
  const inv = Inventory.fromCsv(FIND_CSV);
  assert.equal(inv.search('0000000004')[0].kind, 'tag');
  assert.deepEqual(inv.search('99999'), []);
  assert.deepEqual(inv.search('67'), []);                       // two digits, no hyphen: too vague to be a CAS
});
