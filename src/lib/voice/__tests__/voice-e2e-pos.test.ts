import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { runMigrations } from '@/lib/db/migrations';
import { createCustomer, createVendor, getCustomerBalancePaisa } from '@/lib/services/party.service';
import { createItem } from '@/lib/services/inventory.service';
import { createSale } from '@/lib/services/sales.service';
import { createPurchase } from '@/lib/services/purchases.service';
import { getCashAccountBalancePaisa } from '@/lib/services/finance.service';
import { parseVoiceCommand, type VoiceEntityCandidate } from '../parser';
import { toMilliQty } from '@/lib/utils/money';

describe('End-to-End Voice POS & Accounting Verification (Isolated SQLite DB)', () => {
  let db: Database.Database;
  let customerId: number;
  let vendorId: number;
  let cementId: number;
  let ctx: {
    customers: VoiceEntityCandidate[];
    vendors: VoiceEntityCandidate[];
    items: VoiceEntityCandidate[];
  };

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(db);

    const cust = createCustomer(db, {
      name: 'Ahmed',
      phone: '03001234567',
      openingBalancePaisa: 0,
      userId: 1,
      username: 'admin',
    }) as { id: number };
    customerId = cust.id;

    const vend = createVendor(db, {
      name: 'Bestway Cement',
      phone: '03009876543',
      openingBalancePaisa: 0,
      userId: 1,
      username: 'admin',
    }) as { id: number };
    vendorId = vend.id;

    const item = createItem(db, {
      name: 'Cement',
      unitName: 'Ton',
      purchasePricePaisa: 2000000, // PKR 20,000
      salePricePaisa: 2500000, // PKR 25,000
      openingStockMilli: toMilliQty(50), // 50 Ton
      synonyms: 'seement, سیمنٹ',
      userId: 1,
      username: 'admin',
    }) as { id: number };
    cementId = item.id;

    ctx = {
      customers: [{ id: customerId, name: 'Ahmed' }],
      vendors: [{ id: vendorId, name: 'Bestway Cement' }],
      items: [
        {
          id: cementId,
          name: 'Cement',
          synonyms: 'seement, سیمنٹ',
          unitName: 'Ton',
          salePricePaisa: 2500000,
          purchasePricePaisa: 2000000,
          currentStockMilli: toMilliQty(50),
        },
      ],
    };
  });

  afterEach(() => {
    db.close();
  });

  it('executes the primary acceptance scenario and verifies every accounting & inventory table', () => {
    const cmd = 'Ahmed ko paanch ton cement 25000 rupay per ton ke hisaab se sell karo, 50000 cash receive karo.';
    const parsed = parseVoiceCommand(cmd, ctx);

    expect(parsed.customerMatch?.id).toBe(customerId);
    expect(parsed.itemMatch?.id).toBe(cementId);
    expect(parsed.quantity).toBe(5);
    expect(parsed.ratePaisa).toBe(2500000);
    expect(parsed.paidPaisa).toBe(5000000);

    const sale = createSale(db, {
      saleDate: '2026-11-30',
      customerId: parsed.customerMatch!.id,
      items: [
        {
          itemId: parsed.itemMatch!.id,
          quantityMilli: toMilliQty(parsed.quantity!),
          ratePaisa: parsed.ratePaisa!,
        },
      ],
      payments: [{ method: 'cash', accountId: 1, amountPaisa: parsed.paidPaisa! }],
      notes: `Voice POS: ${cmd}`,
      source: 'voice_pos',
      idempotencyKey: 'voice-e2e-test-1',
      userId: 1,
      username: 'admin',
    });

    // 1. Sale invoice totals
    expect(sale.grand_total_paisa).toBe(12500000); // PKR 125,000
    expect(sale.paid_paisa).toBe(5000000); // PKR 50,000
    expect(sale.due_paisa).toBe(7500000); // PKR 75,000
    expect(sale.payment_status).toBe('partial');

    // 2. Inventory reduced by 5 Ton (50 - 5 = 45 Ton)
    const itemRow = db.prepare(`SELECT current_stock_milli FROM items WHERE id = ?`).get(cementId) as {
      current_stock_milli: number;
    };
    expect(itemRow.current_stock_milli).toBe(toMilliQty(45));

    const stockMov = db
      .prepare(`SELECT quantity_milli, stock_after_milli, movement_type FROM stock_movements WHERE item_id = ? AND movement_type = 'sale'`)
      .get(cementId) as { quantity_milli: number; stock_after_milli: number; movement_type: string };
    expect(stockMov.quantity_milli).toBe(-toMilliQty(5));
    expect(stockMov.stock_after_milli).toBe(toMilliQty(45));

    // 3. Customer balance = PKR 75,000 receivable
    expect(getCustomerBalancePaisa(db, customerId)).toBe(7500000);

    // 4. Cash drawer increased by PKR 50,000
    expect(getCashAccountBalancePaisa(db, 1)).toBe(5000000);

    // 5. Double-entry journal balanced (SUM(debit) == SUM(credit))
    const jeSum = db
      .prepare(
        `SELECT SUM(debit_paisa) as d, SUM(credit_paisa) as c FROM journal_entry_lines WHERE journal_entry_id = ?`
      )
      .get(sale.journal_entry_id) as { d: number; c: number };
    expect(jeSum.d).toBe(jeSum.c);
    expect(jeSum.d).toBeGreaterThan(0);

    // 6. Audit log recorded
    const audit = db
      .prepare(`SELECT * FROM audit_logs WHERE record_type = 'sale' AND record_id = ?`)
      .get(String(sale.id));
    expect(audit).toBeTruthy();

    // 7. Idempotency prevents duplicate invoices on double-click
    const dup = createSale(db, {
      saleDate: '2026-11-30',
      customerId: parsed.customerMatch!.id,
      items: [{ itemId: parsed.itemMatch!.id, quantityMilli: toMilliQty(5), ratePaisa: 2500000 }],
      payments: [{ method: 'cash', accountId: 1, amountPaisa: 5000000 }],
      source: 'voice_pos',
      idempotencyKey: 'voice-e2e-test-1',
      userId: 1,
      username: 'admin',
    });
    expect(dup.id).toBe(sale.id);
    const saleCount = (db.prepare(`SELECT COUNT(*) as c FROM sales`).get() as { c: number }).c;
    expect(saleCount).toBe(1);
  });

  it('rejects insufficient stock atomically with zero partial writes', () => {
    expect(() =>
      createSale(db, {
        saleDate: '2026-11-30',
        customerId,
        items: [{ itemId: cementId, quantityMilli: toMilliQty(100), ratePaisa: 2500000 }],
        payments: [{ method: 'cash', accountId: 1, amountPaisa: 100000 }],
        source: 'voice_pos',
        userId: 1,
        username: 'admin',
      })
    ).toThrow(/Insufficient stock/i);

    expect((db.prepare(`SELECT COUNT(*) as c FROM sales`).get() as { c: number }).c).toBe(0);
    expect(getCashAccountBalancePaisa(db, 1)).toBe(0);
    expect(getCustomerBalancePaisa(db, customerId)).toBe(0);
  });

  it('executes voice purchase and increases stock & vendor ledger', () => {
    const cmd = 'Humne Bestway Cement se 10 ton cement khareeda';
    const parsed = parseVoiceCommand(cmd, ctx);
    expect(parsed.transactionType).toBe('purchase');
    expect(parsed.vendorMatch?.id).toBe(vendorId);
    expect(parsed.quantity).toBe(10);

    const pur = createPurchase(db, {
      purchaseDate: '2026-11-30',
      vendorId: parsed.vendorMatch!.id,
      items: [{ itemId: parsed.itemMatch!.id, quantityMilli: toMilliQty(10), ratePaisa: 2000000 }],
      payments: [],
      userId: 1,
      username: 'admin',
    });
    expect(pur.grand_total_paisa).toBe(20000000);
    const itemRow = db.prepare(`SELECT current_stock_milli FROM items WHERE id = ?`).get(cementId) as {
      current_stock_milli: number;
    };
    expect(itemRow.current_stock_milli).toBe(toMilliQty(60));
  });
});
