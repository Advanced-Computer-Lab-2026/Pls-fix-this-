// Shared PDF utility: renders a titled document with key/value details and tables.
// Used for transcripts (req 56); meant to be reused for schedules (req 49) and receipts.
import PDFDocument from 'pdfkit';

const MARGIN = 50;

/**
 * Streams a PDF into `stream` (e.g. an Express response).
 * @param {import('stream').Writable} stream
 * @param {object} doc
 * @param {string} doc.title
 * @param {string} [doc.subtitle]
 * @param {Array<[string, string]>} [doc.details]  label/value pairs under the title
 * @param {Array<{heading?: string, columns: Array<{header: string, key: string, width: number}>,
 *   rows: object[], footer?: string}>} [doc.tables]
 * @param {Array<[string, string]>} [doc.summary]  label/value pairs at the end
 */
export function renderTablesPdf(stream, { title, subtitle, details = [], tables = [], summary = [] }) {
  const pdf = new PDFDocument({ size: 'A4', margin: MARGIN });
  pdf.pipe(stream);

  pdf.font('Helvetica-Bold').fontSize(18).text(title, { align: 'center' });
  if (subtitle) pdf.font('Helvetica').fontSize(11).text(subtitle, { align: 'center' });
  pdf.moveDown();

  writePairs(pdf, details);

  for (const table of tables) {
    pdf.moveDown();
    if (table.heading) pdf.font('Helvetica-Bold').fontSize(12).text(table.heading, MARGIN);
    pdf.moveDown(0.3);
    writeTable(pdf, table);
    if (table.footer) pdf.moveDown(0.2).font('Helvetica-Oblique').fontSize(9).text(table.footer, MARGIN);
  }

  if (summary.length) {
    pdf.moveDown();
    writePairs(pdf, summary);
  }

  pdf.font('Helvetica').fontSize(8).fillColor('gray')
    .text(`Generated ${new Date().toISOString().slice(0, 10)}`, MARGIN, pdf.page.height - MARGIN - 10, {
      lineBreak: false,
    });
  pdf.end();
}

function writePairs(pdf, pairs) {
  for (const [label, value] of pairs) {
    pdf.font('Helvetica-Bold').fontSize(10).text(`${label}: `, MARGIN, undefined, { continued: true })
      .font('Helvetica').text(value ?? '-');
  }
}

function writeTable(pdf, { columns, rows }) {
  const rowHeight = 18;
  const drawRow = (cells, bold) => {
    if (pdf.y + rowHeight > pdf.page.height - MARGIN - 20) pdf.addPage();
    const y = pdf.y;
    let x = MARGIN;
    pdf.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
    cells.forEach((cell, i) => {
      pdf.text(String(cell ?? ''), x + 2, y + 4, { width: columns[i].width - 4, lineBreak: false, ellipsis: true });
      x += columns[i].width;
    });
    pdf.moveTo(MARGIN, y + rowHeight).lineTo(x, y + rowHeight).lineWidth(0.5).strokeColor('#bbbbbb').stroke();
    pdf.x = MARGIN;
    pdf.y = y + rowHeight;
  };

  drawRow(columns.map((c) => c.header), true);
  for (const row of rows) drawRow(columns.map((c) => row[c.key]), false);
}
