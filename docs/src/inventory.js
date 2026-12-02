// Lab inventory lookup: maps a scanned tag (barcode text) or CAS number to container records.
// The inventory CSV is loaded on the device; nothing here talks to a network.
import { parseCsv } from './csv.js?v=230202612022347';
import { findAbbreviation } from './abbrev.js?v=230202612022347';

// Column names of the lab's chemical-container export. Matching is case-insensitive.
const COLS = {
  id: 'Container ID', cas: 'CAS Number', name: 'Chemical Name', space: 'Location (space)', bench: 'Bench',
  shelf: 'Shelf', note: 'Specific Location Note', amount: 'Amount', units: 'Units',
};
// The only details kept for a container (in memory and on the phone). Every other column of the file is dropped.
// space/bench/shelf/note are the parts of `where`, kept apart for Shelf check.
const KEPT = ['id', 'cas', 'name', 'amount', 'where', 'space', 'bench', 'shelf', 'note'];

// Columns a file must have to be accepted as the inventory.
const REQUIRED = ['id', 'cas', 'name'];

// A printed institution tag: zero-padded to 9-11 digits.
const PADDED_TAG = /^000[0-9]{6,8}$/;

/** Days after which a loaded inventory is flagged as possibly out of date. */
export const STALE_DAYS = 30;

/** Whole calendar days between two timestamps (local time): 0 = same day. */
export function ageInDays(savedAt, now = Date.now()) {
  const day = (t) => { const d = new Date(t); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
  return Math.max(0, Math.round((day(now) - day(savedAt)) / 86400000));
}

/**
 * Normalise a tag so "0000090001", "90001" and "00000090001" all match.
 * All-digit ids drop leading zeros; anything else (e.g. "C-90000001") is just trimmed and upper-cased.
 */
export function normTag(raw) {
  const s = String(raw ?? '').trim();
  if (/^\d+$/.test(s)) return s.replace(/^0+(?=\d)/, '');
  return s.toUpperCase();
}

function pick(row, key) {
  const want = COLS[key].toLowerCase();
  for (const k of Object.keys(row)) if (k.toLowerCase() === want) return row[k];
  return '';
}

/** Turn a raw CSV row into a compact container record. */
export function toContainer(row) {
  // Trim trailing zeros only after a decimal point ("2.50000000" -> "2.5"). A file re-saved by a spreadsheet can hold
  // plain "500", which must not turn into "5".
  const raw = pick(row, 'amount');
  const amount = raw.includes('.') ? raw.replace(/\.?0+$/, '') || raw : raw;
  const place = { space: pick(row, 'space').trim(), bench: pick(row, 'bench').trim(), shelf: pick(row, 'shelf').trim(), note: pick(row, 'note').trim() };
  return {
    id: pick(row, 'id'), cas: pick(row, 'cas'), name: pick(row, 'name'),
    amount: [amount, pick(row, 'units')].filter(Boolean).join(' '), where: whereText(place), ...place,
  };
}

/** A location as one line: "Room 1 · bench B2 · shelf S3 · freezer". */
export function whereText(p) {
  return [p.space, p.bench && `bench ${p.bench}`, p.shelf && `shelf ${p.shelf}`, p.note].filter(Boolean).join(' · ');
}

export class Inventory {
  constructor(containers = []) {
    this.byTag = new Map();
    this.byCas = new Map();
    this.byId = new Map(); // Container ID exactly as written (upper-cased), for barcodes that are not zero-padded tags
    for (const c of containers) {
      if (c.id) { const k = c.id.toUpperCase(); (this.byId.get(k) || this.byId.set(k, []).get(k)).push(c); }
      if (c.id) { const k = normTag(c.id); (this.byTag.get(k) || this.byTag.set(k, []).get(k)).push(c); }
      if (c.cas) (this.byCas.get(c.cas) || this.byCas.set(c.cas, []).get(c.cas)).push(c);
    }
    this.size = containers.length;
    this.all = containers;
  }

  /**
   * Search by name words, abbreviation, CAS (full or prefix) or tag number, for Find mode.
   * Returns at most `limit` groups, one per chemical (grouped by CAS, or by name when there is no CAS):
   *   { kind: 'chemical'|'tag', label, cas, tag?, abbr?, containers, score }  (lower score = better match)
   */
  search(query, limit = 8) {
    // iOS can turn "-" into a typographic dash, so normalise those first.
    const q = String(query ?? '').trim().toLowerCase().replace(/[‐-―−]/g, '-');
    if (q.length < 2) return [];
    const out = [];

    // Only digits (with optional hyphens, spaces, dots): a CAS typed with or without hyphens, or a tag number.
    // The iPhone number pad has no hyphen key, so "67641" must find 67-64-1.
    const digits = /^[\d\s.-]+$/.test(q) ? q.replace(/\D/g, '') : '';

    // A tag number: exact match on one container. An ID with letters ("C-90000001") must be typed in full.
    const tagged = digits ? (digits.length >= 3 && digits.length <= 11 ? this.lookupTag(digits) : []) : this.byId.get(q.toUpperCase()) || [];
    for (const c of tagged) out.push({ kind: 'tag', label: c.name || c.cas || c.id, cas: c.cas, tag: c.id, containers: [c], score: -1 });

    // CAS prefix on the digits alone (hyphens ignored). Two digits are enough if the user typed a hyphen.
    const casDigits = digits.length >= 3 || (digits.length >= 2 && q.includes('-')) ? digits : '';
    const tokens = q.split(/\s+/).filter(Boolean);
    const groups = new Map();
    for (const c of this.all) {
      let score = null;
      if (casDigits) {
        const cd = c.cas.replace(/\D/g, '');
        if (c.cas && cd.startsWith(casDigits)) score = cd === casDigits ? 0 : 1;
      } else {
        const name = c.name.toLowerCase();
        if (tokens.every((t) => name.includes(t))) {
          score = name.startsWith(q) ? 0 : tokens.every((t) => name.startsWith(t) || name.includes(' ' + t) || name.includes('-' + t) || name.includes('(' + t)) ? 1 : 2;
        }
      }
      if (score === null) continue;
      const key = c.cas || 'name:' + c.name.toLowerCase();
      const g = groups.get(key);
      if (g) { g.containers.push(c); g.score = Math.min(g.score, score); }
      else groups.set(key, { kind: 'chemical', label: c.name, cas: c.cas, containers: [c], score });
    }
    // A known abbreviation ("DBU") finds its chemical by CAS number, whatever the file calls it. These come first.
    const known = new Map();
    for (const m of findAbbreviation(query)) {
      for (const cas of m.cas) {
        const containers = this.lookupCas(cas);
        if (containers.length) known.set(cas, { kind: 'chemical', label: containers[0].name || m.name, cas, abbr: m.abbr, containers, score: -0.5 });
      }
    }
    const chem = [...groups.values()].filter((g) => !known.has(g.cas))
      .sort((a, b) => a.score - b.score || b.containers.length - a.containers.length || a.label.length - b.label.length);
    return [...out, ...known.values(), ...chem].slice(0, limit);
  }

  /** Parse the lab's export. Throws a readable error for anything else, so a wrong file never replaces a good inventory. */
  static fromCsv(text) {
    const rows = parseCsv(text);
    if (!rows.length) throw new Error('That file has no rows.');
    const have = new Set(Object.keys(rows[0]).map((k) => k.toLowerCase()));
    // The app's own check file has the required columns too, and must never replace the inventory.
    if (have.has('result') && have.has('checked place')) throw new Error('That is a Shelf check file, not the chemical container export.');
    if (have.has('building name') && have.has('room number') && !have.has('location (space)')) throw new Error('That is a file for uploading to SciShield, not the chemical container export.');
    const missing = REQUIRED.map((k) => COLS[k]).filter((name) => !have.has(name.toLowerCase()));
    if (missing.length) throw new Error('Not the chemical container export (.csv). Missing column' + (missing.length > 1 ? 's' : '') + ': ' + missing.join(', ') + '.');
    const inv = new Inventory(rows.map(toContainer));
    if (!inv.byTag.size) throw new Error('No row in that file has a Container ID.');
    return inv;
  }

  /** What to save on the phone: only the kept details of each container, never the file itself. */
  toSaved() { return this.all.map((c) => Object.fromEntries(KEPT.map((k) => [k, c[k]]))); }

  /** Rebuild from saved details. Throws if there is nothing usable. */
  static fromSaved(list) {
    if (!Array.isArray(list) || !list.length) throw new Error('The saved list is empty.');
    const inv = new Inventory(list.map((c) => Object.fromEntries(KEPT.map((k) => [k, String(c?.[k] ?? '')]))));
    if (!inv.byTag.size) throw new Error('The saved list has no Container IDs.');
    // Saved by a version before Shelf check: locations are only known as one line of text.
    inv.noPlaces = !list.some((c) => c && typeof c === 'object' && 'space' in c);
    return inv;
  }

  /** Give every container with this exact Container ID a new place (in memory only). */
  move(id, place) {
    for (const c of this.byId.get(String(id).toUpperCase()) || []) {
      Object.assign(c, { space: place.space, bench: place.bench || '', shelf: place.shelf || '', note: place.note });
      c.where = whereText(c);
    }
  }

  /** Containers whose tag number matches, ignoring leading zeros (usually 0 or 1). For typed searches. */
  lookupTag(text) { return this.byTag.get(normTag(text)) || []; }

  /**
   * Containers that a SCANNED barcode identifies. Stricter than lookupTag, because vendors print short catalog and lot
   * numbers that equal a lab tag once zeros are ignored. A scan counts only if it is a zero-padded lab tag, or is
   * exactly a Container ID of six or more characters.
   */
  lookupBarcode(text) {
    const s = String(text ?? '').trim().toUpperCase();
    if (PADDED_TAG.test(s)) return this.lookupTag(s);
    return s.length >= 6 ? this.byId.get(s) || [] : [];
  }

  /** All containers holding a given CAS number. */
  lookupCas(cas) { return this.byCas.get(cas) || []; }
}
