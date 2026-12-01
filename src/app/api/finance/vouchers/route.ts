import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';
import { postPartyVoucher } from '@/lib/services/finance.service';

const voucherSchema = z.object({
  mode: z.enum(['cash_receipt', 'cash_payment', 'bank_receipt', 'bank_payment']),
  partyType: z.enum(['customer', 'vendor']),
  partyId: z.number().int().positive(),
  accountId: z.number().int().positive(),
  amountPaisa: z.number().int().positive(),
  txDate: z.string().min(10),
  referenceNo: z.string().optional(),
  remarks: z.string().optional(),
  idempotencyKey: z.string().optional(),
});

export async function GET(req: NextRequest) {
  return withAuth('finance.manage', () => {
    const db = getDb();
    const { searchParams } = new URL(req.url);
    const mode = searchParams.get('mode') || '';
    const isBank = mode.startsWith('bank');
    const table = isBank ? 'bank_transactions' : 'cash_transactions';
    const accJoin = isBank
      ? 'LEFT JOIN bank_accounts acc ON acc.id = t.bank_account_id'
      : 'LEFT JOIN cash_accounts acc ON acc.id = t.cash_account_id';
    const accCol = isBank ? 'acc.bank_name || " - " || acc.account_title as account_name' : 'acc.name as account_name';

    const where = mode ? `WHERE t.reference_type = ?` : `WHERE t.reference_type IN ('cash_receipt', 'cash_payment', 'bank_receipt', 'bank_payment')`;
    const params = mode ? [mode] : [];

    const rows = db
      .prepare(
        `SELECT t.*, ${accCol}
         FROM ${table} t
         ${accJoin}
         ${where}
         ORDER BY t.id DESC
         LIMIT 200`
      )
      .all(...params);

    return NextResponse.json({ rows });
  });
}

export async function POST(req: NextRequest) {
  return withAuth('finance.manage', async (user) => {
    const body = voucherSchema.parse(await req.json());
    const db = getDb();
    const res = postPartyVoucher(db, {
      ...body,
      userId: user.id,
      username: user.username,
    });
    return NextResponse.json(res, { status: 201 });
  });
}
