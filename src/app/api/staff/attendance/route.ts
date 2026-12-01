import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';
import { markAttendance } from '@/lib/services/staff.service';

const attSchema = z.object({
  staffId: z.number().int().positive(),
  attendanceDate: z.string().min(10),
  status: z.enum(['present', 'absent', 'half_day', 'leave', 'holiday']),
  notes: z.string().optional(),
  allowOverwrite: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  return withAuth('staff.manage', () => {
    const db = getDb();
    const { searchParams } = new URL(req.url);
    const date = searchParams.get('date') || '';
    const month = searchParams.get('month') || '';
    const staffId = searchParams.get('staffId');

    const where = [`1=1`];
    const params: unknown[] = [];
    if (date) { where.push(`sa.attendance_date = ?`); params.push(date); }
    if (month) { where.push(`strftime('%Y-%m', sa.attendance_date) = ?`); params.push(month); }
    if (staffId) { where.push(`sa.staff_id = ?`); params.push(Number(staffId)); }

    const rows = db
      .prepare(
        `SELECT sa.*, s.name as staff_name, s.designation
         FROM staff_attendance sa
         JOIN staff s ON s.id = sa.staff_id
         WHERE ${where.join(' AND ')}
         ORDER BY sa.attendance_date DESC, s.name ASC`
      )
      .all(...params);

    return NextResponse.json({ rows });
  });
}

export async function POST(req: NextRequest) {
  return withAuth('staff.manage', async (user) => {
    const body = attSchema.parse(await req.json());
    const db = getDb();
    const id = markAttendance(db, { ...body, userId: user.id, username: user.username });
    return NextResponse.json({ id }, { status: 201 });
  });
}
