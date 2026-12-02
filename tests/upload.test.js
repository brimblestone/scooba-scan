import test from 'node:test';
import assert from 'node:assert/strict';
import { Inventory } from '../src/inventory.js';
import { parseCsv } from '../src/csv.js';
import { ShelfCheck, listPlaces, addMove } from '../src/shelf.js';
import { emptyBatch, checkRecord, addCheck, batchRows } from '../src/batch.js';
import { defaultChoices, noteFor, roomCells, uploadRows, toUploadCsv, uploadName, UPLOAD_HEADER } from '../src/upload.js';

// Made-up containers: two rooms, one bottle without a name or CAS.
const CSV = 'Chemical Name,CAS Number,Location (space),Specific Location Note,Container ID\n' +
  'Toluene,108-88-3,Test Hall - 101,Shelf A,0000090001\n' +
  'Xylene,1330-20-7,Test Hall - 101,Shelf A,0000090002\n' +
  '"Benzyl bromide, 98%",100-39-0,Test Hall - 101,Shelf B,0000090003\n' +
  'Anisole,100-66-3,Test Hall - 202,Shelf C,0000090004\n' +
  ',,Test Hall - 101,Shelf A,0000090005\n' +
  'Hexane,110-54-3,Annex,Shelf E,0000090006\n';

// Check places with the same stand-in as batch.test.js, then take the batch's rows.
function session() {
  const inv = Inventory.fromCsv(CSV);
  const places = Object.fromEntries(listPlaces(inv.all).map((p) => [p.label + '|' + p.room, p.place]));
  const s = { batch: emptyBatch(), moves: [], clock: 0 };
  s.check = (label, scans) => {
    const shelf = new ShelfCheck(inv, places[label]);
    for (const [tag, answer] of scans) {
      const r = shelf.scan(tag);
      if (!answer) continue;
      shelf.decide(r.container, answer);
      if (answer === 'move') { s.moves = addMove(s.moves, r.container, shelf.place, ++s.clock); inv.move(r.container.id, shelf.place); }
    }
    s.batch = addCheck(s.batch, checkRecord(shelf, s.moves, new Date(2026, 11, 1, 12).getTime() + ++s.clock));
  };
  s.rows = () => batchRows(s.batch, s.moves);
  return s;
}
const brief = (out) => out.rows.map((r) => [r.id.slice(-1), r.note, r.building, r.number].join('|'));

test('by default only accepted moves are written, and the room only when it changes', () => {
  const s = session();
  // Shelf A: Toluene correct, Benzyl bromide moved here (same room), Anisole moved here (other room), Anisole... put back
  s.check('Shelf A|Room 101', [['0000090001'], ['0000090003', 'move'], ['0000090004', 'move'], ['0000090006', 'back']]);
  const rows = s.rows();
  assert.deepEqual(brief(uploadRows(rows, defaultChoices(rows))), ['3|Shelf A||', '4|Shelf A|Test Hall|101']);
});

test('not found and checked-date notes are per row, and a typed note goes on every ticked row', () => {
  const s = session();
  s.check('Shelf A|Room 101', [['0000090001']]); // Xylene and the unnamed bottle are not found
  const rows = s.rows(), c = defaultChoices(rows);
  c.missing = 'note'; c.correct = 'date';
  assert.deepEqual(brief(uploadRows(rows, c)), ['2|Not found 2026-12-01, was Shelf A||', '1|Shelf A (checked 2026-12-01)||']); // not found, then correct
  c.missing = 'custom'; c.custom = ' Borrowed ';
  assert.equal(uploadRows(rows, c).rows.find((r) => r.id.endsWith('2')).note, 'Borrowed');
  c.custom = '';
  assert.equal(uploadRows(rows, c).rows.some((r) => r.id.endsWith('2')), false); // nothing typed: nothing written
});

test('a put-back bottle can be ticked, an accepted move unticked, and unknown tags are never written', () => {
  const s = session();
  s.check('Shelf A|Room 101', [['0000090003', 'move'], ['0000090006', 'back'], ['0000099999']]);
  const rows = s.rows(), c = defaultChoices(rows);
  c.missing = c.correct = 'note';
  rows.filter((r) => r.result === 'unknown').forEach((r) => c.ticked.add(r));
  const put = rows.find((r) => r.answer === 'back'), move = rows.find((r) => r.answer === 'move');
  c.ticked.add(put); c.ticked.delete(move);
  const out = uploadRows(rows, c);
  assert.ok(out.rows.some((r) => r.id === put.id) && !out.rows.some((r) => r.id === move.id));
  assert.ok(!out.rows.some((r) => r.id === '0000099999'));
});

test('a bottle with no name or CAS is left out and counted', () => {
  const s = session();
  s.check('Shelf A|Room 101', [['0000090001']]);
  const rows = s.rows(), c = defaultChoices(rows);
  c.missing = 'note';
  const out = uploadRows(rows, c);
  assert.equal(out.noName, 1);
  assert.ok(!out.rows.some((r) => r.id.endsWith('5')));
});

test('a move into a room that cannot be split is left out whole, and counted', () => {
  const s = session();
  s.check('Shelf E|Annex', [['0000090001', 'move']]); // "Annex" has no " - " between building and room
  const rows = s.rows(), out = uploadRows(rows, defaultChoices(rows));
  assert.deepEqual([out.rows.length, out.noRoom], [0, ['Toluene']]);
  assert.deepEqual([roomCells('Dell Hall - 300'), roomCells('A - B Hall - 12a'), roomCells('Annex'), roomCells('X - ')],
    [{ building: 'Dell Hall', number: '300' }, { building: 'A - B Hall', number: '12a' }, null, null]);
});

test('the file: header, quoting, the exact IDs, and it cannot be loaded as the inventory', () => {
  const s = session();
  s.check('Shelf A|Room 101', [['0000090003', 'move'], ['0000090004', 'move']]);
  const rows = s.rows(), text = toUploadCsv(uploadRows(rows, defaultChoices(rows)).rows);
  assert.equal(text.charCodeAt(0), 0xfeff);
  const parsed = parseCsv(text);
  assert.deepEqual(Object.keys(parsed[0]), UPLOAD_HEADER);
  assert.deepEqual(parsed.map((r) => r['Container ID']), ['0000090003', '0000090004']); // zeros kept
  assert.equal(parsed[0]['Chemical Name'], 'Benzyl bromide, 98%');
  assert.deepEqual([parsed[1]['Building Name'], parsed[1]['Room Number']], ['Test Hall', '101']);
  assert.equal(parseCsv(toUploadCsv([{ id: 'X1', name: '=1+1', cas: '', building: '', number: '', note: 'N' }]))[0]['Chemical Name'], "'=1+1");
  assert.throws(() => Inventory.fromCsv(text), /uploading to SciShield/);
  assert.match(uploadName(Date.now()), /^scooba-upload-\d{4}-\d{2}-\d{2}\.csv$/);
});

test('notes read the check date, not today', () => {
  const row = { result: 'correct', checkedPlace: 'Shelf A', at: new Date(2026, 0, 5, 12).getTime() };
  assert.equal(noteFor(row, { ...defaultChoices([row]), correct: 'date' }), 'Shelf A (checked 2026-01-05)');
});
