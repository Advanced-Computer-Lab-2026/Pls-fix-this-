// Shared PDF utility: a titled document with key/value details and tables (renderTablesPdf: transcripts,
// req 56; receipts later), and a weekly grid drawn like the on-screen schedule (renderWeekPdf: req 49).
import fs from 'fs';
import { fileURLToPath } from 'url';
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
  const margin = 36;
  const pdf = new PDFDocument({ size: 'A4', margin, layout: landscape ? 'landscape' : 'portrait' });
  pdf.pipe(stream);

  const left = margin;
  const contentWidth = pdf.page.width - margin * 2;
  const BRAND = '#a8450a';
  const CHARCOAL = '#1c1c1e';
  const MUTED_TEXT = '#5c5c64';
  const BORDER = '#e2e2e8';
  const CARD_BG = '#f8f8fa';

  // Decorative top accent bar
  pdf.rect(left, 24, contentWidth, 3).fill(BRAND);

  // Top header section
  const topY = 34;
  pdf.fillColor(CHARCOAL).font('Helvetica-Bold').fontSize(16).text(title, left, topY, { width: contentWidth - 140 });
  if (subtitle) {
    pdf.fillColor(MUTED_TEXT).font('Helvetica').fontSize(9).text(subtitle, left, topY + 20, { width: contentWidth - 140 });
  }

  // Right-aligned report stamp
  const stampWidth = 140;
  const stampX = left + contentWidth - stampWidth;
  pdf.fillColor(MUTED_TEXT).font('Helvetica').fontSize(8)
    .text(`Date: ${new Date().toISOString().slice(0, 10)}`, stampX, topY + 4, { width: stampWidth, align: 'right' });
  pdf.fillColor(BRAND).font('Helvetica-Bold').fontSize(8.5)
    .text('OFFICIAL REPORT', stampX, topY + 18, { width: stampWidth, align: 'right' });

  let y = topY + 36;
  pdf.moveTo(left, y).lineTo(left + contentWidth, y).lineWidth(0.75).strokeColor(BORDER).stroke();
  y += 10;

  // Render details / filters in a neat modern card if present
  if (details.length) {
    const cardPad = 8;
    const cols = landscape ? 3 : 2;
    const colW = (contentWidth - cardPad * 2) / cols;
    const rowsCount = Math.ceil(details.length / cols);
    const cardH = rowsCount * 16 + cardPad * 2;

    pdf.roundedRect(left, y, contentWidth, cardH, 4).fillAndStroke(CARD_BG, BORDER);

    details.forEach(([lbl, val], idx) => {
      const colIdx = idx % cols;
      const rowIdx = Math.floor(idx / cols);
      const cx = left + cardPad + colIdx * colW;
      const cy = y + cardPad + rowIdx * 16;
      pdf.font('Helvetica-Bold').fontSize(8).fillColor(MUTED_TEXT).text(`${lbl}: `, cx, cy, { continued: true })
        .font('Helvetica').fillColor(CHARCOAL).text(String(val ?? '—'), { lineBreak: false });
    });

    y += cardH + 12;
    pdf.y = y;
  } else {
    pdf.y = y;
  }

  // Draw tables with styled headers, alternating row striping and clean borders
  for (const table of tables) {
    if (table.heading) {
      if (pdf.y + 24 > pdf.page.height - margin - 20) {
        pdf.addPage();
        pdf.y = margin + 10;
      }
      pdf.fillColor(CHARCOAL).font('Helvetica-Bold').fontSize(11).text(table.heading, left, pdf.y);
      pdf.y += 14;
    }
    writeStyledTable(pdf, table, { left, contentWidth, margin, BRAND, CHARCOAL, BORDER });
    if (table.footer) {
      pdf.font('Helvetica-Oblique').fontSize(8.5).fillColor(MUTED_TEXT).text(table.footer, left, pdf.y + 4);
      pdf.y += 14;
    }
  }

  // Summary box
  if (summary.length) {
    const sumWidth = Math.min(260, contentWidth * 0.45);
    const sumX = left + contentWidth - sumWidth;
    const sumPad = 6;
    const itemH = 15;
    const sumH = summary.length * itemH + sumPad * 2;

    if (pdf.y + sumH > pdf.page.height - margin - 15) {
      pdf.addPage();
      pdf.y = margin + 10;
    }
    const sy = pdf.y + 6;
    pdf.roundedRect(sumX, sy, sumWidth, sumH, 4).fillAndStroke(CARD_BG, BORDER);

    summary.forEach(([lbl, val], idx) => {
      const isTotal = idx === summary.length - 1 || idx === 0;
      const iy = sy + sumPad + idx * itemH;
      pdf.fillColor(isTotal ? CHARCOAL : MUTED_TEXT).font(isTotal ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5)
        .text(lbl, sumX + sumPad, iy, { width: 120, lineBreak: false });
      pdf.fillColor(isTotal ? BRAND : CHARCOAL).font('Helvetica-Bold').fontSize(9)
        .text(String(val ?? '—'), sumX + 120, iy, { width: sumWidth - sumPad * 2 - 120, align: 'right', lineBreak: false });
    });
    pdf.y = sy + sumH + 10;
  }

  // Document footer pinned safely within the page's printable area
  const footerY = pdf.page.height - margin - 14;
  pdf.moveTo(left, footerY - 5).lineTo(left + contentWidth, footerY - 5).lineWidth(0.5).strokeColor(BORDER).stroke();
  pdf.fillColor(MUTED_TEXT).font('Helvetica').fontSize(7.5)
    .text('Advisely Academic Advising System · German University in Cairo', left, footerY, { width: 350, lineBreak: false });
  pdf.text(`Generated on ${new Date().toISOString().slice(0, 10)}`, left + contentWidth - 180, footerY, { width: 180, align: 'right', lineBreak: false });

  pdf.end();
}

/**
 * Beautiful, professionally styled PDF for payment receipts and deferred-payment confirmations.
 * Clean modern layout with headers, structured metadata cards, table styling, prominent status badges,
 * and highlighted cancellation / refund callout boxes.
 */
export function renderReceiptDocumentPdf(stream, {
  title,
  subtitle,
  badgeText,
  badgeTone = 'neutral', // 'success' | 'warning' | 'danger' | 'neutral'
  metadataGroups = [], // Array<{ title: string, items: Array<[string, string]> }>
  callout, // { title: string, lines: string[], tone: 'warning' | 'danger' | 'info' }
  table, // { heading: string, columns: Array<{header: string, key: string, width: number, align?: string}>, rows: object[] }
  summary = [], // Array<[string, string, boolean?]> (label, value, isBold/highlight)
  footerNote,
}) {
  // Use compact vertical margins so the whole document comfortably fits on a single page
  const pdf = new PDFDocument({
    size: 'A4',
    margins: { top: 32, bottom: 20, left: 36, right: 36 },
  });
  pdf.pipe(stream);

  const left = 36;
  const contentWidth = pdf.page.width - 72; // 595.28 - 72 = 523.28

  // Primary palette (matches brand burnt-orange / charcoal)
  const BRAND = '#a8450a';
  const CHARCOAL = '#1c1c1e';
  const MUTED_TEXT = '#5c5c64';
  const BORDER = '#e2e2e8';
  const CARD_BG = '#f8f8fa';

  const BADGE_COLORS = {
    success: { bg: '#e8f5ec', text: '#166a32', border: '#b7e4c7' },
    warning: { bg: '#fef3c7', text: '#92400e', border: '#fcd34d' },
    danger: { bg: '#fdecec', text: '#b21d27', border: '#fca5a5' },
    neutral: { bg: '#f3f4f6', text: '#374151', border: '#d1d5db' },
  };

  // Header top banner / border line
  pdf.rect(left, 28, contentWidth, 3).fill(BRAND);

  // Top header section
  const topY = 38;
  pdf.fillColor(CHARCOAL).font('Helvetica-Bold').fontSize(16).text(title, left, topY, { width: 350 });
  if (subtitle) {
    pdf.fillColor(MUTED_TEXT).font('Helvetica').fontSize(8.5).text(subtitle, left, topY + 20, { width: 350 });
  }

  // Status badge on top right
  if (badgeText) {
    const badgeStyle = BADGE_COLORS[badgeTone] || BADGE_COLORS.neutral;
    const badgeWidth = Math.max(90, pdf.widthOfString(badgeText, { font: 'Helvetica-Bold', size: 9 }) + 16);
    const badgeX = left + contentWidth - badgeWidth;
    const badgeY = topY + 1;

    pdf.roundedRect(badgeX, badgeY, badgeWidth, 20, 4)
      .fillAndStroke(badgeStyle.bg, badgeStyle.border);
    pdf.fillColor(badgeStyle.text).font('Helvetica-Bold').fontSize(8.5)
      .text(badgeText.toUpperCase(), badgeX, badgeY + 5, { width: badgeWidth, align: 'center' });
  }

  let y = topY + 38;
  pdf.moveTo(left, y).lineTo(left + contentWidth, y).lineWidth(0.75).strokeColor(BORDER).stroke();
  y += 10;

  // Callout banner (e.g. Cancelled / Refunded / Deferred status notices)
  if (callout) {
    const calloutStyle = BADGE_COLORS[callout.tone] || BADGE_COLORS.warning;
    const calloutPad = 8;
    const titleHeight = callout.title ? 13 : 0;
    const bodyHeight = (callout.lines || []).length * 12;
    const totalCalloutHeight = titleHeight + bodyHeight + calloutPad * 2;

    pdf.roundedRect(left, y, contentWidth, totalCalloutHeight, 4)
      .fillAndStroke(calloutStyle.bg, calloutStyle.border);

    // Left accent bar
    pdf.rect(left, y, 4, totalCalloutHeight).fill(calloutStyle.text);

    let cy = y + calloutPad;
    if (callout.title) {
      pdf.fillColor(calloutStyle.text).font('Helvetica-Bold').fontSize(9.5)
        .text(callout.title, left + 12, cy, { width: contentWidth - 24 });
      cy += titleHeight;
    }
    pdf.font('Helvetica').fontSize(8.5).fillColor(CHARCOAL);
    for (const line of callout.lines) {
      pdf.text(line, left + 12, cy, { width: contentWidth - 24 });
      cy += 12;
    }

    y += totalCalloutHeight + 10;
  }

  // Metadata groups (side by side cards or two-column structured boxes)
  if (metadataGroups.length) {
    const gap = 10;
    const numGroups = metadataGroups.length;
    const groupWidth = (contentWidth - gap * (numGroups - 1)) / numGroups;
    const cardPad = 8;

    let maxGroupHeight = 0;
    metadataGroups.forEach((group) => {
      const itemsCount = (group.items || []).length;
      const h = 20 + itemsCount * 17 + cardPad * 2;
      if (h > maxGroupHeight) maxGroupHeight = h;
    });

    metadataGroups.forEach((group, i) => {
      const gx = left + i * (groupWidth + gap);
      pdf.roundedRect(gx, y, groupWidth, maxGroupHeight, 5)
        .fillAndStroke(CARD_BG, BORDER);

      pdf.fillColor(BRAND).font('Helvetica-Bold').fontSize(9.5)
        .text(group.title.toUpperCase(), gx + cardPad, y + cardPad, { width: groupWidth - cardPad * 2 });

      let iy = y + cardPad + 18;
      const labelW = 82;
      const valW = groupWidth - labelW - cardPad * 2;
      for (const [label, val] of (group.items || [])) {
        pdf.fillColor(MUTED_TEXT).font('Helvetica').fontSize(8.5)
          .text(label, gx + cardPad, iy, { width: labelW, lineBreak: false, ellipsis: true });
        pdf.fillColor(CHARCOAL).font('Helvetica-Bold').fontSize(8.5)
          .text(String(val ?? '—'), gx + cardPad + labelW, iy, { width: valW, lineBreak: false, ellipsis: true });
        iy += 17;
      }
    });

    y += maxGroupHeight + 12;
  }

  // Table (Courses / Items)
  if (table && table.rows?.length) {
    if (table.heading) {
      pdf.fillColor(CHARCOAL).font('Helvetica-Bold').fontSize(10.5).text(table.heading, left, y);
      y += 14;
    }

    const tableCols = table.columns;
    const rowH = 18;

    // Table Header
    pdf.roundedRect(left, y, contentWidth, rowH, 3).fill('#ececf0');
    let hx = left;
    pdf.fillColor(CHARCOAL).font('Helvetica-Bold').fontSize(8);
    tableCols.forEach((col) => {
      pdf.text(col.header, hx + 4, y + 5, {
        width: col.width - 8,
        align: col.align || 'left',
        lineBreak: false,
      });
      hx += col.width;
    });

    y += rowH;

    // Table Rows
    table.rows.forEach((row, idx) => {
      if (idx % 2 === 1) {
        pdf.rect(left, y, contentWidth, rowH).fill('#fafafa');
      }

      let rx = left;
      tableCols.forEach((col) => {
        const val = String(row[col.key] ?? '');
        const isBold = col.key === 'code' || col.key === 'subtotal';
        pdf.fillColor(CHARCOAL).font(isBold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
        pdf.text(val, rx + 4, y + 5, {
          width: col.width - 8,
          align: col.align || 'left',
          lineBreak: false,
          ellipsis: true,
        });
        rx += col.width;
      });

      pdf.moveTo(left, y + rowH).lineTo(left + contentWidth, y + rowH).lineWidth(0.5).strokeColor('#e5e7eb').stroke();
      y += rowH;
    });

    y += 10;
  }

  // Summary box (aligned to right, with prominent borders)
  if (summary.length) {
    const summaryWidth = 240;
    const summaryX = left + contentWidth - summaryWidth;
    const summaryPad = 8;
    const summaryH = summary.length * 17 + summaryPad * 2;

    pdf.roundedRect(summaryX, y, summaryWidth, summaryH, 5)
      .fillAndStroke(CARD_BG, BORDER);

    let sy = y + summaryPad;
    summary.forEach(([label, value, highlight], idx) => {
      const isTotal = highlight || idx === 0;
      pdf.fillColor(isTotal ? CHARCOAL : MUTED_TEXT)
        .font(isTotal ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(isTotal ? 9 : 8)
        .text(label, summaryX + summaryPad, sy, { width: 105, lineBreak: false });

      pdf.fillColor(isTotal ? BRAND : CHARCOAL)
        .font('Helvetica-Bold')
        .fontSize(isTotal ? 9.5 : 8)
        .text(String(value ?? '—'), summaryX + 110, sy, { width: summaryWidth - summaryPad * 2 - 105, align: 'right', lineBreak: false });

      sy += 17;
    });

    y += summaryH + 10;
  }

  // Footer note if provided
  if (footerNote) {
    pdf.fillColor(MUTED_TEXT).font('Helvetica-Oblique').fontSize(8)
      .text(footerNote, left, y, { width: contentWidth });
  }

  // Fixed single-page bottom footer (at y = 780, well within the 841.89pt page height)
  const footerY = 780;
  pdf.moveTo(left, footerY - 8).lineTo(left + contentWidth, footerY - 8).lineWidth(0.5).strokeColor(BORDER).stroke();
  pdf.fillColor(MUTED_TEXT).font('Helvetica').fontSize(8)
    .text('Advisely Academic Advising System · German University in Cairo', left, footerY, { width: 320, lineBreak: false });
  pdf.text(`Issued: ${new Date().toISOString().slice(0, 10)}`, left + contentWidth - 150, footerY, { width: 150, align: 'right', lineBreak: false });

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

function writeStyledTable(pdf, { columns, rows }, { left, contentWidth, margin, BRAND, CHARCOAL, BORDER }) {
  const rowHeight = 19;
  const totalGivenWidth = columns.reduce((sum, c) => sum + (c.width || 0), 0);
  // Auto-scale columns proportionally if total width doesn't match content width
  const scale = totalGivenWidth > 0 ? contentWidth / totalGivenWidth : 1;
  const colWidths = columns.map((c) => Math.floor((c.width || 50) * scale));

  // Table header with soft modern background
  const drawHeader = () => {
    const y = pdf.y;
    pdf.roundedRect(left, y, contentWidth, rowHeight + 2, 3).fill('#ececf0');
    let x = left;
    pdf.fillColor(CHARCOAL).font('Helvetica-Bold').fontSize(8.5);
    columns.forEach((col, i) => {
      pdf.text(col.header.toUpperCase(), x + 4, y + 5, {
        width: colWidths[i] - 8,
        height: rowHeight,
        align: col.align || 'left',
        lineBreak: false,
        ellipsis: true,
      });
      x += colWidths[i];
    });
    pdf.y = y + rowHeight + 3;
  };

  drawHeader();

  // Table rows with alternating zebra striping and clean dividers
  rows.forEach((row, idx) => {
    if (pdf.y + rowHeight > pdf.page.height - margin - 20) {
      pdf.addPage();
      pdf.y = margin + 10;
      drawHeader();
    }

    const y = pdf.y;
    if (idx % 2 === 1) {
      pdf.rect(left, y, contentWidth, rowHeight).fill('#fafafa');
    }

    let x = left;
    columns.forEach((col, i) => {
      const val = String(row[col.key] ?? '');
      const isKey = col.key === 'reference' || col.key === 'amount' || col.key === 'code';
      pdf.fillColor(CHARCOAL).font(isKey ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
      pdf.text(val, x + 4, y + 5, {
        width: colWidths[i] - 8,
        height: rowHeight - 6,
        align: col.align || (col.key === 'amount' ? 'right' : 'left'),
        lineBreak: false,
        ellipsis: true,
      });
      x += colWidths[i];
    });

    pdf.moveTo(left, y + rowHeight).lineTo(left + contentWidth, y + rowHeight).lineWidth(0.5).strokeColor('#e5e7eb').stroke();
    pdf.y = y + rowHeight;
  });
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
// --- The transcript (req 56) ------------------------------------------------------------------
// A formal academic document in the web app's palette (client/src/styles/tokens.css): a white
// page with the GUC letterhead, the student's particulars, one ruled table per term with its GPA as
// a bold closing row, a ruled summary, the grading scale and an issue line. One A4 page: rows and
// text shrink when a year has many courses.
const DOC = {
  ink: '#1c1c1e',
  muted: '#6c6c72',
  rule: '#1c1c1e',
  hairline: '#dcdce1',
  shade: '#f5f5f7',
  accent: '#b84d0c',
  accentDark: '#8f3a06',
};
const LOGO = fileURLToPath(new URL('../assets/guc-logo.png', import.meta.url));
const MARGIN_X = 48;

/**
 * Streams a one-page transcript into `stream`.
 * @param {import('stream').Writable} stream
 * @param {object} doc
 * @param {{name: string, unit: string}} doc.letterhead   the institution and the issuing office
 * @param {string} doc.title          centred under the letterhead
 * @param {Array<[string, string]>} [doc.details]   the student's particulars, four per row
 * @param {Array<{heading: string, note?: string, columns: Array<{header: string, key: string, width: number, align?: string}>,
 *   rows: object[], total?: object}>} [doc.tables]  column widths are fractions of the page width (add up to 1)
 * @param {Array<[string, string]>} [doc.summary]   the year's totals, in a ruled block
 * @param {string} [doc.note]          small print under the summary (e.g. the grading scale)
 * @param {{left: string, right: string}} [doc.footer]
 */
export function renderTranscriptPdf(stream, { letterhead, title, details = [], tables = [], summary = [], note, footer }) {
  const pdf = new PDFDocument({ size: 'A4', margin: 0, info: { Title: title } });
  pdf.pipe(stream);
  const W = pdf.page.width;
  const H = pdf.page.height;
  const X = MARGIN_X;
  const CW = W - MARGIN_X * 2;
  let y = 42;

  // Letterhead: the logo and institution, then the document's title centred above the rule
  if (fs.existsSync(LOGO)) pdf.image(LOGO, X, y, { height: 40 });
  const textX = X + 50;
  pdf.font('Helvetica-Bold').fontSize(13).fillColor(DOC.ink).text(letterhead.name, textX, y + 6, { lineBreak: false });
  pdf.font('Helvetica').fontSize(8.5).fillColor(DOC.muted).text(letterhead.unit, textX, y + 24, { lineBreak: false });
  y += 52;
  pdf.font('Helvetica-Bold').fontSize(13).fillColor(DOC.accentDark)
    .text(title.toUpperCase(), X, y, { width: CW, align: 'center', characterSpacing: 2.4, lineBreak: false });
  y += 24;
  pdf.rect(X, y, CW, 2).fill(DOC.accent);
  pdf.moveTo(X, y + 4.5).lineTo(X + CW, y + 4.5).lineWidth(0.5).strokeColor(DOC.hairline).stroke();
  y += 18;

  // The student's particulars
  const label = (text, lx, ly) =>
    pdf.font('Helvetica-Bold').fontSize(6.8).fillColor(DOC.muted).text(text.toUpperCase(), lx, ly, { characterSpacing: 0.8, lineBreak: false });
  const perRow = 4;
  const colW = CW / perRow;
  details.forEach(([name, value], i) => {
    const dx = X + (i % perRow) * colW;
    const dy = y + Math.floor(i / perRow) * 28;
    label(name, dx, dy);
    pdf.font('Helvetica-Bold').fontSize(10).fillColor(DOC.ink)
      .text(value ?? '-', dx, dy + 10, { width: colW - 10, height: 13, lineBreak: false, ellipsis: true });
  });
  y += Math.ceil(details.length / perRow) * 28 + 6;
  pdf.moveTo(X, y).lineTo(X + CW, y).lineWidth(0.5).strokeColor(DOC.hairline).stroke();
  y += 16;

  // Room for the tables: what is left above the summary, the note and the footer
  const summaryH = summary.length ? 16 + summary.length * 15 : 0;
  const bottom = H - 40 - 30 - (note ? 16 : 0) - summaryH;
  const lines = tables.reduce((n, t) => n + t.rows.length + 1 + (t.total ? 1 : 0), 0);
  const headingH = 18;
  const gap = 14;
  const rowH = Math.max(10, Math.min(17, (bottom - y - tables.length * (headingH + gap)) / Math.max(lines, 1)));
  const size = Math.max(6.5, Math.min(9, rowH * 0.56));

  for (const table of tables) {
    // The term's name, and its note on the right
    pdf.font('Helvetica-Bold').fontSize(8.5).fillColor(DOC.accentDark)
      .text(table.heading.toUpperCase(), X, y, { characterSpacing: 1, lineBreak: false });
    if (table.note) {
      pdf.font('Helvetica').fontSize(8).fillColor(DOC.muted).text(table.note, X, y, { width: CW, align: 'right', lineBreak: false });
    }
    y += headingH - 4;
    const widths = table.columns.map((c) => c.width * CW);
    const cells = (values, font, fontSize, color) => {
      let cx = X;
      values.forEach((value, i) => {
        const col = table.columns[i];
        const pad = col.align === 'right' ? 0 : 0;
        pdf.font(font).fontSize(fontSize).fillColor(color).text(String(value ?? ''), cx + pad, y + (rowH - fontSize) / 2, {
          width: widths[i] - 8, height: rowH, lineBreak: false, ellipsis: true, align: col.align ?? 'left',
        });
        cx += widths[i];
      });
    };
    // Header: small capitals between two rules
    pdf.moveTo(X, y).lineTo(X + CW, y).lineWidth(0.8).strokeColor(DOC.rule).stroke();
    cells(table.columns.map((c) => c.header.toUpperCase()), 'Helvetica-Bold', size - 1.5, DOC.muted);
    y += rowH;
    pdf.moveTo(X, y).lineTo(X + CW, y).lineWidth(0.4).strokeColor(DOC.hairline).stroke();
    // Body
    table.rows.forEach((row, r) => {
      if (r % 2 === 1) pdf.rect(X, y, CW, rowH).fill(DOC.shade);
      cells(table.columns.map((c) => row[c.key]), 'Helvetica', size, DOC.ink);
      y += rowH;
    });
    // Total: the term's GPA, bold black, set off by a rule above and below
    if (table.total) {
      pdf.moveTo(X, y).lineTo(X + CW, y).lineWidth(0.8).strokeColor(DOC.rule).stroke();
      cells(table.columns.map((c) => table.total[c.key]), 'Helvetica-Bold', size + 0.5, DOC.ink);
      y += rowH;
      pdf.moveTo(X, y).lineTo(X + CW, y).lineWidth(0.8).strokeColor(DOC.rule).stroke();
    }
    y += gap;
  }

  // Summary: the year's totals, a ruled block on the right
  if (summary.length) {
    const sw = CW * 0.42;
    const sx = X + CW - sw;
    pdf.moveTo(sx, y).lineTo(sx + sw, y).lineWidth(0.8).strokeColor(DOC.rule).stroke();
    summary.forEach(([name, value], i) => {
      const sy = y + 6 + i * 15;
      pdf.font('Helvetica').fontSize(9).fillColor(DOC.muted).text(name, sx, sy, { width: sw * 0.7, lineBreak: false });
      pdf.font('Helvetica-Bold').fontSize(10).fillColor(DOC.ink).text(value ?? '-', sx, sy - 0.5, { width: sw, align: 'right', lineBreak: false });
    });
    y += 10 + summary.length * 15;
    pdf.moveTo(sx, y).lineTo(sx + sw, y).lineWidth(0.8).strokeColor(DOC.rule).stroke();
    y += 10;
  }
  if (note) {
    pdf.font('Helvetica-Oblique').fontSize(7.5).fillColor(DOC.muted).text(note, X, y, { width: CW, lineBreak: false });
  }

  // Footer: an issue line and the page
  if (footer) {
    const fy = H - 40;
    pdf.moveTo(X, fy - 8).lineTo(X + CW, fy - 8).lineWidth(0.5).strokeColor(DOC.hairline).stroke();
    pdf.font('Helvetica').fontSize(7.5).fillColor(DOC.muted).text(footer.left, X, fy, { width: CW * 0.7, lineBreak: false });
    pdf.text(footer.right, X, fy, { width: CW, align: 'right', lineBreak: false });
  }
  pdf.end();
}
