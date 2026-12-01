import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';
import { createAccountTransfer } from '@/lib/services/finance.service';

const transferSchema = z.object({
  transferDate: z.string().min(10),
  fromType: z.enum(['cash', 'bank']),
  fromAccountId: z.number().int().positive(),
  toType: z.enum(['cash', 'bank']),
  toAccountId: z.number().int().positive(),
  amountPaisa: z.number().int().positive(),
  referenceNo: z.string().optional(),
  description: z.string().optional(),
});

export async function GET() {
  return withAuth('finance.manage', () => {
    const db = getDb();
    const rows = db.prepare(`SELECT * FROM account_transfers ORDER BY id DESC LIMIT 200`).all();
    return NextResponse.json({ rows });
  });
}

export async function POST(req: NextRequest) {
  return withAuth('finance.manage', async (user) => {
    const body = transferSchema.parse(await req.json());
    const db = getDb();
    const res = createAccountTransfer(db, {
      ...body,
      userId: user.id,
      username: user.username,
    });
    return NextResponse.json(res, { status: 201 });
  });
}
