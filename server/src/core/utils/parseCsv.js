// Reads CSV text into its header and data rows. Generic: knows nothing about what the columns mean.
// Handles quoted values ("Mathematics, Part I"), a leading BOM (Excel) and blank lines.
// Each row keeps its line number in the file, so errors can point to the exact row.
import { parse } from 'csv-parse/sync';
import { AppError } from '../errors/AppError.js';

export function parseCsv(text) {
  let records;
  try {
    // relax_column_count: rows with too many or too few values are kept, so the caller can
    // report them per row instead of the whole file failing on the first one
    records = parse(text, { bom: true, skip_empty_lines: true, relax_column_count: true, info: true });
  } catch (err) {
    throw new AppError(400, `The file is not valid CSV: ${err.message}`);
  }

  const [first, ...rest] = records;
  return {
    header: first ? first.record.map((name) => name.trim()) : [],
    rows: rest.map(({ record, info }) => ({ line: info.lines, cells: record })),
  };
}
