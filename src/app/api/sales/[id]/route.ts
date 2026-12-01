import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';
import { cancelSale, getSaleById } from '@/lib/services/sales.service';
import { getCustomerBalancePaisa } from '@/lib/services/party.service';
import { todayISO } from '@/lib/utils/money';

export async function GET(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withAuth('sales.view', async () => {
    const { id } = await context.params;
    const db = getDb();
    const sale = getSaleById(db, Number(id)) as Record<string, unknown> | null;
    if (!sale) return NextResponse.json({ error: 'Sale not found' }, { status: 404 });

    const customerBalancePaisa = getCustomerBalancePaisa(db, Number(sale.customer_id));
    const company = db.prepare(`SELECT * FROM company_settings WHERE id = 1`).get();
    return NextResponse.json({ sale, customerBalancePaisa, company });
  });
}

const cancelSchema = z.object({
  reason: z.string().min(1),
});

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withAuth('sales.cancel', async (user) => {
    const { id } = await context.params;
    const body = cancelSchema.parse(await req.json());
    const db = getDb();
    const res = cancelSale(db, {
      saleId: Number(id),
      cancelDate: todayISO(),
      reason: body.reason,
      userId: user.id,
      username: user.username,
    });
    return NextResponse.json(res);
  });
}
