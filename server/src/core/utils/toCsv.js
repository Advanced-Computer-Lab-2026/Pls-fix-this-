// Builds CSV text from column definitions and rows. Generic: knows nothing about what the columns mean.
// columns: [{ header: 'Student ID', key: 'studentId' }]; rows: plain objects.

// Excel runs a cell that starts with one of these as a formula, so such values are prefixed with '
const FORMULA_START = /^[=+\-@\t\r]/;

function cell(value) {
  let text = value == null ? '' : String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(columns, rows) {
  const lines = [
    columns.map((c) => cell(c.header)).join(','),
    ...rows.map((row) => columns.map((c) => cell(row[c.key])).join(',')),
  ];
  // The BOM makes Excel read the file as UTF-8 (names with accents, Arabic)
  return `﻿${lines.join('\r\n')}\r\n`;
}