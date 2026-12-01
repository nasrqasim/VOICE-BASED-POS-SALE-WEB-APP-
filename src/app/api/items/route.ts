import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';
import { createItem } from '@/lib/services/inventory.service';
import { logAudit } from '@/lib/accounting/audit';

const createSchema = z.object({
  name: z.string().min(1),
  categoryId: z.number().int().positive().nullable().optional(),
  unitId: z.number().int().positive().nullable().optional(),
  unitName: z.string().optional(),
  description: z.string().optional(),
  purchasePricePaisa: z.number().int().min(0),
  salePricePaisa: z.number().int().min(0),
  openingStockMilli: z.number().int().min(0).optional(),
  lowStockLimitMilli: z.number().int().min(0).optional(),
  barcode: z.string().optional(),
  synonyms: z.string().optional(),
});

const updateSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1).optional(),
  categoryId: z.number().int().positive().nullable().optional(),
  unitId: z.number().int().positive().nullable().optional(),
  unitName: z.string().optional(),
  description: z.string().optional(),
  purchasePricePaisa: z.number().int().min(0).optional(),
  salePricePaisa: z.number().int().min(0).optional(),
  lowStockLimitMilli: z.number().int().min(0).optional(),
  barcode: z.string().optional(),
  synonyms: z.string().optional(),
  status: z.enum(['active', 'archived']).optional(),
});

export async function GET(req: NextRequest) {
  return withAuth(undefined, () => {
    const db = getDb();
    const { searchParams } = new URL(req.url);
    const search = (searchParams.get('search') || '').trim();
    const categoryId = searchParams.get('categoryId');
    const lowStockOnly = searchParams.get('lowStock') === '1';
    const status = searchParams.get('status') || 'active';

    const where = [`i.status = ?`];
    const params: unknown[] = [status];

    if (search) {
      where.push(`(i.name LIKE ? OR i.sku LIKE ? OR i.barcode LIKE ? OR i.synonyms LIKE ?)`);
      const q = `%${search}%`;
      params.push(q, q, q, q);
    }
    if (categoryId) {
      where.push(`i.category_id = ?`);
      params.push(Number(categoryId));
    }
    if (lowStockOnly) {
      where.push(`i.current_stock_milli <= i.low_stock_limit_milli`);
    }

    const rows = db
      .prepare(
        `SELECT i.*, ic.name as category_name
         FROM items i
         LEFT JOIN item_categories ic ON ic.id = i.category_id
         WHERE ${where.join(' AND ')}
         ORDER BY i.name ASC`
      )
      .all(...params);

    const categories = db.prepare(`SELECT * FROM item_categories ORDER BY name ASC`).all();
    const units = db.prepare(`SELECT * FROM units ORDER BY name ASC`).all();

    return NextResponse.json({ rows, categories, units });
  });
}

export async function POST(req: NextRequest) {
  return withAuth('inventory.manage', async (user) => {
    const body = createSchema.parse(await req.json());
    const db = getDb();
    const item = createItem(db, {
      ...body,
      userId: user.id,
      username: user.username,
    });
    return NextResponse.json({ item }, { status: 201 });
  });
}

export async function PATCH(req: NextRequest) {
  return withAuth('inventory.manage', async (user) => {
    const body = updateSchema.parse(await req.json());
    const db = getDb();
    const existing = db.prepare(`SELECT * FROM items WHERE id = ?`).get(body.id);
    if (!existing) return NextResponse.json({ error: 'Item not found' }, { status: 404 });

    db.prepare(
      `UPDATE items SET
        name = COALESCE(?, name),
        category_id = COALESCE(?, category_id),
        unit_id = COALESCE(?, unit_id),
        unit_name = COALESCE(?, unit_name),
        description = COALESCE(?, description),
        purchase_price_paisa = COALESCE(?, purchase_price_paisa),
        sale_price_paisa = COALESCE(?, sale_price_paisa),
        low_stock_limit_milli = COALESCE(?, low_stock_limit_milli),
        barcode = COALESCE(?, barcode),
        synonyms = COALESCE(?, synonyms),
        status = COALESCE(?, status),
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      body.name ?? null,
      body.categoryId !== undefined ? body.categoryId : null,
      body.unitId !== undefined ? body.unitId : null,
      body.unitName ?? null,
      body.description ?? null,
      body.purchasePricePaisa ?? null,
      body.salePricePaisa ?? null,
      body.lowStockLimitMilli ?? null,
      body.barcode ?? null,
      body.synonyms ?? null,
      body.status ?? null,
      body.id
    );

    logAudit(db, {
      userId: user.id,
      username: user.username,
      action: 'UPDATE',
      recordType: 'item',
      recordId: body.id,
      previousValue: existing,
      newValue: body,
    });

    const updated = db.prepare(`SELECT * FROM items WHERE id = ?`).get(body.id);
    return NextResponse.json({ item: updated });
  });
}
