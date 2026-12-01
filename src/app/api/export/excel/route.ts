import { NextRequest, NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';
import { fromPaisa } from '@/lib/utils/money';

export async function POST(req: NextRequest) {
  return withAuth('reports.view', async () => {
    const body = await req.json();
    const {
      title = 'Report',
      subtitle = '',
      headers = [],
      rows = [],
      fileName = 'export.xlsx',
    }: {
      title?: string;
      subtitle?: string;
      headers: string[];
      rows: Array<Array<string | number>>;
      fileName?: string;
    } = body;

    const db = getDb();
    const company = db.prepare(`SELECT company_name, address, phone FROM company_settings WHERE id = 1`).get() as
      | { company_name: string; address: string; phone: string }
      | undefined;

    const workbook = new ExcelJS.Workbook();
    workbook.creator = company?.company_name || 'Business ERP';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet(title.slice(0, 31));

    // Company Header
    sheet.addRow([company?.company_name || 'Business ERP']).font = { bold: true, size: 14 };
    sheet.addRow([title]).font = { bold: true, size: 12 };
    if (subtitle) sheet.addRow([subtitle]).font = { size: 10, italic: true };
    sheet.addRow([`Generated: ${new Date().toLocaleString('en-PK')}`]).font = { size: 9 };
    sheet.addRow([]);

    // Table Headers
    const headerRow = sheet.addRow(headers);
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF14213D' } };
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
    });

    // Data Rows
    for (const r of rows) {
      sheet.addRow(r);
    }

    // Auto column widths
    sheet.columns.forEach((col) => {
      let maxLen = 12;
      col.eachCell?.({ includeEmpty: false }, (cell) => {
        const len = String(cell.value ?? '').length;
        if (len > maxLen) maxLen = len;
      });
      col.width = Math.min(45, maxLen + 4);
    });

    const buffer = await workbook.xlsx.writeBuffer();
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');

    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${safeName}"`,
      },
    });
  });
}

// Unused import guard for fromPaisa if needed later
void fromPaisa;
