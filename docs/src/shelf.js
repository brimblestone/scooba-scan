// Shelf check: pick one place from the inventory, scan the bottles there, and sort each one into
// "belongs here", "belongs somewhere else" (put it back, or move it here in the inventory) and "not in the inventory".
// Moves are collected for the user to enter in SciShield (ChemTracker > Bulk Edit), grouped by where they go.
import { normTag } from './inventory.js?v=220202612011544';

const norm = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

// Notes the SciShield helper writes: "C7 (checked 2026-12-01)" is still the place C7, and
// "Not found 2026-12-01, was C7" is no place at all.
const CHECKED = /(\s*\(checked \d{4}-\d{2}-\d{2}\))+$/i;
const NOT_FOUND = /^not found \d{4}-\d{2}-\d{2}\b/i;

// The name of the spot in the room: the "Specific Location Note", or the Bench and Shelf when there is no note
// ("A" reads "Bench A"; a value that already says bench is used as it is).
function spotName(c) {
  const note = String(c.note ?? '').trim();
  if (NOT_FOUND.test(note)) return '';
  const plain = note.replace(CHECKED, '').trim();
  if (plain) return plain;
  const named = (value, word, prefix) => {
    const v = String(value ?? '').trim();
    return !v || v.toLowerCase().includes(word) ? v : prefix + v;
  };
  return [named(c.bench, 'bench', 'Bench '), named(c.shelf, 'shelf', 'shelf ')].filter(Boolean).join(', ');
}

/**
 * Where a container lives: { space (the room), note (the spot's name) }. Moves write only "Specific Location Note"
 * (and the room), so a spot recorded under Bench and one written in the note with the same name are one place.
 */
export function placeOf(c) {
  return { space: String(c.space ?? '').trim(), note: spotName(c) };
}
/** Two places are the same when these match (case and extra spaces ignored). */
export function placeKey(p) {
  const q = placeOf(p);
  return [q.space, q.note].map(norm).join('|');
}
const samePlace = (c, key) => placeKey(c) === key;
/** The name of a place. '' when the inventory names no spot in the room. */
export const placeLabel = (p) => placeOf(p).note;
/** "Science Hall - 101" -> "Room 101"; anything else is shown as written. */
export function roomLabel(space) {
  const m = /\s-\s*(\S+)$/.exec(space || '');
  return m ? 'Room ' + m[1] : space || '';
}
/** The SciShield fields to fill in to move containers to this place; the room only when it changes. */
export function placeFields(p, withRoom = true) {
  const q = placeOf(p);
  return [['Location (space)', withRoom ? q.space : ''], ['Specific Location Note', q.note]].filter(([, v]) => v);
}

/** Every named place in the inventory with its container count, most bottles first. */
export function listPlaces(containers) {
  const map = new Map();
  for (const c of containers) {
    const place = placeOf(c), label = placeLabel(place);
    if (!label) continue;
    const key = placeKey(place);
    const p = map.get(key);
    if (p) p.count++;
    else map.set(key, { key, place, label, room: roomLabel(place.space), count: 1 });
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/** Places whose name or room contains the typed text; names that start with it come first. */
export function searchPlaces(places, query, limit = 30) {
  const q = norm(query);
  if (!q) return places.slice(0, limit);
  const hits = [];
  for (const p of places) {
    const name = norm(p.label);
    const rank = name === q ? 0 : name.startsWith(q) ? 1 : name.includes(q) ? 2 : norm(p.room).includes(q) ? 3 : -1;
    if (rank >= 0) hits.push([rank, p]);
  }
  return hits.sort((a, b) => a[0] - b[0]).map(([, p]) => p).slice(0, limit);
}

// A barcode that looks like a lab tag (as opposed to a vendor catalog code), worth reporting when it is not in the file.
const TAG_LIKE = /^[0-9]{5,11}$/;

export class ShelfCheck {
  /** inventory: an Inventory; place: { space, note } */
  constructor(inventory, place) {
    this.inventory = inventory;
    this.place = placeOf(place);
    this.key = placeKey(this.place);
    this.label = placeLabel(this.place);
    this.room = roomLabel(this.place.space);
    this.expected = inventory.all.filter((c) => samePlace(c, this.key)); // what the inventory says is here
    this.seen = new Map(); // normTag(scanned code) -> result
  }

  /**
   * Sort a scanned barcode. Returns null for a code that is not a lab tag, else a result:
   *   { status: 'here', container }            on this shelf in the inventory
   *   { status: 'wrong', container, home }     in the inventory, but somewhere else (home = its place)
   *   { status: 'unknown', code }              looks like a lab tag but is not in the inventory
   * A code scanned before returns its earlier result with `repeat: true`.
   */
  scan(code) {
    const text = String(code ?? '').trim();
    const tag = normTag(text);
    const before = this.seen.get(tag);
    if (before) return { ...before, repeat: true };
    const rows = this.inventory.lookupBarcode(text);
    let r;
    if (!rows.length) {
      if (!TAG_LIKE.test(text)) return null;
      r = { status: 'unknown', code: text };
    } else {
      const here = rows.find((c) => samePlace(c, this.key));
      r = here ? { status: 'here', container: here } : { status: 'wrong', container: rows[0], home: placeOf(rows[0]) };
    }
    this.seen.set(tag, r);
    return r;
  }

  /** The user's answer for a bottle on the wrong shelf: 'back' (put it back) or 'move' (it lives here now). */
  decide(container, choice) {
    for (const r of this.seen.values()) if (r.container === container && r.status === 'wrong') r.status = choice === 'move' ? 'moved' : 'back';
  }

  /** Counts for the live readout. */
  counts() {
    const n = { here: 0, moved: 0, back: 0, unknown: 0 };
    for (const r of this.seen.values()) if (r.status in n) n[r.status]++;
    return { ...n, toGo: this.missing().length };
  }

  /** Containers the inventory places here that have not been scanned. */
  missing() {
    const scanned = new Set([...this.seen.values()].map((r) => r.container).filter(Boolean));
    return this.expected.filter((c) => !scanned.has(c));
  }

  summary() {
    const of = (s) => [...this.seen.values()].filter((r) => r.status === s);
    return {
      here: of('here').map((r) => r.container), moved: of('moved').map((r) => r.container), back: of('back').map((r) => r.container),
      unknown: of('unknown').map((r) => r.code), missing: this.missing(),
    };
  }
}

// ---- moves waiting to be entered in SciShield ------------------------------------------------------------------
// A move: { id, name, to: { space, note }, from: 'where it was', fromSpace, fromPlace, at: timestamp }
// "from" stays what SciShield still has, however often the bottle is moved before the move is entered there.
// Moves saved by 2.1.0 have no fromSpace or fromPlace.

/** Add a move (replacing an earlier one for the same container). Returns a new list. */
export function addMove(moves, container, to, at = Date.now()) {
  const earlier = moves.find((m) => m.id === container.id);
  const was = earlier
    ? { from: earlier.from, fromSpace: earlier.fromSpace, fromPlace: earlier.fromPlace }
    : { from: container.where, fromSpace: container.space ?? '', fromPlace: placeLabel(container) };
  return [...moves.filter((m) => m !== earlier), { id: container.id, name: container.name || container.cas || container.id, to: placeOf(to), ...was, at }];
}

/** Moves grouped by where they go, as SciShield needs one Bulk Edit per place. needsRoom: some come from another room. */
export function groupMoves(moves) {
  const map = new Map();
  for (const m of moves) {
    const key = placeKey(m.to);
    const g = map.get(key) || map.set(key, { key, place: placeOf(m.to), label: placeLabel(m.to), room: roomLabel(m.to.space), needsRoom: false, moves: [] }).get(key);
    g.needsRoom ||= m.fromSpace === undefined || norm(m.fromSpace) !== norm(g.place.space);
    g.moves.push(m);
  }
  return [...map.values()];
}

/** The Container IDs of a group, as Bulk Edit's "Container IDs" box takes them: comma-separated. */
export const idsText = (group) => group.moves.map((m) => m.id).join(',');

/**
 * Keep only moves the inventory does not show yet, and apply those to it (in memory). A fresh export that already
 * has a bottle at its new place drops that move; so does one that no longer has the bottle.
 */
export function applyMoves(inventory, moves) {
  const left = moves.filter((m) => {
    const rows = inventory.byId.get(String(m.id).toUpperCase()) || [];
    return rows.length && !rows.every((c) => samePlace(c, placeKey(m.to)));
  });
  for (const m of left) inventory.move(m.id, placeOf(m.to));
  return left;
}
