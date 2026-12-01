import type Database from 'better-sqlite3';
import { nextSequence } from './sequences';

export const ACCOUNT_CODES = {
  CASH: '1001',
  BANK: '1002',
  ACCOUNTS_RECEIVABLE: '1100',
  INVENTORY: '1200',
  ACCOUNTS_PAYABLE: '2001',
  SALARIES_PAYABLE: '2200',
  OPENING_EQUITY: '3001',
  SALES_REVENUE: '4001',
  SALES_RETURNS: '4002',
  FREIGHT_REVENUE: '4003',
  COGS: '5001',
  OPERATING_EXPENSES: '5100',
  PAYROLL_EXPENSE: '5200',
  INVENTORY_SHRINKAGE: '5300',
} as const;

export interface JournalLineInput {
  accountCode: string;
  debitPaisa?: number;
  creditPaisa?: number;
  description?: string;
}

export interface PostJournalInput {
  entryDate: string;
  referenceType: string;
  referenceId?: number | null;
  referenceNo?: string | null;
  description: string;
  createdBy?: number | null;
  lines: JournalLineInput[];
}

export function getAccountIdByCode(db: Database.Database, code: string): number {
  const row = db.prepare(`SELECT id FROM accounts WHERE code = ?`).get(code) as { id: number } | undefined;
  if (!row) {
    throw new Error(`Accounting configuration error: Account code ${code} not found`);
  }
  return row.id;
}

/**
 * Posts a strictly balanced double-entry journal entry.
 * Must be called inside an active SQLite transaction.
 */
export function postJournalEntry(db: Database.Database, input: PostJournalInput): number {
  const validLines = input.lines.filter((l) => (l.debitPaisa ?? 0) > 0 || (l.creditPaisa ?? 0) > 0);
  if (validLines.length === 0) {
    throw new Error('Cannot post an empty journal entry');
  }

  let totalDebit = 0;
  let totalCredit = 0;

  for (const line of validLines) {
    const d = line.debitPaisa ?? 0;
    const c = line.creditPaisa ?? 0;
    if (d < 0 || c < 0) {
      throw new Error('Journal entry line amounts cannot be negative');
    }
    if (d > 0 && c > 0) {
      throw new Error('Journal entry line cannot have both debit and credit');
    }
    totalDebit += d;
    totalCredit += c;
  }

  if (totalDebit !== totalCredit) {
    throw new Error(
      `Unbalanced journal entry (${input.referenceType} ${input.referenceNo || ''}): Debit=${totalDebit} != Credit=${totalCredit}`
    );
  }

  const entryNo = nextSequence(db, 'JRN', 'JRN');
  const res = db
    .prepare(
      `INSERT INTO journal_entries (entry_no, entry_date, reference_type, reference_id, reference_no, description, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      entryNo,
      input.entryDate,
      input.referenceType,
      input.referenceId ?? null,
      input.referenceNo ?? null,
      input.description,
      input.createdBy ?? null
    );

  const journalEntryId = Number(res.lastInsertRowid);
  const insertLine = db.prepare(
    `INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit_paisa, credit_paisa, description)
     VALUES (?, ?, ?, ?, ?)`
  );

  for (const line of validLines) {
    const accountId = getAccountIdByCode(db, line.accountCode);
    insertLine.run(
      journalEntryId,
      accountId,
      line.debitPaisa ?? 0,
      line.creditPaisa ?? 0,
      line.description ?? input.description
    );
  }

  return journalEntryId;
}

/**
 * Reverses an existing journal entry by creating an equal-and-opposite entry.
 */
export function reverseJournalEntry(
  db: Database.Database,
  originalEntryId: number,
  reversalDate: string,
  reason: string,
  createdBy?: number | null
): number {
  const original = db.prepare(`SELECT * FROM journal_entries WHERE id = ?`).get(originalEntryId) as
    | { id: number; entry_no: string; reference_type: string; reference_id: number | null; reference_no: string | null }
    | undefined;

  if (!original) {
    throw new Error(`Journal entry ${originalEntryId} not found for reversal`);
  }

  const lines = db
    .prepare(`SELECT account_id, debit_paisa, credit_paisa, description FROM journal_entry_lines WHERE journal_entry_id = ?`)
    .all(originalEntryId) as { account_id: number; debit_paisa: number; credit_paisa: number; description: string }[];

  const entryNo = nextSequence(db, 'JRN', 'JRN');
  const res = db
    .prepare(
      `INSERT INTO journal_entries (entry_no, entry_date, reference_type, reference_id, reference_no, description, is_reversal, reversed_entry_id, created_by)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`
    )
    .run(
      entryNo,
      reversalDate,
      `${original.reference_type}_reversal`,
      original.reference_id,
      original.reference_no,
      `Reversal of ${original.entry_no}: ${reason}`,
      originalEntryId,
      createdBy ?? null
    );

  const reversalId = Number(res.lastInsertRowid);
  const insertLine = db.prepare(
    `INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit_paisa, credit_paisa, description)
     VALUES (?, ?, ?, ?, ?)`
  );

  for (const l of lines) {
    insertLine.run(reversalId, l.account_id, l.credit_paisa, l.debit_paisa, `Reversal: ${l.description || ''}`);
  }

  return reversalId;
}
