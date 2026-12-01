import type Database from 'better-sqlite3';
import { ACCOUNT_CODES, postJournalEntry } from '@/lib/accounting/engine';
import { nextSequence } from '@/lib/accounting/sequences';
import { logAudit } from '@/lib/accounting/audit';
import { MILLI_PER_UNIT } from '@/lib/utils/money';

export interface CreateItemInput {
  name: string;
  categoryId?: number | null;
  unitId?: number | null;
  unitName?: string;
  description?: string;
  purchasePricePaisa: number;
  salePricePaisa: number;
  openingStockMilli?: number;
  lowStockLimitMilli?: number;
  barcode?: string;
  synonyms?: string;
  userId?: number | null;
  username?: string;
}

export function createItem(db: Database.Database, input: CreateItemInput) {
  const tx = db.transaction(() => {
    const sku = nextSequence(db, 'ITM', 'ITM', 4);
    let unitName = input.unitName || 'Piece';
    if (input.unitId) {
      const u = db.prepare(`SELECT name FROM units WHERE id = ?`).get(input.unitId) as { name: string } | undefined;
      if (u) unitName = u.name;
    }

    const openingMilli = Math.max(0, input.openingStockMilli ?? 0);
    const avgCost = input.purchasePricePaisa;

    const res = db
      .prepare(
        `INSERT INTO items (
          sku, name, category_id, unit_id, unit_name, description,
          purchase_price_paisa, sale_price_paisa, avg_cost_paisa,
          opening_stock_milli, current_stock_milli, low_stock_limit_milli,
          barcode, synonyms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        sku,
        input.name.trim(),
        input.categoryId ?? null,
        input.unitId ?? null,
        unitName,
        input.description ?? '',
        input.purchasePricePaisa,
        input.salePricePaisa,
        avgCost,
        openingMilli,
        openingMilli,
        input.lowStockLimitMilli ?? 5000,
        input.barcode ?? '',
        input.synonyms ?? ''
      );

    const itemId = Number(res.lastInsertRowid);

    if (openingMilli > 0) {
      const totalCostPaisa = Math.round((openingMilli * avgCost) / MILLI_PER_UNIT);
      const today = new Date().toISOString().slice(0, 10);
      db.prepare(
        `INSERT INTO stock_movements (
          item_id, movement_date, movement_type, quantity_milli,
          unit_cost_paisa, total_cost_paisa, stock_after_milli,
          reference_type, reference_id, reference_no, notes, created_by
        ) VALUES (?, ?, 'opening', ?, ?, ?, ?, 'item_opening', ?, ?, 'Opening Stock', ?)`
      ).run(itemId, today, openingMilli, avgCost, totalCostPaisa, openingMilli, itemId, sku, input.userId ?? null);

      if (totalCostPaisa > 0) {
        postJournalEntry(db, {
          entryDate: today,
          referenceType: 'item_opening',
          referenceId: itemId,
          referenceNo: sku,
          description: `Opening stock for ${input.name}`,
          createdBy: input.userId,
          lines: [
            { accountCode: ACCOUNT_CODES.INVENTORY, debitPaisa: totalCostPaisa },
            { accountCode: ACCOUNT_CODES.OPENING_EQUITY, creditPaisa: totalCostPaisa },
          ],
        });
      }
    }

    logAudit(db, {
      userId: input.userId,
      username: input.username,
      action: 'CREATE',
      recordType: 'item',
      recordId: itemId,
      referenceNo: sku,
      newValue: { name: input.name, sku, openingMilli, salePricePaisa: input.salePricePaisa },
    });

    return db.prepare(`SELECT * FROM items WHERE id = ?`).get(itemId);
  });

  return tx();
}

export function adjustStock(
  db: Database.Database,
  params: {
    itemId: number;
    adjustmentDate: string;
    adjustmentType: 'increase' | 'decrease' | 'damage';
    quantityMilli: number;
    reason: string;
    userId?: number | null;
    username?: string;
  }
) {
  if (params.quantityMilli <= 0) {
    throw new Error('Adjustment quantity must be greater than zero');
  }

  const tx = db.transaction(() => {
    const item = db.prepare(`SELECT * FROM items WHERE id = ?`).get(params.itemId) as
      | {
          id: number;
          name: string;
          current_stock_milli: number;
          avg_cost_paisa: number;
        }
      | undefined;

    if (!item) throw new Error('Item not found');

    const settings = db.prepare(`SELECT allow_negative_stock FROM company_settings WHERE id = 1`).get() as {
      allow_negative_stock: number;
    };

    const delta = params.adjustmentType === 'increase' ? params.quantityMilli : -params.quantityMilli;
    const newStock = item.current_stock_milli + delta;

    if (newStock < 0 && !settings?.allow_negative_stock) {
      throw new Error(`Insufficient stock for ${item.name}. Available: ${item.current_stock_milli / 1000}`);
    }

    const adjNo = nextSequence(db, 'ADJ', 'ADJ');
    const unitCost = item.avg_cost_paisa;
    const totalCostPaisa = Math.round((params.quantityMilli * unitCost) / MILLI_PER_UNIT);

    const adjRes = db
      .prepare(
        `INSERT INTO stock_adjustments (adjustment_no, item_id, adjustment_date, adjustment_type, quantity_milli, unit_cost_paisa, reason, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        adjNo,
        item.id,
        params.adjustmentDate,
        params.adjustmentType,
        params.quantityMilli,
        unitCost,
        params.reason,
        params.userId ?? null
      );

    const adjId = Number(adjRes.lastInsertRowid);
    const movType =
      params.adjustmentType === 'increase'
        ? 'adjustment_in'
        : params.adjustmentType === 'damage'
          ? 'damage'
          : 'adjustment_out';

    db.prepare(`UPDATE items SET current_stock_milli = ?, updated_at = datetime('now') WHERE id = ?`).run(
      newStock,
      item.id
    );

    db.prepare(
      `INSERT INTO stock_movements (
        item_id, movement_date, movement_type, quantity_milli,
        unit_cost_paisa, total_cost_paisa, stock_after_milli,
        reference_type, reference_id, reference_no, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'stock_adjustment', ?, ?, ?, ?)`
    ).run(
      item.id,
      params.adjustmentDate,
      movType,
      delta,
      unitCost,
      totalCostPaisa,
      newStock,
      adjId,
      adjNo,
      params.reason,
      params.userId ?? null
    );

    if (totalCostPaisa > 0) {
      if (params.adjustmentType === 'increase') {
        postJournalEntry(db, {
          entryDate: params.adjustmentDate,
          referenceType: 'stock_adjustment',
          referenceId: adjId,
          referenceNo: adjNo,
          description: `Stock increase (${item.name}): ${params.reason}`,
          createdBy: params.userId,
          lines: [
            { accountCode: ACCOUNT_CODES.INVENTORY, debitPaisa: totalCostPaisa },
            { accountCode: ACCOUNT_CODES.INVENTORY_SHRINKAGE, creditPaisa: totalCostPaisa },
          ],
        });
      } else {
        postJournalEntry(db, {
          entryDate: params.adjustmentDate,
          referenceType: 'stock_adjustment',
          referenceId: adjId,
          referenceNo: adjNo,
          description: `Stock ${params.adjustmentType} (${item.name}): ${params.reason}`,
          createdBy: params.userId,
          lines: [
            { accountCode: ACCOUNT_CODES.INVENTORY_SHRINKAGE, debitPaisa: totalCostPaisa },
            { accountCode: ACCOUNT_CODES.INVENTORY, creditPaisa: totalCostPaisa },
          ],
        });
      }
    }

    logAudit(db, {
      userId: params.userId,
      username: params.username,
      action: 'STOCK_ADJUSTMENT',
      recordType: 'item',
      recordId: item.id,
      referenceNo: adjNo,
      previousValue: { stockMilli: item.current_stock_milli },
      newValue: { stockMilli: newStock, type: params.adjustmentType, reason: params.reason },
    });

    return { adjustmentNo: adjNo, newStockMilli: newStock };
  });

  return tx();
}

/**
 * Helper used inside Sale / Purchase transactions to update stock and compute Weighted Average Cost.
 */
export function recordStockIn(
  db: Database.Database,
  params: {
    itemId: number;
    date: string;
    movementType: 'purchase' | 'sale_return' | 'reversal';
    quantityMilli: number;
    unitCostPaisa: number;
    referenceType: string;
    referenceId: number;
    referenceNo: string;
    partyName?: string;
    notes?: string;
    userId?: number | null;
  }
): number {
  const item = db
    .prepare(`SELECT id, name, current_stock_milli, avg_cost_paisa FROM items WHERE id = ?`)
    .get(params.itemId) as
    | { id: number; name: string; current_stock_milli: number; avg_cost_paisa: number }
    | undefined;

  if (!item) throw new Error(`Item #${params.itemId} not found`);

  const oldQty = Math.max(0, item.current_stock_milli);
  const oldVal = Math.round((oldQty * item.avg_cost_paisa) / MILLI_PER_UNIT);
  const inVal = Math.round((params.quantityMilli * params.unitCostPaisa) / MILLI_PER_UNIT);
  const newQty = item.current_stock_milli + params.quantityMilli;

  let newAvgCost = item.avg_cost_paisa;
  if (newQty > 0) {
    newAvgCost = Math.round(((oldVal + inVal) * MILLI_PER_UNIT) / newQty);
  } else if (params.unitCostPaisa > 0) {
    newAvgCost = params.unitCostPaisa;
  }

  db.prepare(
    `UPDATE items SET current_stock_milli = ?, avg_cost_paisa = ?, purchase_price_paisa = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(newQty, newAvgCost, params.movementType === 'purchase' ? params.unitCostPaisa : item.avg_cost_paisa, item.id);

  db.prepare(
    `INSERT INTO stock_movements (
      item_id, movement_date, movement_type, quantity_milli,
      unit_cost_paisa, total_cost_paisa, stock_after_milli,
      reference_type, reference_id, reference_no, party_name, notes, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    item.id,
    params.date,
    params.movementType,
    params.quantityMilli,
    params.unitCostPaisa,
    inVal,
    newQty,
    params.referenceType,
    params.referenceId,
    params.referenceNo,
    params.partyName ?? '',
    params.notes ?? '',
    params.userId ?? null
  );

  return inVal;
}

export function recordStockOut(
  db: Database.Database,
  params: {
    itemId: number;
    date: string;
    movementType: 'sale' | 'purchase_return' | 'reversal';
    quantityMilli: number;
    referenceType: string;
    referenceId: number;
    referenceNo: string;
    partyName?: string;
    notes?: string;
    userId?: number | null;
  }
): { unitCostPaisa: number; totalCostPaisa: number } {
  const item = db
    .prepare(`SELECT id, name, current_stock_milli, avg_cost_paisa FROM items WHERE id = ?`)
    .get(params.itemId) as
    | { id: number; name: string; current_stock_milli: number; avg_cost_paisa: number }
    | undefined;

  if (!item) throw new Error(`Item #${params.itemId} not found`);

  const settings = db.prepare(`SELECT allow_negative_stock FROM company_settings WHERE id = 1`).get() as {
    allow_negative_stock: number;
  };

  const newQty = item.current_stock_milli - params.quantityMilli;
  if (newQty < 0 && !settings?.allow_negative_stock && params.movementType !== 'reversal') {
    throw new Error(
      `Insufficient stock for "${item.name}". Available: ${item.current_stock_milli / 1000}, Requested: ${params.quantityMilli / 1000}`
    );
  }

  const unitCostPaisa = item.avg_cost_paisa;
  const totalCostPaisa = Math.round((params.quantityMilli * unitCostPaisa) / MILLI_PER_UNIT);

  db.prepare(`UPDATE items SET current_stock_milli = ?, updated_at = datetime('now') WHERE id = ?`).run(newQty, item.id);

  db.prepare(
    `INSERT INTO stock_movements (
      item_id, movement_date, movement_type, quantity_milli,
      unit_cost_paisa, total_cost_paisa, stock_after_milli,
      reference_type, reference_id, reference_no, party_name, notes, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    item.id,
    params.date,
    params.movementType,
    -params.quantityMilli,
    unitCostPaisa,
    totalCostPaisa,
    newQty,
    params.referenceType,
    params.referenceId,
    params.referenceNo,
    params.partyName ?? '',
    params.notes ?? '',
    params.userId ?? null
  );

  return { unitCostPaisa, totalCostPaisa };
}
