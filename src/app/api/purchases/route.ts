import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';
import { createPurchase } from '@/lib/services/purchases.service';

const createPurchaseSchema = z.object({
  purchaseDate: z.string().min(10),
  vendorId: z.number().int().positive(),
  vendorInvoiceNo: z.string().optional(),
  items: z
    .array(
      z.object({
        itemId: z.number().int().positive(),
        quantityMilli: z.number().int().positive(),
        ratePaisa: z.number().int().min(0),
        discountPaisa: z.number().int().min(0).optional(),
      })
    )
    .min(1),
  discountPaisa: z.number().int().min(0).optional(),
  freightPaisa: z.number().int().min(0).optional(),
  otherChargesPaisa: z.number().int().min(0).optional(),
  payments: z
    .array(
      z.object({
        method: z.enum(['cash', 'bank', 'advance']),
        accountId: z.number().int().positive().nullable().optional(),
        amountPaisa: z.number().int().positive(),
        referenceNo: z.string().optional(),
        notes: z.string().optional(),
      })
    )
    .optional(),
  notes: z.string().optional(),
  idempotencyKey: z.string().optional(),
});

export async function GET(req: NextRequest) {
  return withAuth('purchases.view', () => {
    const db = getDb();
    const { searchParams } = new URL(req.url);
    const search = (searchParams.get('search') || '').trim();
    const startDate = searchParams.get('startDate') || '';
    const endDate = searchParams.get('endDate') || '';
    const vendorId = searchParams.get('vendorId');
    const page = Math.max(1, Number(searchParams.get('page') || 1));
    const pageSize = Math.min(500, Math.max(1, Number(searchParams.get('pageSize') || 50)));
    const offset = (page - 1) * pageSize;

    const where = [`1=1`];
    const params: unknown[] = [];
    if (search) {
      where.push(`(p.purchase_no LIKE ? OR v.name LIKE ? OR p.vendor_invoice_no LIKE ?)`);
      const q = `%${search}%`;
      params.push(q, q, q);
    }
    if (startDate) {
      where.push(`p.purchase_date >= ?`);
      params.push(startDate);
    }
    if (endDate) {
      where.push(`p.purchase_date <= ?`);
      params.push(endDate);
    }
    if (vendorId) {
      where.push(`p.vendor_id = ?`);
      params.push(Number(vendorId));
    }

    const whereSql = where.join(' AND ');
    const total = (
      db
        .prepare(`SELECT COUNT(*) as c FROM purchases p JOIN vendors v ON v.id = p.vendor_id WHERE ${whereSql}`)
        .get(...params) as { c: number }
    ).c;

    const rows = db
      .prepare(
        `SELECT p.*, v.name as vendor_name, v.phone as vendor_phone
         FROM purchases p
         JOIN vendors v ON v.id = p.vendor_id
         WHERE ${whereSql}
         ORDER BY p.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, pageSize, offset);

    return NextResponse.json({ rows, total, page, pageSize });
  });
}

export async function POST(req: NextRequest) {
  return withAuth('purchases.create', async (user) => {
    const body = createPurchaseSchema.parse(await req.json());
    const db = getDb();
    const purchase = createPurchase(db, {
      ...body,
      userId: user.id,
      username: user.username,
    });
    return NextResponse.json({ purchase }, { status: 201 });
  });
}
