import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';

const bankSchema = z.object({
  bankName: z.string().min(1),
  accountTitle: z.string().min(1),
  accountNumber: z.string().min(1),
  branch: z.string().optional(),
  accountType: z.string().optional(),
  openingBalancePaisa: z.number().int().min(0).optional(),
  notes: z.string().optional(),
});

const cashSchema = z.object({
  name: z.string().min(1),
  openingBalancePaisa: z.number().int().min(0).optional(),
});

export async function GET(req: NextRequest) {
  return withAuth(undefined, () => {
    const db = getDb();
    const { searchParams } = new URL(req.url);
    const cashId = searchParams.get('cashAccountId');
    const bankId = searchParams.get('bankAccountId');
    const startDate = searchParams.get('startDate') || '';
    const endDate = searchParams.get('endDate') || '';

    const cashAccounts = db
      .prepare(
        `SELECT ca.*,
          ca.opening_balance_paisa + COALESCE((SELECT SUM(CASE WHEN direction='in' THEN amount_paisa ELSE -amount_paisa END) FROM cash_transactions ct WHERE ct.cash_account_id = ca.id), 0) as balance_paisa,
          COALESCE((SELECT SUM(amount_paisa) FROM cash_transactions ct WHERE ct.cash_account_id = ca.id AND ct.direction = 'in' AND ct.is_reversed = 0), 0) as total_in_paisa,
          COALESCE((SELECT SUM(amount_paisa) FROM cash_transactions ct WHERE ct.cash_account_id = ca.id AND ct.direction = 'out' AND ct.is_reversed = 0), 0) as total_out_paisa
         FROM cash_accounts ca WHERE ca.status = 'active' ORDER BY ca.is_default DESC, ca.id ASC`
      )
      .all();

    const bankAccounts = db
      .prepare(
        `SELECT ba.*,
          ba.opening_balance_paisa + COALESCE((SELECT SUM(CASE WHEN direction='in' THEN amount_paisa ELSE -amount_paisa END) FROM bank_transactions bt WHERE bt.bank_account_id = ba.id), 0) as balance_paisa,
          COALESCE((SELECT SUM(amount_paisa) FROM bank_transactions bt WHERE bt.bank_account_id = ba.id AND bt.direction = 'in' AND bt.is_reversed = 0), 0) as total_in_paisa,
          COALESCE((SELECT SUM(amount_paisa) FROM bank_transactions bt WHERE bt.bank_account_id = ba.id AND bt.direction = 'out' AND bt.is_reversed = 0), 0) as total_out_paisa
         FROM bank_accounts ba WHERE ba.status = 'active' ORDER BY ba.id ASC`
      )
      .all();

    let cashLedger: unknown[] = [];
    if (cashId) {
      const w = [`cash_account_id = ?`];
      const p: unknown[] = [Number(cashId)];
      if (startDate) { w.push(`tx_date >= ?`); p.push(startDate); }
      if (endDate) { w.push(`tx_date <= ?`); p.push(endDate); }
      const txs = db.prepare(`SELECT * FROM cash_transactions WHERE ${w.join(' AND ')} ORDER BY tx_date ASC, id ASC`).all(...p) as Array<{
        amount_paisa: number; direction: string; [k: string]: unknown;
      }>;
      const acc = db.prepare(`SELECT opening_balance_paisa FROM cash_accounts WHERE id = ?`).get(Number(cashId)) as { opening_balance_paisa: number } | undefined;
      let run = acc?.opening_balance_paisa ?? 0;
      cashLedger = txs.map((t) => {
        run += t.direction === 'in' ? t.amount_paisa : -t.amount_paisa;
        return { ...t, running_balance_paisa: run };
      });
    }

    let bankLedger: unknown[] = [];
    if (bankId) {
      const w = [`bank_account_id = ?`];
      const p: unknown[] = [Number(bankId)];
      if (startDate) { w.push(`tx_date >= ?`); p.push(startDate); }
      if (endDate) { w.push(`tx_date <= ?`); p.push(endDate); }
      const txs = db.prepare(`SELECT * FROM bank_transactions WHERE ${w.join(' AND ')} ORDER BY tx_date ASC, id ASC`).all(...p) as Array<{
        amount_paisa: number; direction: string; [k: string]: unknown;
      }>;
      const acc = db.prepare(`SELECT opening_balance_paisa FROM bank_accounts WHERE id = ?`).get(Number(bankId)) as { opening_balance_paisa: number } | undefined;
      let run = acc?.opening_balance_paisa ?? 0;
      bankLedger = txs.map((t) => {
        run += t.direction === 'in' ? t.amount_paisa : -t.amount_paisa;
        return { ...t, running_balance_paisa: run };
      });
    }

    return NextResponse.json({ cashAccounts, bankAccounts, cashLedger, bankLedger });
  });
}

export async function POST(req: NextRequest) {
  return withAuth('finance.manage', async () => {
    const raw = await req.json();
    const db = getDb();
    if (raw.type === 'cash') {
      const body = cashSchema.parse(raw);
      const r = db
        .prepare(`INSERT INTO cash_accounts (name, opening_balance_paisa) VALUES (?, ?)`)
        .run(body.name.trim(), body.openingBalancePaisa ?? 0);
      return NextResponse.json({ id: Number(r.lastInsertRowid) }, { status: 201 });
    }
    const body = bankSchema.parse(raw);
    const r = db
      .prepare(
        `INSERT INTO bank_accounts (bank_name, account_title, account_number, branch, account_type, opening_balance_paisa, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        body.bankName.trim(),
        body.accountTitle.trim(),
        body.accountNumber.trim(),
        body.branch ?? '',
        body.accountType ?? 'Current',
        body.openingBalancePaisa ?? 0,
        body.notes ?? ''
      );
    return NextResponse.json({ id: Number(r.lastInsertRowid) }, { status: 201 });
  });
}
