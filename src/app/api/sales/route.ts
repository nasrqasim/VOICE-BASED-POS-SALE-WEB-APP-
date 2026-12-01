import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';
import { createSale } from '@/lib/services/sales.service';

const createSaleSchema = z.object({
  saleDate: z.string().min(10),
  customerId: z.number().int().positive(),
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
  rentPaisa: z.number().int().min(0).optional(),
  dieselPaisa: z.number().int().min(0).optional(),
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
  deliveryStatus: z.enum(['pending', 'dispatched', 'delivered']).optional(),
  vehicleNo: z.string().optional(),
  vehicleType: z.string().optional(),
  driverName: z.string().optional(),
  notes: z.string().optional(),
  source: z.enum(['manual_pos', 'voice_pos']).optional(),
  idempotencyKey: z.string().optional(),
});

export async function GET(req: NextRequest) {
  return withAuth('sales.view', () => {
    const db = getDb();
    const { searchParams } = new URL(req.url);
    const search = (searchParams.get('search') || '').trim();
    const startDate = searchParams.get('startDate') || '';
    const endDate = searchParams.get('endDate') || '';
    const customerId = searchParams.get('customerId');
    const status = searchParams.get('status') || '';
    const page = Math.max(1, Number(searchParams.get('page') || 1));
    const pageSize = Math.min(500, Math.max(1, Number(searchParams.get('pageSize') || 50)));
    const offset = (page - 1) * pageSize;

    const where = [`1=1`];
    const params: unknown[] = [];
    if (search) {
      where.push(`(s.invoice_no LIKE ? OR c.name LIKE ? OR s.vehicle_no LIKE ?)`);
      const q = `%${search}%`;
      params.push(q, q, q);
    }
    if (startDate) {
      where.push(`s.sale_date >= ?`);
      params.push(startDate);
    }
    if (endDate) {
      where.push(`s.sale_date <= ?`);
      params.push(endDate);
    }
    if (customerId) {
      where.push(`s.customer_id = ?`);
      params.push(Number(customerId));
    }
    if (status) {
      where.push(`s.payment_status = ?`);
      params.push(status);
    }

    const whereSql = where.join(' AND ');
    const total = (
      db
        .prepare(`SELECT COUNT(*) as c FROM sales s JOIN customers c ON c.id = s.customer_id WHERE ${whereSql}`)
        .get(...params) as { c: number }
    ).c;

    const rows = db
      .prepare(
        `SELECT s.*, c.name as customer_name, c.phone as customer_phone
         FROM sales s
         JOIN customers c ON c.id = s.customer_id
         WHERE ${whereSql}
         ORDER BY s.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, pageSize, offset);

    return NextResponse.json({ rows, total, page, pageSize });
  });
}

export async function POST(req: NextRequest) {
  return withAuth('sales.create', async (user) => {
    const body = createSaleSchema.parse(await req.json());
    const db = getDb();
    const sale = createSale(db, {
      ...body,
      userId: user.id,
      username: user.username,
    });
    return NextResponse.json({ sale }, { status: 201 });
  });
}
