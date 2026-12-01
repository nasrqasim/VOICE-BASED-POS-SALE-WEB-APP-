import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';
import { createStaff, giveStaffAdvance } from '@/lib/services/staff.service';

const createStaffSchema = z.object({
  name: z.string().min(1),
  fatherName: z.string().optional(),
  cnic: z.string().optional(),
  phone: z.string().optional(),
  address: z.string().optional(),
  staffTypeId: z.number().int().positive().nullable().optional(),
  designation: z.string().min(1),
  monthlySalaryPaisa: z.number().int().min(0),
  joiningDate: z.string().min(10),
  dutyTiming: z.string().optional(),
  notes: z.string().optional(),
});

const advanceSchema = z.object({
  action: z.literal('advance'),
  staffId: z.number().int().positive(),
  txDate: z.string().min(10),
  amountPaisa: z.number().int().positive(),
  paymentMethod: z.enum(['cash', 'bank']),
  accountId: z.number().int().positive(),
  referenceNo: z.string().optional(),
  description: z.string().optional(),
});

export async function GET(req: NextRequest) {
  return withAuth('staff.manage', () => {
    const db = getDb();
    const { searchParams } = new URL(req.url);
    const staffId = searchParams.get('staffId');

    if (staffId) {
      const member = db.prepare(`SELECT * FROM staff WHERE id = ?`).get(Number(staffId));
      const ledger = db
        .prepare(`SELECT * FROM staff_salary_transactions WHERE staff_id = ? ORDER BY tx_date DESC, id DESC`)
        .all(Number(staffId));
      return NextResponse.json({ member, ledger });
    }

    const rows = db
      .prepare(
        `SELECT s.*,
          COALESCE((SELECT SUM(credit_paisa - debit_paisa) FROM staff_salary_transactions sst WHERE sst.staff_id = s.id), 0) as balance_paisa
         FROM staff s WHERE s.status != 'archived' ORDER BY s.id DESC`
      )
      .all();
    const staffTypes = db.prepare(`SELECT * FROM staff_types ORDER BY name ASC`).all();
    return NextResponse.json({ rows, staffTypes });
  });
}

export async function POST(req: NextRequest) {
  return withAuth('staff.manage', async (user) => {
    const raw = await req.json();
    const db = getDb();
    if (raw.action === 'advance') {
      const body = advanceSchema.parse(raw);
      const res = giveStaffAdvance(db, { ...body, userId: user.id, username: user.username });
      return NextResponse.json(res, { status: 201 });
    }
    const body = createStaffSchema.parse(raw);
    const member = createStaff(db, { ...body, userId: user.id, username: user.username });
    return NextResponse.json({ member }, { status: 201 });
  });
}
