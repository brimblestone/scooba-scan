// The batch: every shelf check finished since the user last started a new one, and the file made from it. The file is
// the user's record of what was checked, and what the SciShield helper reads.
import { placeKey, placeLabel } from './shelf.js?v=230202612022347';

/** The words in the file's "Result" and "Answer" columns. The SciShield helper matches on them. */
export const RESULTS = { wrong: 'Wrong place', missing: 'Not found', correct: 'Correct', unknown: 'Not in inventory' };
export const ANSWERS = { move: 'Move here', back: 'Put back' };
export const HEADER = ['Result', 'Container ID', 'Chemical Name', 'CAS Number', 'Amount', 'Checked Room', 'Checked Place',
  'Recorded Room', 'Recorded Place', 'Answer', 'Checked On'];

export const emptyBatch = () => ({ checks: [], exportedAt: null });
const idKey = (id) => String(id).toUpperCase();
// Where SciShield still has a bottle whose move is waiting. Moves saved by 2.1.0 only know it as one line of text.
const wasAt = (m) => (m.fromPlace === undefined ? { space: '', note: m.from } : { space: m.fromSpace, note: m.fromPlace });

/**
 * What a finished ShelfCheck saves: { key, place, label, room, at, bottles }. A bottle is
 * { result, id, name, cas, amount, room, place (where SciShield has it), answer }.
 * A bottle found here whose move here is still waiting counts as a wrong place answered "move", because SciShield
 * does not know about the move yet.
 */
export function checkRecord(shelf, moves, at = Date.now()) {
  const waiting = new Map(moves.filter((m) => placeKey(m.to) === shelf.key).map((m) => [idKey(m.id), m]));
  const bottles = [];
  const add = (result, c, home, answer = '') => bottles.push({
    result, id: c.id, name: c.name, cas: c.cas, amount: c.amount, room: home.space, place: home.note, answer,
  });
  const noted = (p) => ({ space: p.space, note: placeLabel(p) });
  for (const r of shelf.seen.values()) {
    if (r.status === 'unknown') { add('unknown', { id: r.code, name: '', cas: '', amount: '' }, { space: '', note: '' }); continue; }
    const c = r.container, move = waiting.get(idKey(c.id));
    if (r.status === 'moved') add('wrong', c, move ? wasAt(move) : noted(r.home), 'move');
    else if (r.status !== 'here') add('wrong', c, noted(r.home), r.status === 'back' ? 'back' : '');
    else if (move) add('wrong', c, wasAt(move), 'move');
    else add('correct', c, shelf.place);
  }
  for (const c of shelf.missing()) add('missing', c, shelf.place);
  return { key: shelf.key, place: shelf.place, label: shelf.label, room: shelf.room, at, bottles };
}

/** Add a finished check; checking a place again replaces its earlier results. Returns a new batch. */
export function addCheck(batch, record) {
  return { checks: [...batch.checks.filter((c) => c.key !== record.key), record], exportedAt: null };
}

export function checkCounts(record) {
  const n = { correct: 0, wrong: 0, move: 0, back: 0, missing: 0, unknown: 0 };
  for (const b of record.bottles) { n[b.result]++; if (b.answer) n[b.answer]++; }
  return n;
}

/**
 * The file's rows: one per bottle across the whole batch.
 * - A bottle scanned in several places keeps its latest scan.
 * - A bottle scanned anywhere in the batch is not "not found" somewhere else.
 * - A move still waiting for SciShield wins over a later "put back", so it is not lost. The exception is a later check
 *   of its new place that did not find the bottle there.
 */
export function batchRows(batch, moves) {
  const checks = [...batch.checks].sort((a, b) => a.at - b.at);
  const scanned = new Map(), missing = new Map(), unknown = new Map();
  for (const c of checks) {
    for (const b of c.bottles) {
      const row = { ...b, checkedRoom: c.place.space, checkedPlace: c.label, at: c.at };
      const into = b.result === 'unknown' ? unknown : b.result === 'missing' ? missing : scanned;
      into.set(idKey(b.id), row);
    }
  }
  for (const m of moves) {
    const k = idKey(m.id), key = placeKey(m.to);
    const there = checks.find((c) => c.key === key);
    const seen = scanned.get(k), gone = missing.get(k);
    if (!seen && !gone && !there) continue; // nothing in this batch concerns it
    const lost = there && there.at > m.at && there.bottles.some((b) => b.result === 'missing' && idKey(b.id) === k);
    if (lost && !(seen && seen.at > there.at)) continue;
    const known = seen || gone || { id: m.id, name: m.name, cas: '', amount: '' };
    const home = wasAt(m);
    scanned.set(k, {
      result: 'wrong', id: known.id, name: known.name, cas: known.cas, amount: known.amount, room: home.space, place: home.note,
      answer: 'move', checkedRoom: m.to.space, checkedPlace: placeLabel(m.to), at: m.at,
    });
  }
  const order = Object.keys(RESULTS);
  return [...scanned.values(), ...[...missing].filter(([k]) => !scanned.has(k)).map(([, row]) => row), ...unknown.values()]
    .sort((a, b) => order.indexOf(a.result) - order.indexOf(b.result) || a.checkedPlace.localeCompare(b.checkedPlace));
}

const two = (n) => String(n).padStart(2, '0');
/** The local date of a timestamp, as 2026-12-01. */
export function dateText(t) {
  const d = new Date(t);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}
export const fileName = (t) => `scooba-check-${dateText(t)}.csv`;

// A spreadsheet runs a cell starting with = or @ as a formula, so those are marked as text.
function cell(value) {
  let s = String(value ?? '');
  if (/^[=@]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
/** CSV text for a header and lines of values. It starts with a byte-order mark so Excel reads accents and Greek letters. */
export const csvText = (header, lines) => '﻿' + [header, ...lines].map((line) => line.map(cell).join(',') + '\r\n').join('');
/** The check file's text. */
export function toCsv(rows) {
  return csvText(HEADER, rows.map((r) => [RESULTS[r.result], r.id, r.name, r.cas, r.amount, r.checkedRoom, r.checkedPlace, r.room, r.place,
    ANSWERS[r.answer] || '', dateText(r.at)]));
}
