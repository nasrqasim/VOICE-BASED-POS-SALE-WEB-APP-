import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withAuth(undefined, async () => {
    const { id } = await context.params;
    const vendorId = Number(id);
    const db = getDb();

    const vendor = db.prepare(`SELECT * FROM vendors WHERE id = ?`).get(vendorId);
    if (!vendor) return NextResponse.json({ error: 'Vendor not found' }, { status: 404 });

    const { searchParams } = new URL(req.url);
    const startDate = searchParams.get('startDate') || '';
    const endDate = searchParams.get('endDate') || '';
    const search = (searchParams.get('search') || '').trim();

    let priorBalancePaisa = 0;
    if (startDate) {
      priorBalancePaisa = (
        db
          .prepare(
            `SELECT COALESCE(SUM(credit_paisa - debit_paisa), 0) as bal
             FROM vendor_transactions
             WHERE vendor_id = ? AND tx_date < ?`
          )
          .get(vendorId, startDate) as { bal: number }
      ).bal;
    }

    const where = [`vendor_id = ?`];
    const params: unknown[] = [vendorId];
    if (startDate) {
      where.push(`tx_date >= ?`);
      params.push(startDate);
    }
    if (endDate) {
      where.push(`tx_date <= ?`);
      params.push(endDate);
    }
    if (search) {
      where.push(`(reference_no LIKE ? OR description LIKE ? OR tx_no LIKE ?)`);
      const q = `%${search}%`;
      params.push(q, q, q);
    }

    const transactions = db
      .prepare(
        `SELECT * FROM vendor_transactions
         WHERE ${where.join(' AND ')}
         ORDER BY tx_date ASC, id ASC`
      )
      .all(...params) as Array<{
      id: number;
      tx_no: string;
      tx_date: string;
      tx_type: string;
      debit_paisa: number;
      credit_paisa: number;
      reference_type: string;
      reference_id: number | null;
      reference_no: string | null;
      description: string;
      is_reversed: number;
    }>;

    let running = priorBalancePaisa;
    const rowsWithRunning = transactions.map((t) => {
      running += t.credit_paisa - t.debit_paisa;
      return { ...t, running_balance_paisa: running };
    });

    const summary = db
      .prepare(
        `SELECT
          COALESCE(SUM(CASE WHEN tx_type = 'opening' THEN credit_paisa - debit_paisa ELSE 0 END), 0) as opening_paisa,
          COALESCE(SUM(CASE WHEN tx_type = 'purchase' AND is_reversed = 0 THEN credit_paisa ELSE 0 END), 0) as total_purchases_paisa,
          COALESCE(SUM(CASE WHEN tx_type = 'payment' AND is_reversed = 0 THEN debit_paisa ELSE 0 END), 0) as total_payments_paisa,
          COALESCE(SUM(CASE WHEN tx_type = 'return' THEN debit_paisa ELSE 0 END), 0) as total_returns_paisa,
          COALESCE(SUM(debit_paisa), 0) as total_debit_paisa,
          COALESCE(SUM(credit_paisa), 0) as total_credit_paisa,
          COALESCE(SUM(credit_paisa - debit_paisa), 0) as current_balance_paisa
         FROM vendor_transactions
         WHERE vendor_id = ?`
      )
      .get(vendorId);

    return NextResponse.json({
      vendor,
      priorBalancePaisa,
      transactions: rowsWithRunning,
      summary,
    });
  });
}
