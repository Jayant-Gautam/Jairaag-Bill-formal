import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import logo from '../assets/jairaag.png';
import type { Invoice } from '../lib/supabase';
import { afterTable, office, officePhone } from './pdfLayout';

export async function generateInformalPDF(bill: Invoice) {
  const doc = new jsPDF();
  const response = await fetch(logo);
  if (!response.ok) throw Error('Unable to load JAIRAAG logo');
  const png = new Uint8Array(await response.arrayBuffer());
  const { width, height } = doc.getImageProperties(png);
  doc.addImage(png, 'PNG', 12, 4, 22, (22 * height) / width);
  doc.setFont('times', 'bold').setFontSize(26).text('Invoice', 105, 17, { align: 'center' });
  doc.setFontSize(20).text('JAIRAAG HERBALS', 105, 30.5, { align: 'center' });
  doc.setFont('times', 'normal').setFontSize(13);
  doc.text(office.join(', '), 105, 41, { align: 'center' });
  doc.text('Phone: ' + officePhone, 105, 46, { align: 'center' });
  doc.text('Date : ' + bill.invoice_date.split('-').reverse().join('/'), 10, 56);
  doc.setFont('times', 'bold').setFontSize(16).text('Billing To:', 10, 67);
  doc.setFontSize(13);
  let y = 77;
  function detail(label: string, value: string, x: number, end: number) {
    if (!value) return;
    doc.setFont('times', 'bold');
    const start = x + doc.getTextWidth(label + ' ');
    doc.setFont('times', 'normal');
    const lines: string[] = doc.splitTextToSize(value, end - start);
    lines.forEach((line, i) => {
      if (y > 283) {
        const next = doc.getCurrentPageInfo().pageNumber + 1;
        if (next > doc.getNumberOfPages()) doc.addPage();
        else doc.setPage(next);
        y = 15;
      }
      if (!i) doc.setFont('times', 'bold').text(label, x, y);
      doc.setFont('times', 'normal').text(line, start, y);
      y += 5.5;
    });
    y += 3;
  }
  // Lay out both columns independently, then continue below the longer one.
  detail('Invoice No. :', bill.invoice_number, 141, 200);
  if (bill.boxes) detail('No. of Boxes :', bill.boxes, 141, 200);
  const rightEnd = y;
  const rightPage = doc.getNumberOfPages();
  doc.setPage(1);
  y = 77;
  detail('Name:', bill.customer_name, 10, 137);
  detail('Address:', bill.customer_address, 10, 137);
  detail('Phone:', bill.customer_phone, 10, 137);
  const leftPage = doc.getCurrentPageInfo().pageNumber;
  if (rightPage > leftPage) {
    doc.setPage(rightPage);
    y = rightEnd;
  } else if (rightPage === leftPage) y = Math.max(y, rightEnd);
  autoTable(doc, {
    startY: y - 2,
    margin: { left: 10, right: 10, top: 12, bottom: 14 },
    theme: 'grid',
    rowPageBreak: 'avoid',
    head: [['Product Name', 'Unit Price', 'Qty.', 'Total']],
    body: bill.items.map((item) => [
      item.product_name,
      item.unit_price.toFixed(2),
      String(item.quantity),
      item.net_value.toFixed(2),
    ]),
    styles: {
      font: 'times',
      fontSize: 13,
      textColor: 0,
      lineWidth: 0.3,
      lineColor: 0,
      cellPadding: 1.5,
      halign: 'center',
    },
    headStyles: { fillColor: 255, textColor: 0, fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 85, halign: 'left' }, 1: { cellWidth: 50 }, 2: { cellWidth: 18 } },
    didParseCell: (cell) => {
      if (cell.column.index === 0) cell.cell.styles.halign = 'left';
    },
  });
  const bottom = afterTable(doc, 13);
  doc
    .setFont('times', 'bold')
    .setFontSize(16)
    .text('Total Amount: ' + bill.grand_total.toFixed(2), 200, bottom + 10, { align: 'right' });
  doc.save('Informal-' + bill.invoice_number + '.pdf');
}
