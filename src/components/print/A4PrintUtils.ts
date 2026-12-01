'use client';

export function openA4TablePrintWindow(opts: {
  companyName: string;
  address?: string;
  phone?: string;
  title: string;
  subtitle?: string;
  headers: string[];
  rows: Array<Array<string | number>>;
  summaryLines?: Array<{ label: string; value: string }>;
}) {
  const win = window.open('', '_blank', 'width=900,height=750');
  if (!win) return;

  const ths = opts.headers.map((h) => `<th>${h}</th>`).join('');
  const trs = opts.rows
    .map(
      (r) =>
        `<tr>${r.map((c) => `<td>${String(c ?? '')}</td>`).join('')}</tr>`
    )
    .join('');

  const summaryHtml =
    opts.summaryLines && opts.summaryLines.length > 0
      ? `<div class="summary">${opts.summaryLines
          .map((s) => `<div class="sum-row"><span>${s.label}</span><strong>${s.value}</strong></div>`)
          .join('')}</div>`
      : '';

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${opts.title}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    body { font-family: Arial, sans-serif; font-size: 11px; color: #1E293B; margin: 0; }
    .header { display: flex; justify-content: space-between; border-bottom: 2px solid #14213D; padding-bottom: 8px; margin-bottom: 12px; }
    .company { font-size: 18px; font-weight: 700; color: #14213D; }
    .meta { font-size: 10px; color: #64748B; margin-top: 2px; }
    .title { font-size: 14px; font-weight: 700; color: #4F46E5; text-align: right; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; }
    th { background: #14213D; color: #fff; padding: 6px 8px; text-align: left; font-size: 10px; text-transform: uppercase; }
    td { padding: 5px 8px; border-bottom: 1px solid #E2E8F0; }
    tbody tr:nth-child(even) { background: #F8FAFC; }
    .summary { margin-top: 14px; margin-left: auto; width: 280px; border: 1px solid #CBD5E1; border-radius: 6px; padding: 8px 12px; }
    .sum-row { display: flex; justify-content: space-between; padding: 3px 0; font-size: 11px; }
    .footer { margin-top: 18px; border-top: 1px solid #E2E8F0; padding-top: 6px; font-size: 9px; color: #64748B; display: flex; justify-content: space-between; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="company">${opts.companyName}</div>
      ${opts.address ? `<div class="meta">${opts.address}</div>` : ''}
      ${opts.phone ? `<div class="meta">Tel: ${opts.phone}</div>` : ''}
    </div>
    <div>
      <div class="title">${opts.title}</div>
      ${opts.subtitle ? `<div class="meta" style="text-align:right;">${opts.subtitle}</div>` : ''}
      <div class="meta" style="text-align:right;">Printed: ${new Date().toLocaleString('en-PK')}</div>
    </div>
  </div>
  <table>
    <thead><tr>${ths}</tr></thead>
    <tbody>${trs}</tbody>
  </table>
  ${summaryHtml}
  <div class="footer">
    <span>${opts.companyName} — Official Business Document</span>
    <span>Total Records: ${opts.rows.length}</span>
  </div>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
}
