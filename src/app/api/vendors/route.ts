import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';
import { createVendor } from '@/lib/services/party.service';
import { logAudit } from '@/lib/accounting/audit';

const createSchema = z.object({
  name: z.string().min(1),
  phone: z.string().optional(),
  cnic: z.string().optional(),
  address: z.string().optional(),
  openingBalancePaisa: z.number().int().min(0).optional(),
  openingBalanceType: z.enum(['payable', 'advance']).optional(),
  notes: z.string().optional(),
});

const updateSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1).optional(),
  phone: z.string().optional(),
  cnic: z.string().optional(),
  address: z.string().optional(),
  notes: z.string().optional(),
  status: z.enum(['active', 'archived']).optional(),
});

export async function GET(req: NextRequest) {
  return withAuth(undefined, () => {
    const db = getDb();
    const { searchParams } = new URL(req.url);
    const search = (searchParams.get('search') || '').trim();
    const status = searchParams.get('status') || 'active';
    const page = Math.max(1, Number(searchParams.get('page') || 1));
    const pageSize = Math.min(200, Math.max(1, Number(searchParams.get('pageSize') || 50)));
    const offset = (page - 1) * pageSize;

    const where = [`v.status = ?`];
    const params: unknown[] = [status];

    if (search) {
      where.push(`(v.name LIKE ? OR v.phone LIKE ? OR v.code LIKE ? OR v.address LIKE ?)`);
      const q = `%${search}%`;
      params.push(q, q, q, q);
    }

    const whereSql = where.join(' AND ');
    const total = (
      db.prepare(`SELECT COUNT(*) as c FROM vendors v WHERE ${whereSql}`).get(...params) as { c: number }
    ).c;

    const rows = db
      .prepare(
        `SELECT v.*,
          COALESCE((SELECT SUM(p.grand_total_paisa) FROM purchases p WHERE p.vendor_id = v.id AND p.is_cancelled = 0), 0) as total_purchases_paisa,
          COALESCE((SELECT SUM(vt.debit_paisa) FROM vendor_transactions vt WHERE vt.vendor_id = v.id AND vt.tx_type = 'payment' AND vt.is_reversed = 0), 0) as total_paid_paisa,
          COALESCE((SELECT SUM(vt.credit_paisa - vt.debit_paisa) FROM vendor_transactions vt WHERE vt.vendor_id = v.id), 0) as balance_paisa
         FROM vendors v
         WHERE ${whereSql}
         ORDER BY v.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, pageSize, offset);

    return NextResponse.json({ rows, total, page, pageSize });
  });
}

export async function POST(req: NextRequest) {
  return withAuth('vendors.manage', async (user) => {
    const body = createSchema.parse(await req.json());
    const db = getDb();
    const vendor = createVendor(db, {
      ...body,
      userId: user.id,
      username: user.username,
    });
    return NextResponse.json({ vendor }, { status: 201 });
  });
}

export async function PATCH(req: NextRequest) {
  return withAuth('vendors.manage', async (user) => {
    const body = updateSchema.parse(await req.json());
    const db = getDb();
    const existing = db.prepare(`SELECT * FROM vendors WHERE id = ?`).get(body.id);
    if (!existing) return NextResponse.json({ error: 'Vendor not found' }, { status: 404 });

    db.prepare(
      `UPDATE vendors SET
        name = COALESCE(?, name),
        phone = COALESCE(?, phone),
        cnic = COALESCE(?, cnic),
        address = COALESCE(?, address),
        notes = COALESCE(?, notes),
        status = COALESCE(?, status),
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(body.name ?? null, body.phone ?? null, body.cnic ?? null, body.address ?? null, body.notes ?? null, body.status ?? null, body.id);

    logAudit(db, {
      userId: user.id,
      username: user.username,
      action: 'UPDATE',
      recordType: 'vendor',
      recordId: body.id,
      previousValue: existing,
      newValue: body,
    });

    const updated = db.prepare(`SELECT * FROM vendors WHERE id = ?`).get(body.id);
    return NextResponse.json({ vendor: updated });
  });
}
