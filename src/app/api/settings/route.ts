import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb, getDbPath } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';
import { logAudit } from '@/lib/accounting/audit';

const settingsSchema = z.object({
  company_name: z.string().min(1).optional(),
  address: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().optional(),
  ntn: z.string().optional(),
  invoice_prefix: z.string().min(1).optional(),
  purchase_prefix: z.string().min(1).optional(),
  receipt_footer: z.string().optional(),
  paper_size: z.enum(['58mm', '80mm', 'A4']).optional(),
  print_logo: z.number().int().min(0).max(1).optional(),
  print_address: z.number().int().min(0).max(1).optional(),
  print_phone: z.number().int().min(0).max(1).optional(),
  allow_negative_stock: z.number().int().min(0).max(1).optional(),
  backup_frequency: z.string().optional(),
});

export async function GET() {
  return withAuth(undefined, () => {
    const db = getDb();
    const settings = db.prepare(`SELECT * FROM company_settings WHERE id = 1`).get();
    return NextResponse.json({ settings, dbPath: getDbPath() });
  });
}

export async function PATCH(req: NextRequest) {
  return withAuth('settings.manage', async (user) => {
    const body = settingsSchema.parse(await req.json());
    const db = getDb();
    const prev = db.prepare(`SELECT * FROM company_settings WHERE id = 1`).get();

    db.prepare(
      `UPDATE company_settings SET
        company_name = COALESCE(?, company_name),
        address = COALESCE(?, address),
        phone = COALESCE(?, phone),
        email = COALESCE(?, email),
        ntn = COALESCE(?, ntn),
        invoice_prefix = COALESCE(?, invoice_prefix),
        purchase_prefix = COALESCE(?, purchase_prefix),
        receipt_footer = COALESCE(?, receipt_footer),
        paper_size = COALESCE(?, paper_size),
        print_logo = COALESCE(?, print_logo),
        print_address = COALESCE(?, print_address),
        print_phone = COALESCE(?, print_phone),
        allow_negative_stock = COALESCE(?, allow_negative_stock),
        backup_frequency = COALESCE(?, backup_frequency),
        updated_at = datetime('now')
       WHERE id = 1`
    ).run(
      body.company_name ?? null,
      body.address ?? null,
      body.phone ?? null,
      body.email ?? null,
      body.ntn ?? null,
      body.invoice_prefix ?? null,
      body.purchase_prefix ?? null,
      body.receipt_footer ?? null,
      body.paper_size ?? null,
      body.print_logo ?? null,
      body.print_address ?? null,
      body.print_phone ?? null,
      body.allow_negative_stock ?? null,
      body.backup_frequency ?? null
    );

    logAudit(db, {
      userId: user.id,
      username: user.username,
      action: 'UPDATE',
      recordType: 'company_settings',
      recordId: 1,
      previousValue: prev,
      newValue: body,
    });

    const settings = db.prepare(`SELECT * FROM company_settings WHERE id = 1`).get();
    return NextResponse.json({ settings });
  });
}
