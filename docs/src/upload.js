// The file for SciShield's "Import & Edit Chemicals by Spreadsheet": one row for each bottle to change, matched there by
// Container ID. A blank cell keeps SciShield's current value, so a row carries only the Container ID, the chemical (SciShield
// needs a name or CAS on every row), and what changes. Built from the batch's rows (see batchRows in batch.js).
import { csvText, dateText } from './batch.js?v=231202612031647';

// SciShield's column names. Check them against the template that its Import window offers; this is the one place to change.
export const UPLOAD_HEADER = ['Container ID', 'Chemical Name', 'CAS Number', 'Building Name', 'Room Number', 'Specific Location Note'];

export const uploadName = (t) => `scooba-upload-${dateText(t)}.csv`;

/**
 * The choices the screen starts with: accepted moves ticked, everything else unchanged.
 * missing: 'leave' | 'note' | 'custom'; correct: 'leave' | 'date'; ticked: rows that count once their group has an action.
 */
export function defaultChoices(rows) {
  return {
    missing: 'leave', correct: 'leave', custom: '',
    ticked: new Set(rows.filter((r) => r.result === 'missing' || r.result === 'correct' || (r.result === 'wrong' && r.answer === 'move'))),
  };
}

/** The note a row would get with these choices, or '' when it stays unchanged. */
export function noteFor(row, choices) {
  if (row.result === 'wrong') return row.checkedPlace;
  if (row.result === 'missing') {
    if (choices.missing === 'note') return `Not found ${dateText(row.at)}, was ${row.checkedPlace}`;
    return choices.missing === 'custom' ? choices.custom.trim() : '';
  }
  if (row.result === 'correct' && choices.correct === 'date') return row.checkedPlace ? `${row.checkedPlace} (checked ${dateText(row.at)})` : '';
  return '';
}

const same = (a, b) => String(a ?? '').trim().replace(/\s+/g, ' ').toLowerCase() === String(b ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/** "Science Hall - 101" -> { building: 'Science Hall', number: '101' }; null when there is no " - " to split on. */
export function roomCells(room) {
  const s = String(room ?? '');
  const i = s.lastIndexOf(' - ');
  return i > 0 && i + 3 < s.length ? { building: s.slice(0, i).trim(), number: s.slice(i + 3).trim() } : null;
}

/**
 * The rows to write, with what was left out:
 * { rows: [{ id, name, cas, building, number, note, kind: 'move' | 'note' }], noName (rows with no name or CAS),
 *   noRoom (names of moves into a room that could not be split into building and room number) }.
 * Tags that are not in the inventory are never written. A move writes the room only when it changes.
 */
export function uploadRows(rows, choices) {
  const out = { rows: [], noName: 0, noRoom: [] };
  for (const row of rows) {
    if (row.result === 'unknown' || !choices.ticked.has(row) || !row.id) continue;
    const note = noteFor(row, choices);
    if (!note) continue;
    if (!row.name && !row.cas) { out.noName++; continue; }
    let rooms = { building: '', number: '' };
    if (row.result === 'wrong' && row.checkedRoom && !same(row.checkedRoom, row.room)) {
      const cells = roomCells(row.checkedRoom);
      if (!cells) { out.noRoom.push(row.name || row.id); continue; } // half a move would leave the wrong room
      rooms = cells;
    }
    out.rows.push({ id: row.id, name: row.name, cas: row.cas, building: rooms.building, number: rooms.number, note, kind: row.result === 'wrong' ? 'move' : 'note' });
  }
  return out;
}

/** The file's text. */
export const toUploadCsv = (rows) => csvText(UPLOAD_HEADER, rows.map((r) => [r.id, r.name, r.cas, r.building, r.number, r.note]));
