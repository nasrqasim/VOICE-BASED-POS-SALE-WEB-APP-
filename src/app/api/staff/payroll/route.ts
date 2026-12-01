import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';
import { generateAndPayPayroll } from '@/lib/services/staff.service';

const payrollSchema = z.object({
  staffId: z.number().int().positive(),
  month: z.number().int().min(1).max(12),
  year: z.number().int().min(2000).max(2100),
  payDate: z.string().min(10),
  daysWorked: z.number().min(0).max(31).optional(),
  attendanceDeductionPaisa: z.number().int().min(0).optional(),
  advanceDeductionPaisa: z.number().int().min(0).optional(),
  otherDeductionPaisa: z.number().int().min(0).optional(),
  bonusPaisa: z.number().int().min(0).optional(),
  paidPaisa: z.number().int().min(0),
  paymentMethod: z.enum(['cash', 'bank']),
  accountId: z.number().int().positive(),
  notes: z.string().optional(),
});

export async function GET(req: NextRequest) {
  return withAuth('staff.manage', () => {
    const db = getDb();
    const { searchParams } = new URL(req.url);
    const periodKey = searchParams.get('periodKey') || '';

    const where = periodKey ? `WHERE pp.period_key = ?` : '';
    const params = periodKey ? [periodKey] : [];

    const rows = db
      .prepare(
        `SELECT pr.*, pp.period_key, s.name as staff_name, s.designation
         FROM payroll_records pr
         JOIN payroll_periods pp ON pp.id = pr.payroll_period_id
         JOIN staff s ON s.id = pr.staff_id
         ${where}
         ORDER BY pr.id DESC`
      )
      .all(...params);

    return NextResponse.json({ rows });
  });
}

export async function POST(req: NextRequest) {
  return withAuth('staff.manage', async (user) => {
    const body = payrollSchema.parse(await req.json());
    const db = getDb();
    const res = generateAndPayPayroll(db, { ...body, userId: user.id, username: user.username });
    return NextResponse.json(res, { status: 201 });
  });
}
