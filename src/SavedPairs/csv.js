import { normalizeHex } from '../ColorPicker/color.js';
import { MAX_PAIRS } from './storage.js';

export const CSV_FILE_NAME = 'relax-color-pairs.csv';
// our files are tiny; anything much bigger is not a list of color pairs
export const MAX_FILE_BYTES = 10 * 1024;

const COLUMNS = ['pair', 'color1', 'color2'];

// values are validated hex codes, so no escaping is needed
export function pairsToCsv(pairs) {
  const rows = pairs.map((pair, index) => [index + 1, pair.color1, pair.color2]);
  return [COLUMNS, ...rows].map((row) => row.join(',')).join('\r\n') + '\r\n';
}

// spreadsheet applications may add quotes around values
const toCells = (line, delimiter) =>
  line.split(delimiter).map((cell) => cell.trim().replace(/^"(.*)"$/, '$1'));

// Reads an uploaded file, which is untrusted: only color codes are taken from it.
// Returns null if this is not a color pair file, otherwise
//   pairs   - the first MAX_PAIRS valid unique pairs
//   invalid - how many rows were skipped as invalid
//   extra   - how many valid pairs were dropped because of the limit
export function parseCsv(text) {
  const [header = '', ...lines] = text.replace(/^﻿/, '').split(/\r\n|\r|\n/);
  // some regional settings make spreadsheets separate columns with semicolons
  const delimiter = header.includes(';') ? ';' : ',';
  if (toCells(header.toLowerCase(), delimiter).join() !== COLUMNS.join()) return null;

  const unique = new Map();
  let invalid = 0;

  for (const line of lines) {
    if (!line.trim()) continue;
    const cells = toCells(line, delimiter);
    const color1 = cells.length === COLUMNS.length ? normalizeHex(cells[1]) : null;
    const color2 = cells.length === COLUMNS.length ? normalizeHex(cells[2]) : null;
    if (color1 && color2) unique.set(color1 + color2, { color1, color2 });
    else invalid += 1;
  }

  const all = [...unique.values()];
  return {
    pairs: all.slice(0, MAX_PAIRS),
    invalid,
    extra: Math.max(0, all.length - MAX_PAIRS),
  };
}

export function downloadCsv(pairs) {
  const url = URL.createObjectURL(
    new Blob([pairsToCsv(pairs)], { type: 'text/csv;charset=utf-8' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = CSV_FILE_NAME;
  link.click();
  // give the browser time to start the download before releasing the URL
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
