'use client';

import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

export interface ExportTableOptions {
  title: string;
  subtitle?: string;
  companyName?: string;
  headers: string[];
  rows: Array<Array<string | number>>;
  fileName: string;
  orientation?: 'portrait' | 'landscape';
}

export function exportTableToPDF(opts: ExportTableOptions) {
  const doc = new jsPDF({ orientation: opts.orientation || 'portrait', unit: 'mm', format: 'a4' });

  doc.setFontSize(14);
  doc.setTextColor(20, 33, 61);
  doc.text(opts.companyName || 'Business ERP', 14, 14);

  doc.setFontSize(11);
  doc.setTextColor(79, 70, 229);
  doc.text(opts.title, 14, 21);

  if (opts.subtitle) {
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(opts.subtitle, 14, 26);
  }

  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(`Printed: ${new Date().toLocaleString('en-PK')}`, 14, opts.subtitle ? 31 : 26);

  autoTable(doc, {
    startY: opts.subtitle ? 35 : 30,
    head: [opts.headers],
    body: opts.rows.map((r) => r.map((c) => String(c ?? ''))),
    styles: { fontSize: 8, cellPadding: 2 },
    headStyles: { fillColor: [20, 33, 61], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    margin: { left: 14, right: 14 },
  });

  doc.save(opts.fileName.endsWith('.pdf') ? opts.fileName : `${opts.fileName}.pdf`);
}

export async function exportTableToExcel(opts: ExportTableOptions) {
  const res = await fetch('/api/export/excel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: opts.title,
      subtitle: opts.subtitle,
      headers: opts.headers,
      rows: opts.rows,
      fileName: opts.fileName.endsWith('.xlsx') ? opts.fileName : `${opts.fileName}.xlsx`,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Excel export failed');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = opts.fileName.endsWith('.xlsx') ? opts.fileName : `${opts.fileName}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Generates a crisp local PNG image for an invoice or ledger summary using HTML5 Canvas.
 */
export function generateDocumentPNG(opts: {
  companyName: string;
  companyPhone?: string;
  title: string;
  lines: Array<{ label: string; value: string; bold?: boolean }>;
  items?: Array<{ name: string; qty: string; rate: string; total: string }>;
  footer?: string;
  fileName: string;
}) {
  const width = 760;
  const lineHeight = 28;
  const itemRows = opts.items?.length ?? 0;
  const height = 180 + opts.lines.length * lineHeight + (itemRows > 0 ? 50 + itemRows * 26 : 0) + 70;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // White background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Header bar
  ctx.fillStyle = '#14213D';
  ctx.fillRect(0, 0, width, 90);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 24px Inter, sans-serif';
  ctx.fillText(opts.companyName, 28, 40);

  ctx.font = '14px Inter, sans-serif';
  ctx.fillStyle = '#CBD5E1';
  ctx.fillText(opts.title + (opts.companyPhone ? `  |  Tel: ${opts.companyPhone}` : ''), 28, 68);

  let y = 125;

  // Key-value lines
  for (const row of opts.lines) {
    ctx.font = row.bold ? 'bold 16px Inter, sans-serif' : '15px Inter, sans-serif';
    ctx.fillStyle = '#64748B';
    ctx.fillText(row.label, 28, y);
    ctx.fillStyle = '#0F172A';
    const textWidth = ctx.measureText(row.value).width;
    ctx.fillText(row.value, width - 28 - textWidth, y);
    y += lineHeight;
  }

  // Optional items table
  if (opts.items && opts.items.length > 0) {
    y += 10;
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(28, y - 20, width - 56, 28);
    ctx.fillStyle = '#14213D';
    ctx.font = 'bold 13px Inter, sans-serif';
    ctx.fillText('ITEM', 36, y);
    ctx.fillText('QTY', 360, y);
    ctx.fillText('RATE', 480, y);
    ctx.fillText('TOTAL', 620, y);
    y += 28;

    ctx.font = '13px Inter, sans-serif';
    for (const it of opts.items) {
      ctx.fillStyle = '#1E293B';
      ctx.fillText(it.name.slice(0, 32), 36, y);
      ctx.fillText(it.qty, 360, y);
      ctx.fillText(it.rate, 480, y);
      ctx.fillText(it.total, 620, y);
      y += 26;
    }
  }

  // Footer
  ctx.strokeStyle = '#E2E8F0';
  ctx.beginPath();
  ctx.moveTo(28, height - 48);
  ctx.lineTo(width - 28, height - 48);
  ctx.stroke();

  ctx.fillStyle = '#64748B';
  ctx.font = '12px Inter, sans-serif';
  ctx.fillText(opts.footer || 'Generated locally by Business ERP', 28, height - 22);

  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = opts.fileName.endsWith('.png') ? opts.fileName : `${opts.fileName}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, 'image/png');
}
