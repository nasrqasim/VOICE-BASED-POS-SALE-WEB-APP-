import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';
import { createSalesReturn } from '@/lib/services/sales.service';
import { todayISO } from '@/lib/utils/money';

const returnSchema = z.object({
  returnDate: z.string().optional(),
  items: z
    .array(
      z.object({
        itemId: z.number().int().positive(),
        quantityMilli: z.number().int().positive(),
        ratePaisa: z.number().int().min(0),
      })
    )
    .min(1),
  refundMethod: z.enum(['ledger', 'cash', 'bank']),
  accountId: z.number().int().positive().nullable().optional(),
  reason: z.string().min(1),
});

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withAuth('sales.cancel', async (user) => {
    const { id } = await context.params;
    const body = returnSchema.parse(await req.json());
    const db = getDb();
    const res = createSalesReturn(db, {
      saleId: Number(id),
      returnDate: body.returnDate || todayISO(),
      items: body.items,
      refundMethod: body.refundMethod,
      accountId: body.accountId,
      reason: body.reason,
      userId: user.id,
      username: user.username,
    });
    return NextResponse.json(res, { status: 201 });
  });
}
