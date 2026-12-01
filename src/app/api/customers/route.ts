import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';
import { createCustomer } from '@/lib/services/party.service';
import { logAudit } from '@/lib/accounting/audit';

const createSchema = z.object({
  name: z.string().min(1),
  phone: z.string().optional(),
  cnic: z.string().optional(),
  address: z.string().optional(),
  openingBalancePaisa: z.number().int().min(0).optional(),
  openingBalanceType: z.enum(['due', 'advance']).optional(),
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

    const where = [`c.status = ?`];
    const params: unknown[] = [status];

    if (search) {
      where.push(`(c.name LIKE ? OR c.phone LIKE ? OR c.code LIKE ? OR c.address LIKE ?)`);
      const q = `%${search}%`;
      params.push(q, q, q, q);
    }

    const whereSql = where.join(' AND ');
    const total = (
      db.prepare(`SELECT COUNT(*) as c FROM customers c WHERE ${whereSql}`).get(...params) as { c: number }
    ).c;

    const rows = db
      .prepare(
        `SELECT c.*,
          COALESCE((SELECT SUM(s.grand_total_paisa) FROM sales s WHERE s.customer_id = c.id AND s.is_cancelled = 0), 0) as total_sales_paisa,
          COALESCE((SELECT SUM(ct.credit_paisa) FROM customer_transactions ct WHERE ct.customer_id = c.id AND ct.tx_type = 'receipt' AND ct.is_reversed = 0), 0) as total_paid_paisa,
          COALESCE((SELECT SUM(ct.debit_paisa - ct.credit_paisa) FROM customer_transactions ct WHERE ct.customer_id = c.id), 0) as balance_paisa
         FROM customers c
         WHERE ${whereSql}
         ORDER BY c.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, pageSize, offset);

    return NextResponse.json({ rows, total, page, pageSize });
  });
}

export async function POST(req: NextRequest) {
  return withAuth('customers.manage', async (user) => {
    const body = createSchema.parse(await req.json());
    const db = getDb();
    const customer = createCustomer(db, {
      ...body,
      userId: user.id,
      username: user.username,
    });
    return NextResponse.json({ customer }, { status: 201 });
  });
}

export async function PATCH(req: NextRequest) {
  return withAuth('customers.manage', async (user) => {
    const body = updateSchema.parse(await req.json());
    const db = getDb();
    const existing = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(body.id);
    if (!existing) return NextResponse.json({ error: 'Customer not found' }, { status: 404 });

    db.prepare(
      `UPDATE customers SET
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
      recordType: 'customer',
      recordId: body.id,
      previousValue: existing,
      newValue: body,
    });

    const updated = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(body.id);
    return NextResponse.json({ customer: updated });
  });
}
