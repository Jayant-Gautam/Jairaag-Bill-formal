import type jsPDF from 'jspdf';

export const office = ['B 124, APEX GREEN APARTMENT', 'SEC - 8, GT ROAD, SONEPAT - 131001 (HR)'];
export const officePhone = '8708698580';

export function afterTable(doc: jsPDF, space: number) {
  const y = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  if (y + space > doc.internal.pageSize.height - 10) {
    doc.addPage();
    return 10;
  }
  return y;
}
