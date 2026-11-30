// Minimal CSV parser (RFC 4180 style): quoted fields, "" escapes, CRLF/LF, newlines inside quotes, BOM.
// Pure function, no dependencies — runs in Node and in the browser.

/**
 * Parse CSV text into an array of rows (arrays of strings).
 * A quotation mark opens a quoted field only as the field's first character; elsewhere it is ordinary text (6" tube).
 * A quoted field that does not close properly would swallow the rows after it, so that throws instead.
 */
export function parseCsvRows(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  const broken = () => new Error(`Row ${rows.length + 1} of the file has a quotation mark that does not close properly, so rows could be lost. Export the file again.`);
  let row = [], field = '', inQuotes = false, fieldStart = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else {
        inQuotes = false;
        let j = i + 1;
        while (text[j] === ' ' || text[j] === '\t') j++;
        if (j < text.length && !',\r\n'.includes(text[j])) throw broken();
      }
    } else if (c === '"' && i === fieldStart) inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; fieldStart = i + 1; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = ''; fieldStart = i + 1;
      if (row.length > 1 || row[0] !== '') rows.push(row); // skip blank lines
      row = [];
    } else field += c;
  }
  if (inQuotes) throw broken();
  if (field !== '' || row.length) { row.push(field); if (row.length > 1 || row[0] !== '') rows.push(row); }
  return rows;
}

/** Parse CSV text into objects keyed by the header row. */
export function parseCsv(text) {
  const [header, ...rows] = parseCsvRows(text);
  if (!header) return [];
  return rows.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}
