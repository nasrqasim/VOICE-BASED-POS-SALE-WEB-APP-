import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withAuth(undefined, async () => {
    const { id } = await context.params;
    const customerId = Number(id);
    const db = getDb();

    const customer = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(customerId);
    if (!customer) return NextResponse.json({ error: 'Customer not found' }, { status: 404 });

    const { searchParams } = new URL(req.url);
    const startDate = searchParams.get('startDate') || '';
    const endDate = searchParams.get('endDate') || '';
    const search = (searchParams.get('search') || '').trim();

    // Calculate opening balance prior to startDate if startDate filter is applied
    let priorBalancePaisa = 0;
    if (startDate) {
      priorBalancePaisa = (
        db
          .prepare(
            `SELECT COALESCE(SUM(debit_paisa - credit_paisa), 0) as bal
             FROM customer_transactions
             WHERE customer_id = ? AND tx_date < ?`
          )
          .get(customerId, startDate) as { bal: number }
      ).bal;
    }

    const where = [`customer_id = ?`];
    const params: unknown[] = [customerId];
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
        `SELECT * FROM customer_transactions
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
      running += t.debit_paisa - t.credit_paisa;
      return { ...t, running_balance_paisa: running };
    });

    const summary = db
      .prepare(
        `SELECT
          COALESCE(SUM(CASE WHEN tx_type = 'opening' THEN debit_paisa - credit_paisa ELSE 0 END), 0) as opening_paisa,
          COALESCE(SUM(CASE WHEN tx_type = 'sale' AND is_reversed = 0 THEN debit_paisa ELSE 0 END), 0) as total_sales_paisa,
          COALESCE(SUM(CASE WHEN tx_type = 'receipt' AND is_reversed = 0 THEN credit_paisa ELSE 0 END), 0) as total_receipts_paisa,
          COALESCE(SUM(CASE WHEN tx_type = 'return' THEN credit_paisa ELSE 0 END), 0) as total_returns_paisa,
          COALESCE(SUM(debit_paisa), 0) as total_debit_paisa,
          COALESCE(SUM(credit_paisa), 0) as total_credit_paisa,
          COALESCE(SUM(debit_paisa - credit_paisa), 0) as current_balance_paisa
         FROM customer_transactions
         WHERE customer_id = ?`
      )
      .get(customerId);

    return NextResponse.json({
      customer,
      priorBalancePaisa,
      transactions: rowsWithRunning,
      summary,
    });
  });
}
