import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withAuth(undefined, async () => {
    const { id } = await context.params;
    const itemId = Number(id);
    const db = getDb();

    const item = db
      .prepare(`SELECT i.*, ic.name as category_name FROM items i LEFT JOIN item_categories ic ON ic.id = i.category_id WHERE i.id = ?`)
      .get(itemId);
    if (!item) return NextResponse.json({ error: 'Item not found' }, { status: 404 });

    const { searchParams } = new URL(req.url);
    const startDate = searchParams.get('startDate') || '';
    const endDate = searchParams.get('endDate') || '';

    const where = [`item_id = ?`];
    const params: unknown[] = [itemId];
    if (startDate) {
      where.push(`movement_date >= ?`);
      params.push(startDate);
    }
    if (endDate) {
      where.push(`movement_date <= ?`);
      params.push(endDate);
    }

    const movements = db
      .prepare(`SELECT * FROM stock_movements WHERE ${where.join(' AND ')} ORDER BY movement_date DESC, id DESC`)
      .all(...params);

    return NextResponse.json({ item, movements });
  });
}
