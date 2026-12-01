import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';

const metaSchema = z.object({
  type: z.enum(['category', 'unit', 'expense_category', 'staff_type']),
  name: z.string().min(1),
  shortName: z.string().optional(),
  description: z.string().optional(),
});

export async function GET() {
  return withAuth(undefined, () => {
    const db = getDb();
    return NextResponse.json({
      categories: db.prepare(`SELECT * FROM item_categories ORDER BY name ASC`).all(),
      units: db.prepare(`SELECT * FROM units ORDER BY name ASC`).all(),
      expenseCategories: db.prepare(`SELECT * FROM expense_categories ORDER BY name ASC`).all(),
      staffTypes: db.prepare(`SELECT * FROM staff_types ORDER BY name ASC`).all(),
    });
  });
}

export async function POST(req: NextRequest) {
  return withAuth(undefined, async () => {
    const body = metaSchema.parse(await req.json());
    const db = getDb();
    if (body.type === 'category') {
      const r = db
        .prepare(`INSERT INTO item_categories (name, description) VALUES (?, ?)`)
        .run(body.name.trim(), body.description ?? '');
      return NextResponse.json({ id: Number(r.lastInsertRowid) }, { status: 201 });
    }
    if (body.type === 'unit') {
      const r = db
        .prepare(`INSERT INTO units (name, short_name) VALUES (?, ?)`)
        .run(body.name.trim(), body.shortName?.trim() || body.name.trim());
      return NextResponse.json({ id: Number(r.lastInsertRowid) }, { status: 201 });
    }
    if (body.type === 'expense_category') {
      const r = db.prepare(`INSERT INTO expense_categories (name) VALUES (?)`).run(body.name.trim());
      return NextResponse.json({ id: Number(r.lastInsertRowid) }, { status: 201 });
    }
    const r = db.prepare(`INSERT INTO staff_types (name) VALUES (?)`).run(body.name.trim());
    return NextResponse.json({ id: Number(r.lastInsertRowid) }, { status: 201 });
  });
}
