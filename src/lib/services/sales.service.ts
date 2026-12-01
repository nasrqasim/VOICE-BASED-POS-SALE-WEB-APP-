import type Database from 'better-sqlite3';
import { ACCOUNT_CODES, postJournalEntry, reverseJournalEntry } from '@/lib/accounting/engine';
import { nextSequence } from '@/lib/accounting/sequences';
import { logAudit } from '@/lib/accounting/audit';
import { calcLineTotalPaisa } from '@/lib/utils/money';
import { recordStockIn, recordStockOut } from './inventory.service';
import { getCustomerBalancePaisa } from './party.service';

export interface SaleItemInput {
  itemId: number;
  quantityMilli: number;
  ratePaisa: number;
  discountPaisa?: number;
}

export interface SalePaymentInput {
  method: 'cash' | 'bank' | 'advance';
  accountId?: number | null;
  amountPaisa: number;
  referenceNo?: string;
  notes?: string;
}

export interface CreateSaleInput {
  saleDate: string;
  customerId: number;
  items: SaleItemInput[];
  discountPaisa?: number;
  freightPaisa?: number;
  rentPaisa?: number;
  dieselPaisa?: number;
  otherChargesPaisa?: number;
  payments?: SalePaymentInput[];
  deliveryStatus?: 'pending' | 'dispatched' | 'delivered';
  vehicleNo?: string;
  vehicleType?: string;
  driverName?: string;
  notes?: string;
  source?: 'manual_pos' | 'voice_pos';
  idempotencyKey?: string;
  userId?: number | null;
  username?: string;
}

export function createSale(db: Database.Database, input: CreateSaleInput) {
  if (!input.items || input.items.length === 0) {
    throw new Error('At least one item is required for a sale');
  }

  const tx = db.transaction(() => {
    // Idempotency check
    if (input.idempotencyKey) {
      const existing = db
        .prepare(`SELECT response_json FROM idempotency_keys WHERE key = ?`)
        .get(input.idempotencyKey) as { response_json: string } | undefined;
      if (existing?.response_json) {
        return JSON.parse(existing.response_json);
      }
    }

    const customer = db
      .prepare(`SELECT id, name, phone, status FROM customers WHERE id = ?`)
      .get(input.customerId) as { id: number; name: string; phone: string; status: string } | undefined;

    if (!customer) throw new Error('Selected customer not found');
    if (customer.status === 'archived') throw new Error('Cannot create sale for an archived customer');

    const settings = db
      .prepare(`SELECT invoice_prefix FROM company_settings WHERE id = 1`)
      .get() as { invoice_prefix: string } | undefined;
    const prefix = settings?.invoice_prefix || 'INV';
    const invoiceNo = nextSequence(db, 'INV', prefix);

    // Compute line totals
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
      throw new Error('Invoice discount cannot exceed item subtotal');
    }

    const freightPaisa = Math.max(0, input.freightPaisa ?? 0);
    const rentPaisa = Math.max(0, input.rentPaisa ?? 0);
    const dieselPaisa = Math.max(0, input.dieselPaisa ?? 0);
    const otherChargesPaisa = Math.max(0, input.otherChargesPaisa ?? 0);
    const extraChargesPaisa = freightPaisa + rentPaisa + dieselPaisa + otherChargesPaisa;

    const netItemSalesPaisa = subtotalPaisa - discountPaisa;
    const grandTotalPaisa = netItemSalesPaisa + extraChargesPaisa;

    const payments = (input.payments ?? []).filter((p) => p.amountPaisa > 0);
    const totalPaidPaisa = payments.reduce((sum, p) => sum + p.amountPaisa, 0);

    if (totalPaidPaisa > grandTotalPaisa) {
      throw new Error('Total payment allocation cannot exceed invoice grand total');
    }

    // Validate advance payment if requested
    const advancePaymentPaisa = payments
      .filter((p) => p.method === 'advance')
      .reduce((sum, p) => sum + p.amountPaisa, 0);
    if (advancePaymentPaisa > 0) {
      const currentBal = getCustomerBalancePaisa(db, customer.id);
      const availableAdvance = currentBal < 0 ? Math.abs(currentBal) : 0;
      if (advancePaymentPaisa > availableAdvance) {
        throw new Error(`Requested advance (${advancePaymentPaisa / 100}) exceeds available customer advance (${availableAdvance / 100})`);
      }
    }

    const duePaisa = grandTotalPaisa - totalPaidPaisa;
    const paymentStatus: 'paid' | 'partial' | 'unpaid' =
      duePaisa === 0 ? 'paid' : totalPaidPaisa > 0 ? 'partial' : 'unpaid';

    // 1. Insert sale header
    const saleRes = db
      .prepare(
        `INSERT INTO sales (
          invoice_no, sale_date, customer_id, subtotal_paisa, discount_paisa,
          freight_paisa, rent_paisa, diesel_paisa, other_charges_paisa,
          grand_total_paisa, paid_paisa, due_paisa, cogs_paisa,
          payment_status, delivery_status, vehicle_no, vehicle_type, driver_name,
          notes, source, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        invoiceNo,
        input.saleDate,
        customer.id,
        subtotalPaisa,
        discountPaisa,
        freightPaisa,
        rentPaisa,
        dieselPaisa,
        otherChargesPaisa,
        grandTotalPaisa,
        totalPaidPaisa,
        duePaisa,
        paymentStatus,
        input.deliveryStatus ?? 'delivered',
        input.vehicleNo ?? '',
        input.vehicleType ?? '',
        input.driverName ?? '',
        input.notes ?? '',
        input.source ?? 'manual_pos',
        input.userId ?? null
      );

    const saleId = Number(saleRes.lastInsertRowid);

    // 2. Insert sale items & deduct stock (COGS)
    let totalCogsPaisa = 0;
    const insertSaleItem = db.prepare(
      `INSERT INTO sale_items (
        sale_id, item_id, item_name, unit_name, quantity_milli,
        rate_paisa, discount_paisa, line_total_paisa, cost_unit_paisa, cost_total_paisa
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const item of preparedItems) {
      const { unitCostPaisa, totalCostPaisa } = recordStockOut(db, {
        itemId: item.itemId,
        date: input.saleDate,
        movementType: 'sale',
        quantityMilli: item.quantityMilli,
        referenceType: 'sale',
        referenceId: saleId,
        referenceNo: invoiceNo,
        partyName: customer.name,
        notes: `Sale ${invoiceNo}`,
        userId: input.userId,
      });

      totalCogsPaisa += totalCostPaisa;

      insertSaleItem.run(
        saleId,
        item.itemId,
        item.itemName,
        item.unitName,
        item.quantityMilli,
        item.ratePaisa,
        item.discountPaisa,
        item.lineTotalPaisa,
        unitCostPaisa,
        totalCostPaisa
      );
    }

    db.prepare(`UPDATE sales SET cogs_paisa = ? WHERE id = ?`).run(totalCogsPaisa, saleId);

    // 3. Build balanced Journal Entry lines
    const journalLines: Array<{ accountCode: string; debitPaisa?: number; creditPaisa?: number; description?: string }> = [];

    if (grandTotalPaisa > 0) {
      journalLines.push({
        accountCode: ACCOUNT_CODES.ACCOUNTS_RECEIVABLE,
        debitPaisa: grandTotalPaisa,
        description: `Invoice ${invoiceNo} - ${customer.name}`,
      });
    }
    if (netItemSalesPaisa > 0) {
      journalLines.push({
        accountCode: ACCOUNT_CODES.SALES_REVENUE,
        creditPaisa: netItemSalesPaisa,
        description: `Sales Revenue ${invoiceNo}`,
      });
    }
    if (extraChargesPaisa > 0) {
      journalLines.push({
        accountCode: ACCOUNT_CODES.FREIGHT_REVENUE,
        creditPaisa: extraChargesPaisa,
        description: `Freight/Other Charges ${invoiceNo}`,
      });
    }
    if (totalCogsPaisa > 0) {
      journalLines.push({
        accountCode: ACCOUNT_CODES.COGS,
        debitPaisa: totalCogsPaisa,
        description: `COGS ${invoiceNo}`,
      });
      journalLines.push({
        accountCode: ACCOUNT_CODES.INVENTORY,
        creditPaisa: totalCogsPaisa,
        description: `Inventory Out ${invoiceNo}`,
      });
    }

    // Payments received on this invoice (cash/bank)
    let cashReceivedPaisa = 0;
    let bankReceivedPaisa = 0;

    for (const p of payments) {
      if (p.method === 'cash') cashReceivedPaisa += p.amountPaisa;
      else if (p.method === 'bank') bankReceivedPaisa += p.amountPaisa;
    }

    if (cashReceivedPaisa > 0) {
      journalLines.push({
        accountCode: ACCOUNT_CODES.CASH,
        debitPaisa: cashReceivedPaisa,
        description: `Cash received on ${invoiceNo}`,
      });
      journalLines.push({
        accountCode: ACCOUNT_CODES.ACCOUNTS_RECEIVABLE,
        creditPaisa: cashReceivedPaisa,
        description: `AR settled by cash on ${invoiceNo}`,
      });
    }
    if (bankReceivedPaisa > 0) {
      journalLines.push({
        accountCode: ACCOUNT_CODES.BANK,
        debitPaisa: bankReceivedPaisa,
        description: `Bank received on ${invoiceNo}`,
      });
      journalLines.push({
        accountCode: ACCOUNT_CODES.ACCOUNTS_RECEIVABLE,
        creditPaisa: bankReceivedPaisa,
        description: `AR settled by bank on ${invoiceNo}`,
      });
    }

    const journalEntryId =
      journalLines.length > 0
        ? postJournalEntry(db, {
            entryDate: input.saleDate,
            referenceType: 'sale',
            referenceId: saleId,
            referenceNo: invoiceNo,
            description: `Sale Invoice ${invoiceNo} to ${customer.name}`,
            createdBy: input.userId,
            lines: journalLines,
          })
        : null;

    if (journalEntryId) {
      db.prepare(`UPDATE sales SET journal_entry_id = ? WHERE id = ?`).run(journalEntryId, saleId);
    }

    // 4. Record Customer Subledger Debit for the Invoice
    if (grandTotalPaisa > 0) {
      const ctxNo = nextSequence(db, 'CTX', 'CTX');
      db.prepare(
        `INSERT INTO customer_transactions (
          tx_no, customer_id, tx_date, tx_type, debit_paisa, credit_paisa,
          reference_type, reference_id, reference_no, description, journal_entry_id, created_by
        ) VALUES (?, ?, ?, 'sale', ?, 0, 'sale', ?, ?, ?, ?, ?)`
      ).run(
        ctxNo,
        customer.id,
        input.saleDate,
        grandTotalPaisa,
        saleId,
        invoiceNo,
        `Sale Invoice ${invoiceNo}`,
        journalEntryId,
        input.userId ?? null
      );
    }

    // 5. Record Sale Payments & Cash/Bank/Customer Credits
    const insertSalePayment = db.prepare(
      `INSERT INTO sale_payments (sale_id, payment_date, method, account_id, amount_paisa, reference_no, notes)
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
        const cashTxNo = nextSequence(db, 'CSH', 'CSH');
        db.prepare(
          `INSERT INTO cash_transactions (
            tx_no, cash_account_id, tx_date, tx_type, amount_paisa, direction,
            party_type, party_id, party_name, reference_type, reference_id, reference_no,
            description, journal_entry_id, created_by
          ) VALUES (?, ?, ?, 'sale', ?, 'in', 'customer', ?, ?, 'sale', ?, ?, ?, ?, ?)`
        ).run(
          cashTxNo,
          accountId,
          input.saleDate,
          p.amountPaisa,
          customer.id,
          customer.name,
          saleId,
          invoiceNo,
          `Cash received for ${invoiceNo}`,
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
        const bnkTxNo = nextSequence(db, 'BNK', 'BNK');
        db.prepare(
          `INSERT INTO bank_transactions (
            tx_no, bank_account_id, tx_date, tx_type, amount_paisa, direction,
            party_type, party_id, party_name, reference_type, reference_id, reference_no,
            description, journal_entry_id, created_by
          ) VALUES (?, ?, ?, 'sale', ?, 'in', 'customer', ?, ?, 'sale', ?, ?, ?, ?, ?)`
        ).run(
          bnkTxNo,
          accountId,
          input.saleDate,
          p.amountPaisa,
          customer.id,
          customer.name,
          saleId,
          invoiceNo,
          `Bank payment for ${invoiceNo}${p.referenceNo ? ` (${p.referenceNo})` : ''}`,
          journalEntryId,
          input.userId ?? null
        );
      }

      // Cash & Bank payments credit customer subledger; 'advance' was already credited when advance was received
      if (p.method === 'cash' || p.method === 'bank') {
        const ctxNo = nextSequence(db, 'CTX', 'CTX');
        db.prepare(
          `INSERT INTO customer_transactions (
            tx_no, customer_id, tx_date, tx_type, debit_paisa, credit_paisa,
            reference_type, reference_id, reference_no, description, journal_entry_id, created_by
          ) VALUES (?, ?, ?, 'receipt', 0, ?, 'sale_payment', ?, ?, ?, ?, ?)`
        ).run(
          ctxNo,
          customer.id,
          input.saleDate,
          p.amountPaisa,
          saleId,
          invoiceNo,
          `Payment (${p.method.toUpperCase()}) for ${invoiceNo}`,
          journalEntryId,
          input.userId ?? null
        );
      }

      insertSalePayment.run(
        saleId,
        input.saleDate,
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
      recordType: 'sale',
      recordId: saleId,
      referenceNo: invoiceNo,
      newValue: {
        customerId: customer.id,
        grandTotalPaisa,
        paidPaisa: totalPaidPaisa,
        duePaisa,
        source: input.source ?? 'manual_pos',
      },
    });

    const result = getSaleById(db, saleId);
    if (input.idempotencyKey) {
      db.prepare(`INSERT OR REPLACE INTO idempotency_keys (key, endpoint, response_json) VALUES (?, 'createSale', ?)`).run(
        input.idempotencyKey,
        JSON.stringify(result)
      );
    }

    return result;
  });

  return tx();
}

export function getSaleById(db: Database.Database, saleId: number) {
  const sale = db
    .prepare(
      `SELECT s.*, c.name as customer_name, c.phone as customer_phone, c.address as customer_address, c.code as customer_code
       FROM sales s
       JOIN customers c ON c.id = s.customer_id
       WHERE s.id = ?`
    )
    .get(saleId) as Record<string, unknown> | undefined;

  if (!sale) return null;

  const items = db.prepare(`SELECT * FROM sale_items WHERE sale_id = ?`).all(saleId);
  const payments = db.prepare(`SELECT * FROM sale_payments WHERE sale_id = ?`).all(saleId);
  return { ...sale, items, payments };
}

export function cancelSale(
  db: Database.Database,
  params: {
    saleId: number;
    cancelDate: string;
    reason: string;
    userId?: number | null;
    username?: string;
  }
) {
  const tx = db.transaction(() => {
    const sale = db.prepare(`SELECT * FROM sales WHERE id = ?`).get(params.saleId) as
      | {
          id: number;
          invoice_no: string;
          customer_id: number;
          grand_total_paisa: number;
          journal_entry_id: number | null;
          is_cancelled: number;
        }
      | undefined;

    if (!sale) throw new Error('Sale invoice not found');
    if (sale.is_cancelled) throw new Error('Sale invoice is already cancelled');

    const customer = db.prepare(`SELECT name FROM customers WHERE id = ?`).get(sale.customer_id) as { name: string };
    const items = db.prepare(`SELECT * FROM sale_items WHERE sale_id = ?`).all(sale.id) as Array<{
      item_id: number;
      quantity_milli: number;
      cost_unit_paisa: number;
    }>;

    // 1. Restore stock
    for (const it of items) {
      recordStockIn(db, {
        itemId: it.item_id,
        date: params.cancelDate,
        movementType: 'reversal',
        quantityMilli: it.quantity_milli,
        unitCostPaisa: it.cost_unit_paisa,
        referenceType: 'sale_cancellation',
        referenceId: sale.id,
        referenceNo: sale.invoice_no,
        partyName: customer.name,
        notes: `Cancelled ${sale.invoice_no}: ${params.reason}`,
        userId: params.userId,
      });
    }

    // 2. Reverse journal entry
    let reversalJeId: number | null = null;
    if (sale.journal_entry_id) {
      reversalJeId = reverseJournalEntry(db, sale.journal_entry_id, params.cancelDate, params.reason, params.userId);
    }

    // 3. Reverse customer ledger transactions for this sale
    const custTxs = db
      .prepare(`SELECT * FROM customer_transactions WHERE reference_id = ? AND reference_type IN ('sale', 'sale_payment') AND is_reversed = 0`)
      .all(sale.id) as Array<{ id: number; debit_paisa: number; credit_paisa: number }>;

    for (const ctx of custTxs) {
      db.prepare(`UPDATE customer_transactions SET is_reversed = 1 WHERE id = ?`).run(ctx.id);
      const revTxNo = nextSequence(db, 'CTX', 'CTX');
      db.prepare(
        `INSERT INTO customer_transactions (
          tx_no, customer_id, tx_date, tx_type, debit_paisa, credit_paisa,
          reference_type, reference_id, reference_no, description, journal_entry_id, is_reversed, created_by
        ) VALUES (?, ?, ?, 'reversal', ?, ?, 'sale_cancellation', ?, ?, ?, ?, 1, ?)`
      ).run(
        revTxNo,
        sale.customer_id,
        params.cancelDate,
        ctx.credit_paisa,
        ctx.debit_paisa,
        sale.id,
        sale.invoice_no,
        `Reversal of ${sale.invoice_no}: ${params.reason}`,
        reversalJeId,
        params.userId ?? null
      );
    }

    // 4. Reverse cash & bank transactions for this sale
    const cashTxs = db
      .prepare(`SELECT * FROM cash_transactions WHERE reference_type = 'sale' AND reference_id = ? AND is_reversed = 0`)
      .all(sale.id) as Array<{ id: number; cash_account_id: number; amount_paisa: number }>;
    for (const c of cashTxs) {
      db.prepare(`UPDATE cash_transactions SET is_reversed = 1 WHERE id = ?`).run(c.id);
      const revNo = nextSequence(db, 'CSH', 'CSH');
      db.prepare(
        `INSERT INTO cash_transactions (
          tx_no, cash_account_id, tx_date, tx_type, amount_paisa, direction,
          party_type, party_id, party_name, reference_type, reference_id, reference_no,
          description, journal_entry_id, is_reversed, created_by
        ) VALUES (?, ?, ?, 'reversal', ?, 'out', 'customer', ?, ?, 'sale_cancellation', ?, ?, ?, ?, 1, ?)`
      ).run(
        revNo,
        c.cash_account_id,
        params.cancelDate,
        c.amount_paisa,
        sale.customer_id,
        customer.name,
        sale.id,
        sale.invoice_no,
        `Reversal of ${sale.invoice_no}: ${params.reason}`,
        reversalJeId,
        params.userId ?? null
      );
    }

    const bankTxs = db
      .prepare(`SELECT * FROM bank_transactions WHERE reference_type = 'sale' AND reference_id = ? AND is_reversed = 0`)
      .all(sale.id) as Array<{ id: number; bank_account_id: number; amount_paisa: number }>;
    for (const b of bankTxs) {
      db.prepare(`UPDATE bank_transactions SET is_reversed = 1 WHERE id = ?`).run(b.id);
      const revNo = nextSequence(db, 'BNK', 'BNK');
      db.prepare(
        `INSERT INTO bank_transactions (
          tx_no, bank_account_id, tx_date, tx_type, amount_paisa, direction,
          party_type, party_id, party_name, reference_type, reference_id, reference_no,
          description, journal_entry_id, is_reversed, created_by
        ) VALUES (?, ?, ?, 'reversal', ?, 'out', 'customer', ?, ?, 'sale_cancellation', ?, ?, ?, ?, 1, ?)`
      ).run(
        revNo,
        b.bank_account_id,
        params.cancelDate,
        b.amount_paisa,
        sale.customer_id,
        customer.name,
        sale.id,
        sale.invoice_no,
        `Reversal of ${sale.invoice_no}: ${params.reason}`,
        reversalJeId,
        params.userId ?? null
      );
    }

    // 5. Mark sale cancelled
    db.prepare(
      `UPDATE sales SET is_cancelled = 1, payment_status = 'cancelled', delivery_status = 'cancelled', cancel_reason = ?, cancelled_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
    ).run(params.reason, sale.id);

    logAudit(db, {
      userId: params.userId,
      username: params.username,
      action: 'CANCEL',
      recordType: 'sale',
      recordId: sale.id,
      referenceNo: sale.invoice_no,
      details: params.reason,
    });

    return { success: true, invoiceNo: sale.invoice_no };
  });

  return tx();
}

export function createSalesReturn(
  db: Database.Database,
  params: {
    saleId: number;
    returnDate: string;
    items: Array<{ itemId: number; quantityMilli: number; ratePaisa: number }>;
    refundMethod: 'ledger' | 'cash' | 'bank';
    accountId?: number | null;
    reason: string;
    userId?: number | null;
    username?: string;
  }
) {
  if (!params.items.length) throw new Error('At least one return item is required');

  const tx = db.transaction(() => {
    const sale = db.prepare(`SELECT * FROM sales WHERE id = ?`).get(params.saleId) as
      | { id: number; invoice_no: string; customer_id: number; is_cancelled: number }
      | undefined;
    if (!sale) throw new Error('Original sale invoice not found');
    if (sale.is_cancelled) throw new Error('Cannot return items on a cancelled invoice');

    const customer = db.prepare(`SELECT id, name FROM customers WHERE id = ?`).get(sale.customer_id) as {
      id: number;
      name: string;
    };

    const returnNo = nextSequence(db, 'SRT', 'SRT');
    let totalReturnPaisa = 0;
    let totalCostReturnPaisa = 0;

    const prepared: Array<{
      itemId: number;
      quantityMilli: number;
      ratePaisa: number;
      lineTotalPaisa: number;
      costUnitPaisa: number;
      costTotalPaisa: number;
    }> = [];

    for (const it of params.items) {
      if (it.quantityMilli <= 0) throw new Error('Return quantity must be positive');
      const saleItem = db
        .prepare(`SELECT quantity_milli, cost_unit_paisa FROM sale_items WHERE sale_id = ? AND item_id = ?`)
        .get(sale.id, it.itemId) as { quantity_milli: number; cost_unit_paisa: number } | undefined;

      if (!saleItem) throw new Error(`Item #${it.itemId} was not part of invoice ${sale.invoice_no}`);
      if (it.quantityMilli > saleItem.quantity_milli) {
        throw new Error(`Return quantity exceeds sold quantity for item #${it.itemId}`);
      }

      const lineTotal = calcLineTotalPaisa(it.quantityMilli, it.ratePaisa, 0);
      const costTotal = Math.round((it.quantityMilli * saleItem.cost_unit_paisa) / 1000);
      totalReturnPaisa += lineTotal;
      totalCostReturnPaisa += costTotal;

      prepared.push({
        itemId: it.itemId,
        quantityMilli: it.quantityMilli,
        ratePaisa: it.ratePaisa,
        lineTotalPaisa: lineTotal,
        costUnitPaisa: saleItem.cost_unit_paisa,
        costTotalPaisa: costTotal,
      });
    }

    const srRes = db
      .prepare(
        `INSERT INTO sales_returns (return_no, sale_id, customer_id, return_date, total_amount_paisa, refund_method, account_id, reason, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        returnNo,
        sale.id,
        customer.id,
        params.returnDate,
        totalReturnPaisa,
        params.refundMethod,
        params.accountId ?? null,
        params.reason,
        params.userId ?? null
      );
    const returnId = Number(srRes.lastInsertRowid);

    const insertReturnItem = db.prepare(
      `INSERT INTO sales_return_items (sales_return_id, item_id, quantity_milli, rate_paisa, line_total_paisa, cost_unit_paisa, cost_total_paisa)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );

    for (const p of prepared) {
      insertReturnItem.run(returnId, p.itemId, p.quantityMilli, p.ratePaisa, p.lineTotalPaisa, p.costUnitPaisa, p.costTotalPaisa);
      recordStockIn(db, {
        itemId: p.itemId,
        date: params.returnDate,
        movementType: 'sale_return',
        quantityMilli: p.quantityMilli,
        unitCostPaisa: p.costUnitPaisa,
        referenceType: 'sales_return',
        referenceId: returnId,
        referenceNo: returnNo,
        partyName: customer.name,
        notes: `Return against ${sale.invoice_no}: ${params.reason}`,
        userId: params.userId,
      });
    }

    const lines: Array<{ accountCode: string; debitPaisa?: number; creditPaisa?: number; description?: string }> = [
      { accountCode: ACCOUNT_CODES.SALES_RETURNS, debitPaisa: totalReturnPaisa, description: `Sales Return ${returnNo}` },
      { accountCode: ACCOUNT_CODES.ACCOUNTS_RECEIVABLE, creditPaisa: totalReturnPaisa, description: `AR credit for ${returnNo}` },
    ];
    if (totalCostReturnPaisa > 0) {
      lines.push({ accountCode: ACCOUNT_CODES.INVENTORY, debitPaisa: totalCostReturnPaisa, description: `Inventory returned ${returnNo}` });
      lines.push({ accountCode: ACCOUNT_CODES.COGS, creditPaisa: totalCostReturnPaisa, description: `COGS reversed ${returnNo}` });
    }
    if (params.refundMethod === 'cash') {
      lines.push({ accountCode: ACCOUNT_CODES.ACCOUNTS_RECEIVABLE, debitPaisa: totalReturnPaisa });
      lines.push({ accountCode: ACCOUNT_CODES.CASH, creditPaisa: totalReturnPaisa });
    } else if (params.refundMethod === 'bank') {
      lines.push({ accountCode: ACCOUNT_CODES.ACCOUNTS_RECEIVABLE, debitPaisa: totalReturnPaisa });
      lines.push({ accountCode: ACCOUNT_CODES.BANK, creditPaisa: totalReturnPaisa });
    }

    const jeId = postJournalEntry(db, {
      entryDate: params.returnDate,
      referenceType: 'sales_return',
      referenceId: returnId,
      referenceNo: returnNo,
      description: `Sales Return ${returnNo} for ${sale.invoice_no}`,
      createdBy: params.userId,
      lines,
    });

    db.prepare(`UPDATE sales_returns SET journal_entry_id = ? WHERE id = ?`).run(jeId, returnId);

    // Customer ledger credit for return
    const ctxNo = nextSequence(db, 'CTX', 'CTX');
    db.prepare(
      `INSERT INTO customer_transactions (
        tx_no, customer_id, tx_date, tx_type, debit_paisa, credit_paisa,
        reference_type, reference_id, reference_no, description, journal_entry_id, created_by
      ) VALUES (?, ?, ?, 'return', 0, ?, 'sales_return', ?, ?, ?, ?, ?)`
    ).run(ctxNo, customer.id, params.returnDate, totalReturnPaisa, returnId, returnNo, `Return on ${sale.invoice_no}`, jeId, params.userId ?? null);

    if (params.refundMethod === 'cash') {
      const cashAccId = params.accountId ?? 1;
      const cshNo = nextSequence(db, 'CSH', 'CSH');
      db.prepare(
        `INSERT INTO cash_transactions (
          tx_no, cash_account_id, tx_date, tx_type, amount_paisa, direction,
          party_type, party_id, party_name, reference_type, reference_id, reference_no,
          description, journal_entry_id, created_by
        ) VALUES (?, ?, ?, 'payment', ?, 'out', 'customer', ?, ?, 'sales_return', ?, ?, ?, ?, ?)`
      ).run(cshNo, cashAccId, params.returnDate, totalReturnPaisa, customer.id, customer.name, returnId, returnNo, `Refund for ${returnNo}`, jeId, params.userId ?? null);
    } else if (params.refundMethod === 'bank') {
      if (!params.accountId) throw new Error('Bank account required for bank refund');
      const bnkNo = nextSequence(db, 'BNK', 'BNK');
      db.prepare(
        `INSERT INTO bank_transactions (
          tx_no, bank_account_id, tx_date, tx_type, amount_paisa, direction,
          party_type, party_id, party_name, reference_type, reference_id, reference_no,
          description, journal_entry_id, created_by
        ) VALUES (?, ?, ?, 'payment', ?, 'out', 'customer', ?, ?, 'sales_return', ?, ?, ?, ?, ?)`
      ).run(bnkNo, params.accountId, params.returnDate, totalReturnPaisa, customer.id, customer.name, returnId, returnNo, `Refund for ${returnNo}`, jeId, params.userId ?? null);
    }

    logAudit(db, {
      userId: params.userId,
      username: params.username,
      action: 'CREATE',
      recordType: 'sales_return',
      recordId: returnId,
      referenceNo: returnNo,
      newValue: { saleId: sale.id, totalReturnPaisa, refundMethod: params.refundMethod },
    });

    return { returnId, returnNo, totalReturnPaisa };
  });

  return tx();
}
