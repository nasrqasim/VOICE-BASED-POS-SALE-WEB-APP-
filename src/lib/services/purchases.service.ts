import type Database from 'better-sqlite3';
import { ACCOUNT_CODES, postJournalEntry, reverseJournalEntry } from '@/lib/accounting/engine';
import { nextSequence } from '@/lib/accounting/sequences';
import { logAudit } from '@/lib/accounting/audit';
import { calcLineTotalPaisa } from '@/lib/utils/money';
import { recordStockIn, recordStockOut } from './inventory.service';

export interface PurchaseItemInput {
  itemId: number;
  quantityMilli: number;
  ratePaisa: number;
  discountPaisa?: number;
}

export interface PurchasePaymentInput {
  method: 'cash' | 'bank' | 'advance';
  accountId?: number | null;
  amountPaisa: number;
  referenceNo?: string;
  notes?: string;
}

export interface CreatePurchaseInput {
  purchaseDate: string;
  vendorId: number;
  vendorInvoiceNo?: string;
  items: PurchaseItemInput[];
  discountPaisa?: number;
  freightPaisa?: number;
  otherChargesPaisa?: number;
  payments?: PurchasePaymentInput[];
  notes?: string;
  idempotencyKey?: string;
  userId?: number | null;
  username?: string;
}

export function createPurchase(db: Database.Database, input: CreatePurchaseInput) {
  if (!input.items || input.items.length === 0) {
    throw new Error('At least one item is required for a purchase');
  }

  const tx = db.transaction(() => {
    if (input.idempotencyKey) {
      const existing = db
        .prepare(`SELECT response_json FROM idempotency_keys WHERE key = ?`)
        .get(input.idempotencyKey) as { response_json: string } | undefined;
      if (existing?.response_json) {
        return JSON.parse(existing.response_json);
      }
    }

    const vendor = db
      .prepare(`SELECT id, name, phone, status FROM vendors WHERE id = ?`)
      .get(input.vendorId) as { id: number; name: string; phone: string; status: string } | undefined;
    if (!vendor) throw new Error('Selected vendor not found');
    if (vendor.status === 'archived') throw new Error('Cannot create purchase for an archived vendor');

    const settings = db
      .prepare(`SELECT purchase_prefix FROM company_settings WHERE id = 1`)
      .get() as { purchase_prefix: string } | undefined;
    const prefix = settings?.purchase_prefix || 'PUR';
    const purchaseNo = nextSequence(db, 'PUR', prefix);

    let subtotalPaisa = 0;
    const preparedItems: Array<{
      itemId: number;
      itemName: string;
      unitName: string;
      quantityMilli: number;
      ratePaisa: number;
      discountPaisa: number;
      lineTotalPaisa: number;
    }> = [];

    for (const line of input.items) {
      if (line.quantityMilli <= 0) throw new Error('Item quantity must be greater than zero');
      if (line.ratePaisa < 0) throw new Error('Item rate cannot be negative');

      const itemRow = db
        .prepare(`SELECT id, name, unit_name FROM items WHERE id = ?`)
        .get(line.itemId) as { id: number; name: string; unit_name: string } | undefined;
      if (!itemRow) throw new Error(`Item #${line.itemId} not found`);

      const lineDisc = Math.max(0, line.discountPaisa ?? 0);
      const lineTotal = calcLineTotalPaisa(line.quantityMilli, line.ratePaisa, lineDisc);
      subtotalPaisa += lineTotal;

      preparedItems.push({
        itemId: itemRow.id,
        itemName: itemRow.name,
        unitName: itemRow.unit_name,
        quantityMilli: line.quantityMilli,
        ratePaisa: line.ratePaisa,
        discountPaisa: lineDisc,
        lineTotalPaisa: lineTotal,
      });
    }

    const discountPaisa = Math.max(0, input.discountPaisa ?? 0);
    if (discountPaisa > subtotalPaisa) {
      throw new Error('Purchase discount cannot exceed item subtotal');
    }

    const freightPaisa = Math.max(0, input.freightPaisa ?? 0);
    const otherChargesPaisa = Math.max(0, input.otherChargesPaisa ?? 0);
    const extraChargesPaisa = freightPaisa + otherChargesPaisa;

    const netInventoryCostPaisa = subtotalPaisa - discountPaisa;
    const grandTotalPaisa = netInventoryCostPaisa + extraChargesPaisa;

    const payments = (input.payments ?? []).filter((p) => p.amountPaisa > 0);
    const totalPaidPaisa = payments.reduce((sum, p) => sum + p.amountPaisa, 0);
    if (totalPaidPaisa > grandTotalPaisa) {
      throw new Error('Total payment cannot exceed purchase grand total');
    }

    const duePaisa = grandTotalPaisa - totalPaidPaisa;
    const paymentStatus: 'paid' | 'partial' | 'unpaid' =
      duePaisa === 0 ? 'paid' : totalPaidPaisa > 0 ? 'partial' : 'unpaid';

    const purRes = db
      .prepare(
        `INSERT INTO purchases (
          purchase_no, purchase_date, vendor_id, vendor_invoice_no,
          subtotal_paisa, discount_paisa, freight_paisa, other_charges_paisa,
          grand_total_paisa, paid_paisa, due_paisa, payment_status, notes, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        purchaseNo,
        input.purchaseDate,
        vendor.id,
        input.vendorInvoiceNo ?? '',
        subtotalPaisa,
        discountPaisa,
        freightPaisa,
        otherChargesPaisa,
        grandTotalPaisa,
        totalPaidPaisa,
        duePaisa,
        paymentStatus,
        input.notes ?? '',
        input.userId ?? null
      );

    const purchaseId = Number(purRes.lastInsertRowid);

    const insertItem = db.prepare(
      `INSERT INTO purchase_items (
        purchase_id, item_id, item_name, unit_name, quantity_milli, rate_paisa, discount_paisa, line_total_paisa
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );

    let totalInventoryInPaisa = 0;
    for (const item of preparedItems) {
      insertItem.run(
        purchaseId,
        item.itemId,
        item.itemName,
        item.unitName,
        item.quantityMilli,
        item.ratePaisa,
        item.discountPaisa,
        item.lineTotalPaisa
      );

      // Effective unit cost after line discount
      const effectiveUnitCost = Math.round((item.lineTotalPaisa * 1000) / item.quantityMilli);
      const inVal = recordStockIn(db, {
        itemId: item.itemId,
        date: input.purchaseDate,
        movementType: 'purchase',
        quantityMilli: item.quantityMilli,
        unitCostPaisa: effectiveUnitCost,
        referenceType: 'purchase',
        referenceId: purchaseId,
        referenceNo: purchaseNo,
        partyName: vendor.name,
        notes: `Purchase ${purchaseNo}`,
        userId: input.userId,
      });
      totalInventoryInPaisa += inVal;
    }

    // Journal lines: DR Inventory (or subtotal - discount) + DR Operating Expense (freight/other) vs CR Accounts Payable
    // Note: use grandTotalPaisa for AP credit; ensure DR Inventory + DR Freight = grandTotalPaisa
    const invDebit = grandTotalPaisa - extraChargesPaisa;
    const journalLines: Array<{ accountCode: string; debitPaisa?: number; creditPaisa?: number; description?: string }> = [];

    if (invDebit > 0) {
      journalLines.push({
        accountCode: ACCOUNT_CODES.INVENTORY,
        debitPaisa: invDebit,
        description: `Inventory Purchase ${purchaseNo}`,
      });
    }
    if (extraChargesPaisa > 0) {
      journalLines.push({
        accountCode: ACCOUNT_CODES.OPERATING_EXPENSES,
        debitPaisa: extraChargesPaisa,
        description: `Purchase Freight/Other Charges ${purchaseNo}`,
      });
    }
    if (grandTotalPaisa > 0) {
      journalLines.push({
        accountCode: ACCOUNT_CODES.ACCOUNTS_PAYABLE,
        creditPaisa: grandTotalPaisa,
        description: `Payable to ${vendor.name} (${purchaseNo})`,
      });
    }

    let cashPaidPaisa = 0;
    let bankPaidPaisa = 0;
    for (const p of payments) {
      if (p.method === 'cash') cashPaidPaisa += p.amountPaisa;
      else if (p.method === 'bank') bankPaidPaisa += p.amountPaisa;
    }

    if (cashPaidPaisa > 0) {
      journalLines.push({ accountCode: ACCOUNT_CODES.ACCOUNTS_PAYABLE, debitPaisa: cashPaidPaisa });
      journalLines.push({ accountCode: ACCOUNT_CODES.CASH, creditPaisa: cashPaidPaisa });
    }
    if (bankPaidPaisa > 0) {
      journalLines.push({ accountCode: ACCOUNT_CODES.ACCOUNTS_PAYABLE, debitPaisa: bankPaidPaisa });
      journalLines.push({ accountCode: ACCOUNT_CODES.BANK, creditPaisa: bankPaidPaisa });
    }

    const journalEntryId =
      journalLines.length > 0
        ? postJournalEntry(db, {
            entryDate: input.purchaseDate,
            referenceType: 'purchase',
            referenceId: purchaseId,
            referenceNo: purchaseNo,
            description: `Purchase ${purchaseNo} from ${vendor.name}`,
            createdBy: input.userId,
            lines: journalLines,
          })
        : null;

    if (journalEntryId) {
      db.prepare(`UPDATE purchases SET journal_entry_id = ? WHERE id = ?`).run(journalEntryId, purchaseId);
    }

    // Vendor subledger credit
    if (grandTotalPaisa > 0) {
      const vtxNo = nextSequence(db, 'VTX', 'VTX');
      db.prepare(
        `INSERT INTO vendor_transactions (
          tx_no, vendor_id, tx_date, tx_type, debit_paisa, credit_paisa,
          reference_type, reference_id, reference_no, description, journal_entry_id, created_by
        ) VALUES (?, ?, ?, 'purchase', 0, ?, 'purchase', ?, ?, ?, ?, ?)`
      ).run(
        vtxNo,
        vendor.id,
        input.purchaseDate,
        grandTotalPaisa,
        purchaseId,
        purchaseNo,
        `Purchase ${purchaseNo}`,
        journalEntryId,
        input.userId ?? null
      );
    }

    const insertPurPay = db.prepare(
      `INSERT INTO purchase_payments (purchase_id, payment_date, method, account_id, amount_paisa, reference_no, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );

    for (const p of payments) {
      let accountId = p.accountId ?? null;
      if (p.method === 'cash') {
        if (!accountId) {
          const defCash = db.prepare(`SELECT id FROM cash_accounts WHERE is_default = 1 AND status = 'active' LIMIT 1`).get() as
            | { id: number }
            | undefined;
          accountId = defCash?.id ?? 1;
        }
        const cshNo = nextSequence(db, 'CSH', 'CSH');
        db.prepare(
          `INSERT INTO cash_transactions (
            tx_no, cash_account_id, tx_date, tx_type, amount_paisa, direction,
            party_type, party_id, party_name, reference_type, reference_id, reference_no,
            description, journal_entry_id, created_by
          ) VALUES (?, ?, ?, 'purchase', ?, 'out', 'vendor', ?, ?, 'purchase', ?, ?, ?, ?, ?)`
        ).run(
          cshNo,
          accountId,
          input.purchaseDate,
          p.amountPaisa,
          vendor.id,
          vendor.name,
          purchaseId,
          purchaseNo,
          `Cash paid for ${purchaseNo}`,
          journalEntryId,
          input.userId ?? null
        );
      } else if (p.method === 'bank') {
        if (!accountId) {
          const firstBank = db.prepare(`SELECT id FROM bank_accounts WHERE status = 'active' LIMIT 1`).get() as
            | { id: number }
            | undefined;
          if (!firstBank) throw new Error('No active bank account found for bank payment');
          accountId = firstBank.id;
        }
        const bnkNo = nextSequence(db, 'BNK', 'BNK');
        db.prepare(
          `INSERT INTO bank_transactions (
            tx_no, bank_account_id, tx_date, tx_type, amount_paisa, direction,
            party_type, party_id, party_name, reference_type, reference_id, reference_no,
            description, journal_entry_id, created_by
          ) VALUES (?, ?, ?, 'purchase', ?, 'out', 'vendor', ?, ?, 'purchase', ?, ?, ?, ?, ?)`
        ).run(
          bnkNo,
          accountId,
          input.purchaseDate,
          p.amountPaisa,
          vendor.id,
          vendor.name,
          purchaseId,
          purchaseNo,
          `Bank payment for ${purchaseNo}${p.referenceNo ? ` (${p.referenceNo})` : ''}`,
          journalEntryId,
          input.userId ?? null
        );
      }

      if (p.method === 'cash' || p.method === 'bank') {
        const vtxNo = nextSequence(db, 'VTX', 'VTX');
        db.prepare(
          `INSERT INTO vendor_transactions (
            tx_no, vendor_id, tx_date, tx_type, debit_paisa, credit_paisa,
            reference_type, reference_id, reference_no, description, journal_entry_id, created_by
          ) VALUES (?, ?, ?, 'payment', ?, 0, 'purchase_payment', ?, ?, ?, ?, ?)`
        ).run(
          vtxNo,
          vendor.id,
          input.purchaseDate,
          p.amountPaisa,
          purchaseId,
          purchaseNo,
          `Payment (${p.method.toUpperCase()}) for ${purchaseNo}`,
          journalEntryId,
          input.userId ?? null
        );
      }

      insertPurPay.run(
        purchaseId,
        input.purchaseDate,
        p.method,
        accountId,
        p.amountPaisa,
        p.referenceNo ?? '',
        p.notes ?? ''
      );
    }

    logAudit(db, {
      userId: input.userId,
      username: input.username,
      action: 'CREATE',
      recordType: 'purchase',
      recordId: purchaseId,
      referenceNo: purchaseNo,
      newValue: { vendorId: vendor.id, grandTotalPaisa, paidPaisa: totalPaidPaisa, duePaisa },
    });

    const result = getPurchaseById(db, purchaseId);
    if (input.idempotencyKey) {
      db.prepare(`INSERT OR REPLACE INTO idempotency_keys (key, endpoint, response_json) VALUES (?, 'createPurchase', ?)`).run(
        input.idempotencyKey,
        JSON.stringify(result)
      );
    }
    return result;
  });

  return tx();
}

export function getPurchaseById(db: Database.Database, purchaseId: number) {
  const purchase = db
    .prepare(
      `SELECT p.*, v.name as vendor_name, v.phone as vendor_phone, v.address as vendor_address, v.code as vendor_code
       FROM purchases p
       JOIN vendors v ON v.id = p.vendor_id
       WHERE p.id = ?`
    )
    .get(purchaseId) as Record<string, unknown> | undefined;

  if (!purchase) return null;

  const items = db.prepare(`SELECT * FROM purchase_items WHERE purchase_id = ?`).all(purchaseId);
  const payments = db.prepare(`SELECT * FROM purchase_payments WHERE purchase_id = ?`).all(purchaseId);
  return { ...purchase, items, payments };
}

export function cancelPurchase(
  db: Database.Database,
  params: {
    purchaseId: number;
    cancelDate: string;
    reason: string;
    userId?: number | null;
    username?: string;
  }
) {
  const tx = db.transaction(() => {
    const pur = db.prepare(`SELECT * FROM purchases WHERE id = ?`).get(params.purchaseId) as
      | { id: number; purchase_no: string; vendor_id: number; journal_entry_id: number | null; is_cancelled: number }
      | undefined;

    if (!pur) throw new Error('Purchase not found');
    if (pur.is_cancelled) throw new Error('Purchase is already cancelled');

    const vendor = db.prepare(`SELECT name FROM vendors WHERE id = ?`).get(pur.vendor_id) as { name: string };
    const items = db.prepare(`SELECT * FROM purchase_items WHERE purchase_id = ?`).all(pur.id) as Array<{
      item_id: number;
      quantity_milli: number;
    }>;

    for (const it of items) {
      recordStockOut(db, {
        itemId: it.item_id,
        date: params.cancelDate,
        movementType: 'reversal',
        quantityMilli: it.quantity_milli,
        referenceType: 'purchase_cancellation',
        referenceId: pur.id,
        referenceNo: pur.purchase_no,
        partyName: vendor.name,
        notes: `Cancelled ${pur.purchase_no}: ${params.reason}`,
        userId: params.userId,
      });
    }

    let reversalJeId: number | null = null;
    if (pur.journal_entry_id) {
      reversalJeId = reverseJournalEntry(db, pur.journal_entry_id, params.cancelDate, params.reason, params.userId);
    }

    const vendTxs = db
      .prepare(`SELECT * FROM vendor_transactions WHERE reference_id = ? AND reference_type IN ('purchase', 'purchase_payment') AND is_reversed = 0`)
      .all(pur.id) as Array<{ id: number; debit_paisa: number; credit_paisa: number }>;

    for (const vtx of vendTxs) {
      db.prepare(`UPDATE vendor_transactions SET is_reversed = 1 WHERE id = ?`).run(vtx.id);
      const revNo = nextSequence(db, 'VTX', 'VTX');
      db.prepare(
        `INSERT INTO vendor_transactions (
          tx_no, vendor_id, tx_date, tx_type, debit_paisa, credit_paisa,
          reference_type, reference_id, reference_no, description, journal_entry_id, is_reversed, created_by
        ) VALUES (?, ?, ?, 'reversal', ?, ?, 'purchase_cancellation', ?, ?, ?, ?, 1, ?)`
      ).run(
        revNo,
        pur.vendor_id,
        params.cancelDate,
        vtx.credit_paisa,
        vtx.debit_paisa,
        pur.id,
        pur.purchase_no,
        `Reversal of ${pur.purchase_no}: ${params.reason}`,
        reversalJeId,
        params.userId ?? null
      );
    }

    const cashTxs = db
      .prepare(`SELECT * FROM cash_transactions WHERE reference_type = 'purchase' AND reference_id = ? AND is_reversed = 0`)
      .all(pur.id) as Array<{ id: number; cash_account_id: number; amount_paisa: number }>;
    for (const c of cashTxs) {
      db.prepare(`UPDATE cash_transactions SET is_reversed = 1 WHERE id = ?`).run(c.id);
      const revNo = nextSequence(db, 'CSH', 'CSH');
      db.prepare(
        `INSERT INTO cash_transactions (
          tx_no, cash_account_id, tx_date, tx_type, amount_paisa, direction,
          party_type, party_id, party_name, reference_type, reference_id, reference_no,
          description, journal_entry_id, is_reversed, created_by
        ) VALUES (?, ?, ?, 'reversal', ?, 'in', 'vendor', ?, ?, 'purchase_cancellation', ?, ?, ?, ?, 1, ?)`
      ).run(
        revNo,
        c.cash_account_id,
        params.cancelDate,
        c.amount_paisa,
        pur.vendor_id,
        vendor.name,
        pur.id,
        pur.purchase_no,
        `Reversal of ${pur.purchase_no}: ${params.reason}`,
        reversalJeId,
        params.userId ?? null
      );
    }

    const bankTxs = db
      .prepare(`SELECT * FROM bank_transactions WHERE reference_type = 'purchase' AND reference_id = ? AND is_reversed = 0`)
      .all(pur.id) as Array<{ id: number; bank_account_id: number; amount_paisa: number }>;
    for (const b of bankTxs) {
      db.prepare(`UPDATE bank_transactions SET is_reversed = 1 WHERE id = ?`).run(b.id);
      const revNo = nextSequence(db, 'BNK', 'BNK');
      db.prepare(
        `INSERT INTO bank_transactions (
          tx_no, bank_account_id, tx_date, tx_type, amount_paisa, direction,
          party_type, party_id, party_name, reference_type, reference_id, reference_no,
          description, journal_entry_id, is_reversed, created_by
        ) VALUES (?, ?, ?, 'reversal', ?, 'in', 'vendor', ?, ?, 'purchase_cancellation', ?, ?, ?, ?, 1, ?)`
      ).run(
        revNo,
        b.bank_account_id,
        params.cancelDate,
        b.amount_paisa,
        pur.vendor_id,
        vendor.name,
        pur.id,
        pur.purchase_no,
        `Reversal of ${pur.purchase_no}: ${params.reason}`,
        reversalJeId,
        params.userId ?? null
      );
    }

    db.prepare(
      `UPDATE purchases SET is_cancelled = 1, payment_status = 'cancelled', cancel_reason = ?, cancelled_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
    ).run(params.reason, pur.id);

    logAudit(db, {
      userId: params.userId,
      username: params.username,
      action: 'CANCEL',
      recordType: 'purchase',
      recordId: pur.id,
      referenceNo: pur.purchase_no,
      details: params.reason,
    });

    return { success: true, purchaseNo: pur.purchase_no };
  });

  return tx();
}
