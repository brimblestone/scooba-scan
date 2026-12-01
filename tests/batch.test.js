import test from 'node:test';
import assert from 'node:assert/strict';
import { Inventory } from '../src/inventory.js';
import { parseCsv } from '../src/csv.js';
import { ShelfCheck, listPlaces, addMove, groupMoves } from '../src/shelf.js';
import { emptyBatch, checkRecord, addCheck, checkCounts, batchRows, toCsv, fileName, HEADER } from '../src/batch.js';

// Made-up containers on three shelves.
const CSV = 'Chemical Name,CAS Number,Location (space),Bench,Shelf,Specific Location Note,Amount,Units,Container ID\n' +
  'Toluene,108-88-3,Test Hall - 101,,,Shelf A,1,L,0000090001\n' +
  'Xylene,1330-20-7,Test Hall - 101,,,Shelf A,1,L,0000090002\n' +
  '"Benzyl bromide, 98%",100-39-0,Test Hall - 101,,,Shelf B,5,g,0000090003\n' +
  'Anisole,100-66-3,Test Hall - 202,,,Shelf C,1,L,0000090004\n';

// A tiny stand-in for the app: scan tags at a place, answer wrong bottles, finish.
function session() {
  const inv = Inventory.fromCsv(CSV);
  const places = Object.fromEntries(listPlaces(inv.all).map((p) => [p.label, p.place]));
  const state = { inv, batch: emptyBatch(), moves: [], clock: 0 };
  state.check = (label, scans, finish = true) => {
    const shelf = new ShelfCheck(inv, places[label]);
    for (const [tag, answer] of scans) {
      const r = shelf.scan(tag);
      if (!answer) continue;
      shelf.decide(r.container, answer);
      if (answer === 'move') {
        state.moves = addMove(state.moves, r.container, shelf.place, ++state.clock);
        inv.move(r.container.id, shelf.place);
      }
    }
    if (finish) state.batch = addCheck(state.batch, checkRecord(shelf, state.moves, ++state.clock));
    return shelf;
  };
  state.rows = () => batchRows(state.batch, state.moves);
  state.brief = () => state.rows().map((r) => [r.id.slice(-1), r.result, r.answer, r.checkedPlace, r.place].join(' | '));
  state.briefOf = (n) => state.brief().filter((r) => r.startsWith(n));
  return state;
}

test('one check: correct, moved here, put back, not found, unknown', () => {
  const s = session();
  s.check('Shelf A', [['0000090001'], ['0000090003', 'move'], ['0000090004', 'back'], ['0000099999']]);
  assert.deepEqual(checkCounts(s.batch.checks[0]), { correct: 1, wrong: 2, move: 1, back: 1, missing: 1, unknown: 1 });
  assert.deepEqual(s.brief(), [
    '3 | wrong | move | Shelf A | Shelf B',
    '4 | wrong | back | Shelf A | Shelf C',
    '2 | missing |  | Shelf A | Shelf A',
    '1 | correct |  | Shelf A | Shelf A',
    '9 | unknown |  | Shelf A | ',
  ]);
});

test('checking a place again keeps a move that SciShield does not have yet', () => {
  const s = session();
  s.check('Shelf A', [['0000090003', 'move']]);
  s.check('Shelf A', [['0000090001'], ['0000090002'], ['0000090003']]); // the moved bottle now ticks as "here"
  assert.equal(s.batch.checks.length, 1);
  assert.deepEqual(s.briefOf('3'), ['3 | wrong | move | Shelf A | Shelf B']);
  // Also after starting a new batch, because the move is still waiting.
  s.batch = emptyBatch();
  s.check('Shelf A', [['0000090003']]);
  assert.deepEqual(s.briefOf('3'), ['3 | wrong | move | Shelf A | Shelf B']);
  // Once entered in SciShield and cleared, it is simply correct.
  s.moves = [];
  s.check('Shelf A', [['0000090003']]);
  assert.deepEqual(s.briefOf('3'), ['3 | correct |  | Shelf A | Shelf A']);
});

test('found in one place, not listed as not found in another, whichever is checked first', () => {
  for (const order of [['Shelf B', 'Shelf A'], ['Shelf A', 'Shelf B']]) {
    const s = session();
    for (const p of order) s.check(p, p === 'Shelf A' ? [['0000090003', 'move']] : []);
    assert.deepEqual(s.briefOf('3'), ['3 | wrong | move | Shelf A | Shelf B'], order.join(' then '));
  }
  const s = session(); // put back counts as found too
  s.check('Shelf B', []);
  s.check('Shelf A', [['0000090003', 'back']]);
  assert.deepEqual(s.briefOf('3'), ['3 | wrong | back | Shelf A | Shelf B']);
});

test('moved twice: one row, from what SciShield has to where it ended up', () => {
  const s = session();
  s.check('Shelf A', [['0000090004', 'move']]);
  s.check('Shelf B', [['0000090004', 'move']]);
  const [row, ...more] = s.rows().filter((r) => r.id === '0000090004');
  assert.equal(more.length, 0);
  assert.deepEqual([row.checkedRoom, row.checkedPlace, row.room, row.place], ['Test Hall - 101', 'Shelf B', 'Test Hall - 202', 'Shelf C']);
  assert.equal(groupMoves(s.moves)[0].needsRoom, true); // the room still differs from SciShield's
});

test('moved, then found elsewhere and put back: the move is still written', () => {
  const s = session();
  s.check('Shelf A', [['0000090003', 'move']]);
  s.check('Shelf C', [['0000090003', 'back']]);
  assert.deepEqual(s.briefOf('3'), ['3 | wrong | move | Shelf A | Shelf B']);
});

test('moved, but a later check of the new place does not find it: not found', () => {
  const s = session();
  s.check('Shelf A', [['0000090003', 'move']]);
  s.check('Shelf A', [['0000090001']]);
  assert.deepEqual(s.briefOf('3'), ['3 | missing |  | Shelf A | Shelf A']);
});

test('a move from an unfinished check is written when its place is in the batch', () => {
  const s = session();
  s.check('Shelf A', []);
  s.check('Shelf A', [['0000090003', 'move']], false);
  assert.deepEqual(s.briefOf('3'), ['3 | wrong | move | Shelf A | Shelf B']);
  s.batch = emptyBatch();
  s.check('Shelf C', []);
  assert.deepEqual(s.briefOf('3'), []); // nothing in this batch concerns it
});

test('the file: columns, quoting, formulas, and it cannot be loaded as the inventory', () => {
  const s = session();
  s.check('Shelf B', [['0000090003']]);
  const text = toCsv(s.rows());
  assert.equal(text.charCodeAt(0), 0xfeff);
  const [row] = parseCsv(text);
  assert.deepEqual(Object.keys(row), HEADER);
  assert.equal(row.Result, 'Correct');
  assert.equal(row['Container ID'], '0000090003');
  assert.equal(row['Chemical Name'], 'Benzyl bromide, 98%');
  assert.equal(row.Amount, '5 g');
  assert.match(row['Checked On'], /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(parseCsv(toCsv([{ ...s.rows()[0], name: '=1+1' }]))[0]['Chemical Name'], "'=1+1");
  assert.throws(() => Inventory.fromCsv(text), /Shelf check file/);
  assert.match(fileName(Date.now()), /^scooba-check-\d{4}-\d{2}-\d{2}\.csv$/);
});
