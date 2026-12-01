import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';
import { adjustStock } from '@/lib/services/inventory.service';

const adjustSchema = z.object({
  itemId: z.number().int().positive(),
  adjustmentDate: z.string().min(10),
  adjustmentType: z.enum(['increase', 'decrease', 'damage']),
  quantityMilli: z.number().int().positive(),
  reason: z.string().min(1),
});

export async function POST(req: NextRequest) {
  return withAuth('inventory.manage', async (user) => {
    const body = adjustSchema.parse(await req.json());
    const db = getDb();
    const res = adjustStock(db, {
      ...body,
      userId: user.id,
      username: user.username,
    });
    return NextResponse.json(res, { status: 201 });
  });
}
