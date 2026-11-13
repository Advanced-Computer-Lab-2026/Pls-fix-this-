// Shared PDF utility: a titled document with key/value details and tables (renderTablesPdf: transcripts,
// req 56; receipts later), and a weekly grid drawn like the on-screen schedule (renderWeekPdf: req 49).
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
 * @param {boolean} [doc.landscape]  true for wide tables (742pt of columns instead of 495pt)
 */
export function renderTablesPdf(stream, { title, subtitle, details = [], tables = [], summary = [], landscape = false }) {
  const pdf = new PDFDocument({ size: 'A4', margin: MARGIN, layout: landscape ? 'landscape' : 'portrait' });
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

// Card colours, the same tones the web app uses (client/src/styles/tokens.css)
const TONES = {
  info: { fill: '#e3ebf8', edge: '#23529a' },
  progress: { fill: '#ece6f7', edge: '#5b3f9a' },
  warning: { fill: '#fbefd2', edge: '#7f5200' },
  neutral: { fill: '#e8ecea', edge: '#46524f' },
};
const INK = '#1d2725';
const MUTED = '#5b6764';
const LINE = '#d9dfdd';
const SUNKEN = '#eaeeec';

/**
 * Streams a landscape PDF of a weekly grid (rows = days, columns = periods), drawn like the
 * on-screen weekly schedule, so a download looks like a print. Used for schedules (req 49).
 * @param {import('stream').Writable} stream
 * @param {object} doc
 * @param {string} doc.title
 * @param {string} [doc.subtitle]
 * @param {Array<[string, string]>} [doc.details]  label/value pairs, on one line under the title
 * @param {Array<[string, string]>} [doc.facts]    label/value pairs shown as a row of boxes
 * @param {Array<{title: string, subtitle?: string}>} doc.columns  the column headings
 * @param {Array<{label: string, emptyText?: string,
 *   cells: Array<Array<{title: string, name?: string, meta?: string, tone?: string}>>}>} doc.rows
 *   one entry per row; a row whose cells are all empty shows emptyText across the whole row
 * @param {{heading: string, lines: string[]}} [doc.notes]  shown under the grid when it has lines
 */
export function renderWeekPdf(stream, { title, subtitle, details = [], facts = [], columns, rows, notes }) {
  const pdf = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36 });
  pdf.pipe(stream);
  const left = 36;
  const width = pdf.page.width - 72;
  const bottom = pdf.page.height - 36 - 14;

  pdf.fillColor(INK).font('Helvetica-Bold').fontSize(16).text(title, left, 36);
  if (subtitle) pdf.font('Helvetica').fontSize(10).fillColor(MUTED).text(subtitle, left);
  if (details.length) {
    // One line: "Name: ...     Student ID: ..."
    pdf.moveDown(0.3).font('Helvetica').fontSize(9).fillColor(INK)
      .text(details.map(([label, value]) => `${label}: ${value ?? '-'}`).join('      '), left, undefined, { width, lineBreak: false });
  }

  if (facts.length) {
    const top = pdf.y + 10;
    const boxWidth = width / facts.length;
    let tallest = 0;
    facts.forEach(([label, value], i) => {
      const x = left + i * boxWidth;
      pdf.font('Helvetica').fontSize(8).fillColor(MUTED).text(label, x, top, { width: boxWidth - 8, lineBreak: false });
      // A long value (e.g. five days off) wraps; the grid starts below the tallest one
      pdf.font('Helvetica-Bold').fontSize(10).fillColor(INK).text(value ?? '-', x, top + 11, { width: boxWidth - 8 });
      tallest = Math.max(tallest, pdf.heightOfString(value ?? '-', { width: boxWidth - 8 }));
    });
    pdf.y = top + 11 + tallest + 8;
  }

  // Grid geometry: a day column, then equal period columns
  const labelWidth = 78;
  const colWidth = (width - labelWidth) / columns.length;
  const headHeight = 28;
  const cardHeight = 34;
  const pad = 4;

  const drawHead = (y) => {
    pdf.rect(left, y, width, headHeight).fill(SUNKEN);
    columns.forEach((col, i) => {
      const x = left + labelWidth + i * colWidth;
      pdf.fillColor(INK).font('Helvetica-Bold').fontSize(9).text(col.title, x, y + 5, { width: colWidth, align: 'center' });
      if (col.subtitle) pdf.fillColor(MUTED).font('Helvetica').fontSize(8).text(col.subtitle, x, y + 16, { width: colWidth, align: 'center' });
    });
    return y + headHeight;
  };

  let y = drawHead(pdf.y + 4);
  for (const row of rows) {
    const empty = row.cells.every((cell) => cell.length === 0);
    const rowHeight = empty ? 24 : Math.max(...row.cells.map((cell) => cell.length)) * (cardHeight + pad) + pad;
    if (y + rowHeight > bottom) {
      pdf.addPage();
      y = drawHead(36);
    }
    pdf.fillColor(INK).font('Helvetica-Bold').fontSize(9).text(row.label, left + 6, y + 8, { width: labelWidth - 10 });
    if (empty) {
      pdf.rect(left + labelWidth, y, width - labelWidth, rowHeight).fill(SUNKEN);
      pdf.fillColor(MUTED).font('Helvetica-Oblique').fontSize(9)
        .text(row.emptyText ?? '', left + labelWidth, y + 8, { width: width - labelWidth, align: 'center' });
    } else {
      row.cells.forEach((cell, i) => {
        const x = left + labelWidth + i * colWidth + pad;
        cell.forEach((card, k) => {
          const top = y + pad + k * (cardHeight + pad);
          const tone = TONES[card.tone] ?? TONES.neutral;
          const cardWidth = colWidth - 2 * pad;
          pdf.rect(x, top, cardWidth, cardHeight).fill(tone.fill);
          pdf.rect(x, top, 2.5, cardHeight).fill(tone.edge);
          const textX = x + 6;
          const textWidth = cardWidth - 9;
          pdf.fillColor(INK).font('Helvetica-Bold').fontSize(8.5).text(card.title, textX, top + 3, { width: textWidth, lineBreak: false, ellipsis: true });
          if (card.name) pdf.font('Helvetica').fontSize(7.5).text(card.name, textX, top + 13, { width: textWidth, lineBreak: false, ellipsis: true });
          if (card.meta) pdf.fillColor(MUTED).fontSize(7).text(card.meta, textX, top + 23, { width: textWidth, lineBreak: false, ellipsis: true });
        });
      });
    }
    // Row and column lines
    pdf.lineWidth(0.5).strokeColor(LINE);
    pdf.moveTo(left, y + rowHeight).lineTo(left + width, y + rowHeight).stroke();
    if (!empty) {
      for (let i = 0; i <= columns.length; i++) {
        const x = left + labelWidth + i * colWidth;
        pdf.moveTo(x, y).lineTo(x, y + rowHeight).stroke();
      }
    } else {
      pdf.moveTo(left + labelWidth, y).lineTo(left + labelWidth, y + rowHeight).stroke();
    }
    y += rowHeight;
  }
  pdf.y = y + 10;

  if (notes?.lines?.length) {
    if (pdf.y + 14 * (notes.lines.length + 1) > bottom) pdf.addPage();
    pdf.fillColor(INK).font('Helvetica-Bold').fontSize(10).text(notes.heading, left);
    pdf.font('Helvetica').fontSize(9);
    for (const line of notes.lines) pdf.text(line, left);
  }

  pdf.font('Helvetica').fontSize(8).fillColor('gray')
    .text(`Generated ${new Date().toISOString().slice(0, 10)}`, left, pdf.page.height - 36 - 10, { lineBreak: false });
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
      // height keeps the cell to one line: pdfkit wraps within `width` even with lineBreak: false,
      // which overlapped the next row; with a height it cuts the text and ends it with "…" instead
      pdf.text(String(cell ?? ''), x + 2, y + 4, {
        width: columns[i].width - 4, height: rowHeight - 6, lineBreak: false, ellipsis: true,
      });
      x += columns[i].width;
    });
    pdf.moveTo(MARGIN, y + rowHeight).lineTo(x, y + rowHeight).lineWidth(0.5).strokeColor('#bbbbbb').stroke();
    pdf.x = MARGIN;
    pdf.y = y + rowHeight;
  };

  drawRow(columns.map((c) => c.header), true);
  for (const row of rows) drawRow(columns.map((c) => row[c.key]), false);
}