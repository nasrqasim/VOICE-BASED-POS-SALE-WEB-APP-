import type Database from 'better-sqlite3';
import { ACCOUNT_CODES, postJournalEntry } from '@/lib/accounting/engine';
import { nextSequence } from '@/lib/accounting/sequences';
import { logAudit } from '@/lib/accounting/audit';
import { todayISO } from '@/lib/utils/money';

export function createCustomer(
  db: Database.Database,
  input: {
    name: string;
    phone?: string;
    cnic?: string;
    address?: string;
    openingBalancePaisa?: number;
    openingBalanceType?: 'due' | 'advance';
    notes?: string;
    userId?: number | null;
    username?: string;
  }
) {
  const tx = db.transaction(() => {
    const code = nextSequence(db, 'CUS', 'CUS', 4);
    const openAmt = Math.max(0, input.openingBalancePaisa ?? 0);
    const openType = input.openingBalanceType ?? 'due';

    const res = db
      .prepare(
        `INSERT INTO customers (code, name, phone, cnic, address, opening_balance_paisa, opening_balance_type, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        code,
        input.name.trim(),
        input.phone ?? '',
        input.cnic ?? '',
        input.address ?? '',
        openAmt,
        openType,
        input.notes ?? ''
      );

    const customerId = Number(res.lastInsertRowid);

    if (openAmt > 0) {
      const date = todayISO();
      const txNo = nextSequence(db, 'CTX', 'CTX');
      const isDue = openType === 'due';

      const jeId = postJournalEntry(db, {
        entryDate: date,
        referenceType: 'customer_opening',
        referenceId: customerId,
        referenceNo: code,
        description: `Opening balance for customer ${input.name}`,
        createdBy: input.userId,
        lines: isDue
          ? [
              { accountCode: ACCOUNT_CODES.ACCOUNTS_RECEIVABLE, debitPaisa: openAmt },
              { accountCode: ACCOUNT_CODES.OPENING_EQUITY, creditPaisa: openAmt },
            ]
          : [
              { accountCode: ACCOUNT_CODES.OPENING_EQUITY, debitPaisa: openAmt },
              { accountCode: ACCOUNT_CODES.ACCOUNTS_RECEIVABLE, creditPaisa: openAmt },
            ],
      });

      db.prepare(
        `INSERT INTO customer_transactions (
          tx_no, customer_id, tx_date, tx_type, debit_paisa, credit_paisa,
          reference_type, reference_id, reference_no, description, journal_entry_id, created_by
        ) VALUES (?, ?, ?, 'opening', ?, ?, 'customer_opening', ?, ?, ?, ?, ?)`
      ).run(
        txNo,
        customerId,
        date,
        isDue ? openAmt : 0,
        isDue ? 0 : openAmt,
        customerId,
        code,
        `Opening Balance (${isDue ? 'Receivable' : 'Advance'})`,
        jeId,
        input.userId ?? null
      );
    }

    logAudit(db, {
      userId: input.userId,
      username: input.username,
      action: 'CREATE',
      recordType: 'customer',
      recordId: customerId,
      referenceNo: code,
      newValue: { name: input.name, phone: input.phone, openingBalancePaisa: openAmt, openType },
    });

    return db.prepare(`SELECT * FROM customers WHERE id = ?`).get(customerId);
  });

  return tx();
}

export function getCustomerBalancePaisa(db: Database.Database, customerId: number): number {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(debit_paisa - credit_paisa), 0) as balance
       FROM customer_transactions
       WHERE customer_id = ?`
    )
    .get(customerId) as { balance: number };
  return row.balance;
}

export function createVendor(
  db: Database.Database,
  input: {
    name: string;
    phone?: string;
    cnic?: string;
    address?: string;
    openingBalancePaisa?: number;
    openingBalanceType?: 'payable' | 'advance';
    notes?: string;
    userId?: number | null;
    username?: string;
  }
) {
  const tx = db.transaction(() => {
    const code = nextSequence(db, 'VEN', 'VEN', 4);
    const openAmt = Math.max(0, input.openingBalancePaisa ?? 0);
    const openType = input.openingBalanceType ?? 'payable';

    const res = db
      .prepare(
        `INSERT INTO vendors (code, name, phone, cnic, address, opening_balance_paisa, opening_balance_type, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        code,
        input.name.trim(),
        input.phone ?? '',
        input.cnic ?? '',
        input.address ?? '',
        openAmt,
        openType,
        input.notes ?? ''
      );

    const vendorId = Number(res.lastInsertRowid);

    if (openAmt > 0) {
      const date = todayISO();
      const txNo = nextSequence(db, 'VTX', 'VTX');
      const isPayable = openType === 'payable';

      const jeId = postJournalEntry(db, {
        entryDate: date,
        referenceType: 'vendor_opening',
        referenceId: vendorId,
        referenceNo: code,
        description: `Opening balance for vendor ${input.name}`,
        createdBy: input.userId,
        lines: isPayable
          ? [
              { accountCode: ACCOUNT_CODES.OPENING_EQUITY, debitPaisa: openAmt },
              { accountCode: ACCOUNT_CODES.ACCOUNTS_PAYABLE, creditPaisa: openAmt },
            ]
          : [
              { accountCode: ACCOUNT_CODES.ACCOUNTS_PAYABLE, debitPaisa: openAmt },
              { accountCode: ACCOUNT_CODES.OPENING_EQUITY, creditPaisa: openAmt },
            ],
      });

      db.prepare(
        `INSERT INTO vendor_transactions (
          tx_no, vendor_id, tx_date, tx_type, debit_paisa, credit_paisa,
          reference_type, reference_id, reference_no, description, journal_entry_id, created_by
        ) VALUES (?, ?, ?, 'opening', ?, ?, 'vendor_opening', ?, ?, ?, ?, ?)`
      ).run(
        txNo,
        vendorId,
        date,
        isPayable ? 0 : openAmt,
        isPayable ? openAmt : 0,
        vendorId,
        code,
        `Opening Balance (${isPayable ? 'Payable' : 'Advance'})`,
        jeId,
        input.userId ?? null
      );
    }

    logAudit(db, {
      userId: input.userId,
      username: input.username,
      action: 'CREATE',
      recordType: 'vendor',
      recordId: vendorId,
      referenceNo: code,
      newValue: { name: input.name, phone: input.phone, openingBalancePaisa: openAmt, openType },
    });

    return db.prepare(`SELECT * FROM vendors WHERE id = ?`).get(vendorId);
  });

  return tx();
}

export function getVendorBalancePaisa(db: Database.Database, vendorId: number): number {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(credit_paisa - debit_paisa), 0) as balance
       FROM vendor_transactions
       WHERE vendor_id = ?`
    )
    .get(vendorId) as { balance: number };
  return row.balance;
}
