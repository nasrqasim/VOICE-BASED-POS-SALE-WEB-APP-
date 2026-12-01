import type Database from 'better-sqlite3';
import { ACCOUNT_CODES, postJournalEntry } from '@/lib/accounting/engine';
import { nextSequence } from '@/lib/accounting/sequences';
import { logAudit } from '@/lib/accounting/audit';

export interface PartyVoucherInput {
  mode: 'cash_receipt' | 'cash_payment' | 'bank_receipt' | 'bank_payment';
  partyType: 'customer' | 'vendor';
  partyId: number;
  accountId: number;
  amountPaisa: number;
  txDate: string;
  referenceNo?: string;
  remarks?: string;
  idempotencyKey?: string;
  userId?: number | null;
  username?: string;
}

export function postPartyVoucher(db: Database.Database, input: PartyVoucherInput) {
  if (input.amountPaisa <= 0) throw new Error('Amount must be greater than zero');

  const tx = db.transaction(() => {
    if (input.idempotencyKey) {
      const existing = db
        .prepare(`SELECT response_json FROM idempotency_keys WHERE key = ?`)
        .get(input.idempotencyKey) as { response_json: string } | undefined;
      if (existing?.response_json) return JSON.parse(existing.response_json);
    }

    const isReceipt = input.mode === 'cash_receipt' || input.mode === 'bank_receipt';
    const isCash = input.mode === 'cash_receipt' || input.mode === 'cash_payment';

    const party =
      input.partyType === 'customer'
        ? (db.prepare(`SELECT id, name FROM customers WHERE id = ?`).get(input.partyId) as { id: number; name: string } | undefined)
        : (db.prepare(`SELECT id, name FROM vendors WHERE id = ?`).get(input.partyId) as { id: number; name: string } | undefined);

    if (!party) throw new Error(`${input.partyType} not found`);

    if (isCash) {
      const acc = db.prepare(`SELECT id, name FROM cash_accounts WHERE id = ?`).get(input.accountId);
      if (!acc) throw new Error('Cash account not found');
    } else {
      const acc = db.prepare(`SELECT id, bank_name FROM bank_accounts WHERE id = ?`).get(input.accountId);
      if (!acc) throw new Error('Bank account not found');
    }

    const txNo = isCash ? nextSequence(db, 'CSH', 'CSH') : nextSequence(db, 'BNK', 'BNK');
    const cashOrBankCode = isCash ? ACCOUNT_CODES.CASH : ACCOUNT_CODES.BANK;
    const partyControlCode =
      input.partyType === 'customer' ? ACCOUNT_CODES.ACCOUNTS_RECEIVABLE : ACCOUNT_CODES.ACCOUNTS_PAYABLE;

    const desc =
      input.remarks?.trim() ||
      `${isCash ? 'Cash' : 'Bank'} ${isReceipt ? 'Receipt from' : 'Payment to'} ${party.name}`;

    const jeId = postJournalEntry(db, {
      entryDate: input.txDate,
      referenceType: input.mode,
      referenceNo: txNo,
      description: desc,
      createdBy: input.userId,
      lines: isReceipt
        ? [
            { accountCode: cashOrBankCode, debitPaisa: input.amountPaisa, description: desc },
            { accountCode: partyControlCode, creditPaisa: input.amountPaisa, description: desc },
          ]
        : [
            { accountCode: partyControlCode, debitPaisa: input.amountPaisa, description: desc },
            { accountCode: cashOrBankCode, creditPaisa: input.amountPaisa, description: desc },
          ],
    });

    if (isCash) {
      db.prepare(
        `INSERT INTO cash_transactions (
          tx_no, cash_account_id, tx_date, tx_type, amount_paisa, direction,
          party_type, party_id, party_name, reference_type, reference_no, description, journal_entry_id, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        txNo,
        input.accountId,
        input.txDate,
        isReceipt ? 'receipt' : 'payment',
        input.amountPaisa,
        isReceipt ? 'in' : 'out',
        input.partyType,
        party.id,
        party.name,
        input.mode,
        input.referenceNo || txNo,
        desc,
        jeId,
        input.userId ?? null
      );
    } else {
      db.prepare(
        `INSERT INTO bank_transactions (
          tx_no, bank_account_id, tx_date, tx_type, amount_paisa, direction,
          party_type, party_id, party_name, reference_type, reference_no, description, journal_entry_id, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        txNo,
        input.accountId,
        input.txDate,
        isReceipt ? 'receipt' : 'payment',
        input.amountPaisa,
        isReceipt ? 'in' : 'out',
        input.partyType,
        party.id,
        party.name,
        input.mode,
        input.referenceNo || txNo,
        desc,
        jeId,
        input.userId ?? null
      );
    }

    if (input.partyType === 'customer') {
      const ctxNo = nextSequence(db, 'CTX', 'CTX');
      // Customer receipt -> Credit (reduces due); Customer payment/refund -> Debit (reduces advance / increases due)
      db.prepare(
        `INSERT INTO customer_transactions (
          tx_no, customer_id, tx_date, tx_type, debit_paisa, credit_paisa,
          reference_type, reference_no, description, journal_entry_id, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        ctxNo,
        party.id,
        input.txDate,
        isReceipt ? 'receipt' : 'adjustment',
        isReceipt ? 0 : input.amountPaisa,
        isReceipt ? input.amountPaisa : 0,
        input.mode,
        input.referenceNo || txNo,
        desc,
        jeId,
        input.userId ?? null
      );
    } else {
      const vtxNo = nextSequence(db, 'VTX', 'VTX');
      // Vendor payment -> Debit (reduces payable); Vendor receipt/refund -> Credit
      db.prepare(
        `INSERT INTO vendor_transactions (
          tx_no, vendor_id, tx_date, tx_type, debit_paisa, credit_paisa,
          reference_type, reference_no, description, journal_entry_id, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        vtxNo,
        party.id,
        input.txDate,
        isReceipt ? 'adjustment' : 'payment',
        isReceipt ? 0 : input.amountPaisa,
        isReceipt ? input.amountPaisa : 0,
        input.mode,
        input.referenceNo || txNo,
        desc,
        jeId,
        input.userId ?? null
      );
    }

    logAudit(db, {
      userId: input.userId,
      username: input.username,
      action: 'CREATE',
      recordType: input.mode,
      referenceNo: txNo,
      newValue: { partyType: input.partyType, partyId: party.id, amountPaisa: input.amountPaisa },
    });

    const result = { txNo, journalEntryId: jeId, amountPaisa: input.amountPaisa };
    if (input.idempotencyKey) {
      db.prepare(`INSERT OR REPLACE INTO idempotency_keys (key, endpoint, response_json) VALUES (?, ?, ?)`).run(
        input.idempotencyKey,
        input.mode,
        JSON.stringify(result)
      );
    }
    return result;
  });

  return tx();
}

export function createAccountTransfer(
  db: Database.Database,
  input: {
    transferDate: string;
    fromType: 'cash' | 'bank';
    fromAccountId: number;
    toType: 'cash' | 'bank';
    toAccountId: number;
    amountPaisa: number;
    referenceNo?: string;
    description?: string;
    userId?: number | null;
    username?: string;
  }
) {
  if (input.amountPaisa <= 0) throw new Error('Transfer amount must be greater than zero');
  if (input.fromType === input.toType && input.fromAccountId === input.toAccountId) {
    throw new Error('Source and destination accounts cannot be the same');
  }

  const tx = db.transaction(() => {
    const transferNo = nextSequence(db, 'TRF', 'TRF');
    const desc = input.description?.trim() || `Transfer ${transferNo}`;

    const fromCode = input.fromType === 'cash' ? ACCOUNT_CODES.CASH : ACCOUNT_CODES.BANK;
    const toCode = input.toType === 'cash' ? ACCOUNT_CODES.CASH : ACCOUNT_CODES.BANK;

    const jeId = postJournalEntry(db, {
      entryDate: input.transferDate,
      referenceType: 'account_transfer',
      referenceNo: transferNo,
      description: desc,
      createdBy: input.userId,
      lines: [
        { accountCode: toCode, debitPaisa: input.amountPaisa, description: `Transfer In (${transferNo})` },
        { accountCode: fromCode, creditPaisa: input.amountPaisa, description: `Transfer Out (${transferNo})` },
      ],
    });

    const res = db
      .prepare(
        `INSERT INTO account_transfers (
          transfer_no, transfer_date, from_type, from_account_id, to_type, to_account_id,
          amount_paisa, reference_no, description, journal_entry_id, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        transferNo,
        input.transferDate,
        input.fromType,
        input.fromAccountId,
        input.toType,
        input.toAccountId,
        input.amountPaisa,
        input.referenceNo || transferNo,
        desc,
        jeId,
        input.userId ?? null
      );
    const transferId = Number(res.lastInsertRowid);

    if (input.fromType === 'cash') {
      const cshNo = nextSequence(db, 'CSH', 'CSH');
      db.prepare(
        `INSERT INTO cash_transactions (
          tx_no, cash_account_id, tx_date, tx_type, amount_paisa, direction,
          reference_type, reference_id, reference_no, description, journal_entry_id, created_by
        ) VALUES (?, ?, ?, 'transfer_out', ?, 'out', 'account_transfer', ?, ?, ?, ?, ?)`
      ).run(cshNo, input.fromAccountId, input.transferDate, input.amountPaisa, transferId, transferNo, desc, jeId, input.userId ?? null);
    } else {
      const bnkNo = nextSequence(db, 'BNK', 'BNK');
      db.prepare(
        `INSERT INTO bank_transactions (
          tx_no, bank_account_id, tx_date, tx_type, amount_paisa, direction,
          reference_type, reference_id, reference_no, description, journal_entry_id, created_by
        ) VALUES (?, ?, ?, 'transfer_out', ?, 'out', 'account_transfer', ?, ?, ?, ?, ?)`
      ).run(bnkNo, input.fromAccountId, input.transferDate, input.amountPaisa, transferId, transferNo, desc, jeId, input.userId ?? null);
    }

    if (input.toType === 'cash') {
      const cshNo = nextSequence(db, 'CSH', 'CSH');
      db.prepare(
        `INSERT INTO cash_transactions (
          tx_no, cash_account_id, tx_date, tx_type, amount_paisa, direction,
          reference_type, reference_id, reference_no, description, journal_entry_id, created_by
        ) VALUES (?, ?, ?, 'transfer_in', ?, 'in', 'account_transfer', ?, ?, ?, ?, ?)`
      ).run(cshNo, input.toAccountId, input.transferDate, input.amountPaisa, transferId, transferNo, desc, jeId, input.userId ?? null);
    } else {
      const bnkNo = nextSequence(db, 'BNK', 'BNK');
      db.prepare(
        `INSERT INTO bank_transactions (
          tx_no, bank_account_id, tx_date, tx_type, amount_paisa, direction,
          reference_type, reference_id, reference_no, description, journal_entry_id, created_by
        ) VALUES (?, ?, ?, 'transfer_in', ?, 'in', 'account_transfer', ?, ?, ?, ?, ?)`
      ).run(bnkNo, input.toAccountId, input.transferDate, input.amountPaisa, transferId, transferNo, desc, jeId, input.userId ?? null);
    }

    logAudit(db, {
      userId: input.userId,
      username: input.username,
      action: 'CREATE',
      recordType: 'account_transfer',
      recordId: transferId,
      referenceNo: transferNo,
      newValue: { fromType: input.fromType, toType: input.toType, amountPaisa: input.amountPaisa },
    });

    return { transferId, transferNo };
  });

  return tx();
}

export function createExpense(
  db: Database.Database,
  input: {
    categoryId: number;
    expenseDate: string;
    amountPaisa: number;
    paymentMethod: 'cash' | 'bank';
    accountId: number;
    referenceNo?: string;
    description?: string;
    userId?: number | null;
    username?: string;
  }
) {
  if (input.amountPaisa <= 0) throw new Error('Expense amount must be greater than zero');

  const tx = db.transaction(() => {
    const cat = db.prepare(`SELECT id, name FROM expense_categories WHERE id = ?`).get(input.categoryId) as
      | { id: number; name: string }
      | undefined;
    if (!cat) throw new Error('Expense category not found');

    const expenseNo = nextSequence(db, 'EXP', 'EXP');
    const desc = input.description?.trim() || `${cat.name} Expense`;

    const jeId = postJournalEntry(db, {
      entryDate: input.expenseDate,
      referenceType: 'expense',
      referenceNo: expenseNo,
      description: `${cat.name}: ${desc}`,
      createdBy: input.userId,
      lines: [
        { accountCode: ACCOUNT_CODES.OPERATING_EXPENSES, debitPaisa: input.amountPaisa, description: `${cat.name}: ${desc}` },
        {
          accountCode: input.paymentMethod === 'cash' ? ACCOUNT_CODES.CASH : ACCOUNT_CODES.BANK,
          creditPaisa: input.amountPaisa,
          description: `Paid for ${expenseNo}`,
        },
      ],
    });

    const res = db
      .prepare(
        `INSERT INTO expenses (
          expense_no, category_id, category_name, expense_date, amount_paisa,
          payment_method, account_id, reference_no, description, journal_entry_id, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        expenseNo,
        cat.id,
        cat.name,
        input.expenseDate,
        input.amountPaisa,
        input.paymentMethod,
        input.accountId,
        input.referenceNo || expenseNo,
        desc,
        jeId,
        input.userId ?? null
      );

    const expenseId = Number(res.lastInsertRowid);

    if (input.paymentMethod === 'cash') {
      const cshNo = nextSequence(db, 'CSH', 'CSH');
      db.prepare(
        `INSERT INTO cash_transactions (
          tx_no, cash_account_id, tx_date, tx_type, amount_paisa, direction,
          reference_type, reference_id, reference_no, description, journal_entry_id, created_by
        ) VALUES (?, ?, ?, 'expense', ?, 'out', 'expense', ?, ?, ?, ?, ?)`
      ).run(cshNo, input.accountId, input.expenseDate, input.amountPaisa, expenseId, expenseNo, `${cat.name}: ${desc}`, jeId, input.userId ?? null);
    } else {
      const bnkNo = nextSequence(db, 'BNK', 'BNK');
      db.prepare(
        `INSERT INTO bank_transactions (
          tx_no, bank_account_id, tx_date, tx_type, amount_paisa, direction,
          reference_type, reference_id, reference_no, description, journal_entry_id, created_by
        ) VALUES (?, ?, ?, 'expense', ?, 'out', 'expense', ?, ?, ?, ?, ?)`
      ).run(bnkNo, input.accountId, input.expenseDate, input.amountPaisa, expenseId, expenseNo, `${cat.name}: ${desc}`, jeId, input.userId ?? null);
    }

    logAudit(db, {
      userId: input.userId,
      username: input.username,
      action: 'CREATE',
      recordType: 'expense',
      recordId: expenseId,
      referenceNo: expenseNo,
      newValue: { category: cat.name, amountPaisa: input.amountPaisa, paymentMethod: input.paymentMethod },
    });

    return { expenseId, expenseNo };
  });

  return tx();
}

export function getCashAccountBalancePaisa(db: Database.Database, cashAccountId: number): number {
  const acc = db.prepare(`SELECT opening_balance_paisa FROM cash_accounts WHERE id = ?`).get(cashAccountId) as
    | { opening_balance_paisa: number }
    | undefined;
  const mov = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount_paisa ELSE -amount_paisa END), 0) as net
       FROM cash_transactions WHERE cash_account_id = ?`
    )
    .get(cashAccountId) as { net: number };
  return (acc?.opening_balance_paisa ?? 0) + mov.net;
}

export function getBankAccountBalancePaisa(db: Database.Database, bankAccountId: number): number {
  const acc = db.prepare(`SELECT opening_balance_paisa FROM bank_accounts WHERE id = ?`).get(bankAccountId) as
    | { opening_balance_paisa: number }
    | undefined;
  const mov = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount_paisa ELSE -amount_paisa END), 0) as net
       FROM bank_transactions WHERE bank_account_id = ?`
    )
    .get(bankAccountId) as { net: number };
  return (acc?.opening_balance_paisa ?? 0) + mov.net;
}
