import { office, officePhone, afterTable } from './pdfLayout';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Invoice } from '../lib/supabase';

interface invoicePropsType {
  title: string;
  gstin: string;
  bankingDetails: {
    bankName: string;
    accountNumber: string;
    ifsc: string;
    bankAddress: string;
  };
  fssai: string;
}

interface PDFGeneratorPropsType {
  invoiceData: Invoice;
  invoiceProps: invoicePropsType;
}

export const generateInvoicePDF = ({ invoiceData, invoiceProps }: PDFGeneratorPropsType) => {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 10;

  /* ================= HEADER ================= */

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(invoiceProps.title, pageWidth / 2, 18, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(office[0], pageWidth / 2, 24, { align: 'center' });
  doc.text(office[1], pageWidth / 2, 28, { align: 'center' });
  doc.text('PH. NO. - ' + officePhone, pageWidth / 2, 32, { align: 'center' });

  doc.line(margin, 36, pageWidth - margin, 36);

  doc.setFontSize(8);
  doc.text(`GSTIN: ${invoiceProps.gstin}`, margin, 41);
  doc.text(`FSSAI NO.: ${invoiceProps.fssai}`, margin, 45);
  doc.text('Email: adtraders112023@gmail.com', pageWidth - margin, 41, { align: 'right' });

  /* ================= CUSTOMER BOX ================= */

  const customer = [
    'TO: ' + invoiceData.customer_name,
    invoiceData.customer_address,
    invoiceData.customer_phone && 'Phone: ' + invoiceData.customer_phone,
    invoiceData.customer_gstin && 'GSTIN: ' + invoiceData.customer_gstin,
  ]
    .filter(Boolean)
    .join('\n');
  const details = [
    'INVOICE NO: ' + invoiceData.invoice_number,
    invoiceData.boxes && 'BOXES: ' + invoiceData.boxes,
    'DATE: ' + invoiceData.invoice_date.split('-').reverse().join('-'),
  ]
    .filter(Boolean)
    .join('\n\n');
  autoTable(doc, {
    startY: 48,
    margin: { left: margin, right: margin },
    theme: 'grid',
    body: [[customer, details]],
    styles: {
      cellWidth: 95,
      minCellHeight: 30,
      fontSize: 8,
      cellPadding: 3,
      lineColor: 0,
      textColor: 0,
    },
  });
  const productsY = afterTable(doc, 30) + 5;

  /* ================= TABLE ================= */

  const isSGST = invoiceData.tax_type === 'SGST_CGST';

  const headers = [
    [
      'S.NO',
      'PRODUCTS',
      'HSN',
      'QTY',
      'UNIT PRICE',
      'NET VALUE',
      'SGST+CGST (%)',
      'IGST (%)',
      'TAX AMOUNT',
    ],
  ];

  const rows = invoiceData.items.map((item, i) => [
    String(i + 1),
    item.product_name || '',
    item.hsn || '',
    String(item.quantity),
    item.unit_price.toFixed(2),
    item.net_value.toFixed(2),
    isSGST ? '5%' : '0%',
    !isSGST ? '5%' : '0%',
    item.tax_amount.toFixed(2),
  ]);

  // 🔹 Ensure minimum 10 rows
  while (rows.length < 10) {
    rows.push(['', '', '', '', '', '', '', '', '']);
  }

  autoTable(doc, {
    startY: productsY,
    margin: { left: margin, right: margin },
    head: headers,
    body: rows,
    columnStyles: {
      0: { cellWidth: 14 },
      1: { cellWidth: 'auto' },
      2: { cellWidth: 'auto' },
      3: { cellWidth: 12 },
      4: { cellWidth: 18 },
      5: { cellWidth: 18 },
      6: { cellWidth: 18 },
      7: { cellWidth: 14 },
      8: { cellWidth: 20 },
    },
    theme: 'grid',
    styles: {
      fontSize: 8,
      cellPadding: 3,
      lineColor: [0, 0, 0],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: false, // No color
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      halign: 'center',
    },
    didParseCell: (data) => {
      if (data.section === 'body') {
        data.cell.styles.fontStyle = 'bold'; // Bold products
      }
    },
  });

  const tableEndY = afterTable(doc, 56) + 10;

  /* ================= BANK DETAILS ================= */

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('BANK DETAILS', margin, tableEndY);
  doc.text(invoiceProps.bankingDetails.bankName, margin, tableEndY + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(invoiceProps.bankingDetails.accountNumber, margin, tableEndY + 11);
  doc.text(`IFSC: ${invoiceProps.bankingDetails.ifsc}`, margin, tableEndY + 16);
  doc.text(invoiceProps.bankingDetails.bankAddress, margin, tableEndY + 21);

  /* ================= ELEGANT TOTAL SECTION ================= */

  const totalsX = pageWidth - margin - 70;
  const lineSpacing = 7;

  doc.setFont('helvetica', 'bold');
  doc.text('SUB TOTAL', totalsX, tableEndY);
  doc.setFont('helvetica', 'normal');
  doc.text(invoiceData.sub_total.toFixed(2), pageWidth - margin, tableEndY, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.text(isSGST ? 'TOTAL TAX (SGST+CGST)' : 'TOTAL TAX (IGST)', totalsX, tableEndY + lineSpacing);
  doc.setFont('helvetica', 'normal');
  doc.text(invoiceData.total_tax.toFixed(2), pageWidth - margin, tableEndY + lineSpacing, {
    align: 'right',
  });

  // Separator line
  doc.line(totalsX, tableEndY + lineSpacing + 4, pageWidth - margin, tableEndY + lineSpacing + 4);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('GRAND TOTAL', totalsX, tableEndY + lineSpacing + 11);

  doc.setFontSize(11);
  doc.text(
    `Rs. ${invoiceData.grand_total.toLocaleString('en-IN', {
      minimumFractionDigits: 2,
    })}`,
    pageWidth - margin,
    tableEndY + lineSpacing + 11,
    { align: 'right' },
  );

  /* ================= SIGNATURE ================= */

  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.text('For ' + invoiceProps.title, pageWidth - margin - 50, tableEndY + 35);

  doc.setFont('helvetica', 'italic');
  doc.text('Authorised Signatory', pageWidth - margin - 50, tableEndY + 45);

  doc.save(`Invoice-${invoiceData.invoice_number}.pdf`);
};
