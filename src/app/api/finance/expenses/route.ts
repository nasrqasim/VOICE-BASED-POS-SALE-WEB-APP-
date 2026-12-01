import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';
import { createExpense } from '@/lib/services/finance.service';

const expenseSchema = z.object({
  categoryId: z.number().int().positive(),
  expenseDate: z.string().min(10),
  amountPaisa: z.number().int().positive(),
  paymentMethod: z.enum(['cash', 'bank']),
  accountId: z.number().int().positive(),
  referenceNo: z.string().optional(),
  description: z.string().optional(),
});

export async function GET(req: NextRequest) {
  return withAuth('finance.manage', () => {
    const db = getDb();
    const { searchParams } = new URL(req.url);
    const startDate = searchParams.get('startDate') || '';
    const endDate = searchParams.get('endDate') || '';
    const categoryId = searchParams.get('categoryId');

    const where = [`e.is_reversed = 0`];
    const params: unknown[] = [];
    if (startDate) { where.push(`e.expense_date >= ?`); params.push(startDate); }
    if (endDate) { where.push(`e.expense_date <= ?`); params.push(endDate); }
    if (categoryId) { where.push(`e.category_id = ?`); params.push(Number(categoryId)); }

    const rows = db
      .prepare(`SELECT e.* FROM expenses e WHERE ${where.join(' AND ')} ORDER BY e.expense_date DESC, e.id DESC LIMIT 500`)
      .all(...params);
    const categories = db.prepare(`SELECT * FROM expense_categories ORDER BY name ASC`).all();

    return NextResponse.json({ rows, categories });
  });
}

export async function POST(req: NextRequest) {
  return withAuth('finance.manage', async (user) => {
    const body = expenseSchema.parse(await req.json());
    const db = getDb();
    const res = createExpense(db, {
      ...body,
      userId: user.id,
      username: user.username,
    });
    return NextResponse.json(res, { status: 201 });
  });
}
