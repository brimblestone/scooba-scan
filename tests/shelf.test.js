import test from 'node:test';
import assert from 'node:assert/strict';
import { Inventory } from '../src/inventory.js';
import { ShelfCheck, listPlaces, searchPlaces, placeOf, placeKey, placeLabel, roomLabel, placeFields, addMove, groupMoves, idsText, applyMoves } from '../src/shelf.js';

// Made-up containers. Places are named in the note; one only has a bench.
const CSV = 'Chemical Name,CAS Number,Location (space),Bench,Shelf,Specific Location Note,Container ID\n' +
  'Toluene,108-88-3,Test Hall - 101,,,Top shelf,0000090001\n' +
  'Xylene,1330-20-7,Test Hall - 101,,,top shelf ,0000090002\n' +
  'Benzyl bromide,100-39-0,Test Hall - 101,,,Cabinet B,0000090003\n' +
  'Anisole,100-66-3,Test Hall - 202,,,Top shelf,0000090004\n' +
  'Hexane,110-54-3,Test Hall - 101,Pat Bench,,,0000090005\n' +
  'Nowhere,64-17-5,Test Hall - 101,,,,0000090006\n';
const inv = () => Inventory.fromCsv(CSV);
const at = (i, label, room) => listPlaces(i.all).find((p) => p.label.toLowerCase() === label.toLowerCase() && p.room === room).place;

test('places: case and spaces ignored, rooms kept apart, unnamed spots left out', () => {
  const places = listPlaces(inv().all);
  assert.deepEqual(places.map((p) => [p.label, p.room, p.count]), [
    ['Top shelf', 'Room 101', 2], ['Cabinet B', 'Room 101', 1], ['Pat Bench', 'Room 101', 1], ['Top shelf', 'Room 202', 1],
  ]);
  assert.deepEqual(searchPlaces(places, 'cabinet b').map((p) => p.label), ['Cabinet B']);
  assert.deepEqual(searchPlaces(places, 'top').map((p) => p.label), ['Top shelf', 'Top shelf']);
  assert.deepEqual(searchPlaces(places, 'b').map((p) => p.label), ['Cabinet B', 'Pat Bench']); // starts-with first
  assert.deepEqual(searchPlaces(places, '202').map((p) => p.room), ['Room 202']);
  assert.equal(searchPlaces(places, '').length, 4);
});

test('place names and the SciShield fields to fill in', () => {
  assert.equal(roomLabel('Test Hall - 101'), 'Room 101');
  assert.equal(roomLabel('Demo Lab'), 'Demo Lab');
  assert.equal(placeLabel(placeOf({ bench: 'A', shelf: '2' })), 'Bench A, shelf 2');
  assert.equal(placeLabel(placeOf({ bench: 'A', note: 'freezer' })), 'freezer'); // the note wins
  assert.equal(placeLabel({ bench: 'Pat Bench' }), 'Pat Bench');
  assert.deepEqual(placeFields({ space: 'Test Hall - 101', note: 'Cabinet B' }), [['Location (space)', 'Test Hall - 101'], ['Specific Location Note', 'Cabinet B']]);
  assert.deepEqual(placeFields({ space: 'Test Hall - 101', bench: 'A' }, false), [['Specific Location Note', 'Bench A']]); // always as a note
});

test('a Bench-only place and the same name in the note are one place', () => {
  const bench = { space: 'Test Hall - 101', bench: 'Pat Bench', note: '' };
  const noted = { space: 'Test Hall - 101', bench: 'old value', note: 'pat bench' };
  assert.equal(placeKey(bench), placeKey(noted));
});

test('notes the helper writes: a checked date is ignored, "Not found" is no place', () => {
  assert.equal(placeLabel({ note: 'Cabinet B (checked 2026-12-01)' }), 'Cabinet B');
  assert.equal(placeLabel({ note: 'Cabinet B (checked 2026-11-01) (checked 2026-12-01)' }), 'Cabinet B');
  assert.equal(placeLabel({ note: 'Not found 2026-12-01, was Cabinet B', bench: 'A' }), '');
  assert.equal(placeLabel({ note: 'Cabinet (checked monthly)' }), 'Cabinet (checked monthly)'); // only a date counts
});

test('shelf check sorts scans into here, wrong and unknown', () => {
  const i = inv();
  const s = new ShelfCheck(i, at(i, 'Top shelf', 'Room 101'));
  assert.equal(s.label, 'Top shelf');
  assert.equal(s.expected.length, 2);
  assert.equal(s.scan('0000090001').status, 'here');
  assert.equal(s.scan('0000090002').status, 'here'); // "top shelf " in the file is the same place
  const wrong = s.scan('0000090004'); // same note, other room
  assert.equal(wrong.status, 'wrong');
  assert.equal(wrong.home.space, 'Test Hall - 202');
  assert.equal(s.scan('0000099999').status, 'unknown');
  assert.equal(s.scan('ABC-123'), null); // vendor code, not a lab tag
  assert.equal(s.scan('0000090001').repeat, true);
  assert.deepEqual(s.counts(), { here: 2, moved: 0, back: 0, unknown: 1, toGo: 0 });
});

test('decisions and the end summary', () => {
  const i = inv();
  const s = new ShelfCheck(i, at(i, 'Cabinet B', 'Room 101'));
  s.scan('0000090001'); s.decide(s.scan('0000090001').container, 'move');
  s.scan('0000090004'); s.decide(i.lookupBarcode('0000090004')[0], 'back');
  const sum = s.summary();
  assert.deepEqual(sum.moved.map((c) => c.name), ['Toluene']);
  assert.deepEqual(sum.back.map((c) => c.name), ['Anisole']);
  assert.deepEqual(sum.missing.map((c) => c.name), ['Benzyl bromide']); // listed here, never scanned
  assert.equal(s.counts().toGo, 1);
});

test('moves: grouped per place, IDs for Bulk Edit, applied and dropped once the export shows them', () => {
  const i = inv();
  const to = at(i, 'Cabinet B', 'Room 101');
  let moves = addMove([], i.lookupBarcode('0000090001')[0], to, 1);
  moves = addMove(moves, i.lookupBarcode('0000090004')[0], to, 2);
  moves = addMove(moves, i.lookupBarcode('0000090001')[0], to, 3); // same bottle again: still one move
  assert.equal(moves[1].from, 'Test Hall - 101 · Top shelf'); // where it was when the move was made
  const groups = groupMoves(moves);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].label, 'Cabinet B');
  assert.equal(groups[0].needsRoom, true); // Anisole comes from Room 202
  assert.equal(idsText(groups[0]), '0000090004,0000090001');
  // Applying moves the bottles in memory, so a later check of Cabinet B expects them there.
  assert.equal(applyMoves(i, moves).length, 2);
  assert.equal(i.lookupBarcode('0000090004')[0].space, 'Test Hall - 101');
  assert.equal(new ShelfCheck(i, to).expected.length, 3);
  // A fresh export that already has them at Cabinet B drops the moves.
  const fresh = Inventory.fromCsv(CSV.replace(',,,Top shelf,0000090001', ',,,Cabinet B,0000090001').replace('Test Hall - 202,,,Top shelf,0000090004', 'Test Hall - 101,,,Cabinet B,0000090004'));
  assert.equal(applyMoves(fresh, moves).length, 0);
  // So does one where the bottle is gone.
  assert.equal(applyMoves(Inventory.fromCsv('Chemical Name,CAS Number,Container ID\nOther,64-17-5,0000012345\n'), moves).length, 0);
});

test('move keeps the one-line location in step', () => {
  const i = inv();
  i.move('0000090005', { space: 'Test Hall - 202', bench: '', shelf: '', note: 'Freezer 2' });
  assert.equal(i.lookupBarcode('0000090005')[0].where, 'Test Hall - 202 · Freezer 2');
});
