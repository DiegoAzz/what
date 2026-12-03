import { PDFDocument, StandardFonts, type PDFFont } from "pdf-lib";
import type { OrderReceiptData } from "./order-receipt";

const pageWidth = 80 * 72 / 25.4;
const margin = 12;
const contentWidth = pageWidth - margin * 2;

function wrap(text: string, font: PDFFont, size: number, width: number) {
  const allowed = new Set(font.getCharacterSet());
  let remaining = [...text.normalize("NFC").replace(/\s+/g, " ")]
    .map((char) => allowed.has(char.codePointAt(0)!) ? char : " ").join("").trim();
  const lines: string[] = [];
  while (remaining) {
    let end = 1;
    while (end < remaining.length && font.widthOfTextAtSize(remaining.slice(0, end + 1), size) <= width) end++;
    if (end < remaining.length) {
      const wordBreak = remaining.lastIndexOf(" ", end);
      if (wordBreak > 0) end = wordBreak;
    }
    lines.push(remaining.slice(0, end).trim());
    remaining = remaining.slice(end).trimStart();
  }
  return lines;
}

export async function renderOrderReceiptPdf(receipt: OrderReceiptData) {
  const doc = await PDFDocument.create();
  doc.setTitle(receipt.title);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const image = receipt.logo ? await doc.embedPng(receipt.logo) : null;
  const imageDimensions = image?.scaleToFit(94, 34);
  const text: { value: string; x: number; top: number; size: number; font: PDFFont }[] = [];
  const lines: number[] = [];
  let top = margin + (imageDimensions ? imageDimensions.height + 4 : 0);

  function paragraph(value: string, size = 9, font = regular, center = false, width = contentWidth) {
    for (const line of wrap(value, font, size, width)) {
      const x = center ? (pageWidth - font.widthOfTextAtSize(line, size)) / 2 : margin;
      text.push({ value: line, x, top, size, font });
      top += size + 2;
    }
  }

  function separator() {
    lines.push(top + 2);
    top += 7;
  }

  function row(label: string, amount: string, font = regular) {
    const size = font === bold ? 10 : 9;
    const price = amount.replace(/\s+/g, " ");
    const amountWidth = font.widthOfTextAtSize(price, size);
    text.push({ value: price, x: pageWidth - margin - amountWidth, top, size, font });
    paragraph(label, size, font, false, contentWidth - amountWidth - 5);
  }

  paragraph(receipt.name, 12, bold, true);
  for (const line of receipt.businessLines) paragraph(line, 8, regular, true);
  paragraph(receipt.title, 9, bold, true);
  paragraph(receipt.orderDate, 8, regular, true);
  separator();
  paragraph(receipt.fulfillment, 9, bold);
  for (const line of receipt.customerLines) paragraph(line, 8);
  separator();
  for (const item of receipt.items) {
    row(item.label, item.total);
    if (item.unit) paragraph(item.unit, 8);
  }
  separator();
  if (receipt.shipping) {
    row("Subtotal", receipt.subtotal);
    row("Domicilio", receipt.shipping);
  }
  row("Total", receipt.total, bold);
  paragraph(receipt.status, 8);
  if (receipt.paidAt) paragraph(receipt.paidAt, 8);

  const height = top + margin;
  const page = doc.addPage([pageWidth, height]);
  if (image && imageDimensions) page.drawImage(image, {
    ...imageDimensions, x: (pageWidth - imageDimensions.width) / 2, y: height - margin - imageDimensions.height,
  });
  for (const line of lines) page.drawLine({
    start: { x: margin, y: height - line }, end: { x: pageWidth - margin, y: height - line }, thickness: 0.5, dashArray: [2, 2],
  });
  for (const entry of text) page.drawText(entry.value, {
    x: entry.x, y: height - entry.top - entry.size, size: entry.size, font: entry.font,
  });
  return Buffer.from(await doc.save());
}
