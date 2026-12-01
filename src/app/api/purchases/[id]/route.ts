import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';
import { cancelPurchase, getPurchaseById } from '@/lib/services/purchases.service';
import { todayISO } from '@/lib/utils/money';

export async function GET(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withAuth('purchases.view', async () => {
    const { id } = await context.params;
    const db = getDb();
    const purchase = getPurchaseById(db, Number(id));
    if (!purchase) return NextResponse.json({ error: 'Purchase not found' }, { status: 404 });
    return NextResponse.json({ purchase });
  });
}

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withAuth('purchases.create', async (user) => {
    const { id } = await context.params;
    const body = z.object({ reason: z.string().min(1) }).parse(await req.json());
    const db = getDb();
    const res = cancelPurchase(db, {
      purchaseId: Number(id),
      cancelDate: todayISO(),
      reason: body.reason,
      userId: user.id,
      username: user.username,
    });
    return NextResponse.json(res);
  });
}
