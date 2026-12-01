import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';
import { getProfitAndLoss } from '@/lib/services/reports.service';
import { todayISO } from '@/lib/utils/money';

export async function GET(req: NextRequest) {
  return withAuth('reports.view', () => {
    const db = getDb();
    const { searchParams } = new URL(req.url);
    const type = searchParams.get('type') || 'pnl';
    const startDate = searchParams.get('startDate') || `${todayISO().slice(0, 7)}-01`;
    const endDate = searchParams.get('endDate') || todayISO();

    if (type === 'pnl') {
      return NextResponse.json({ pnl: getProfitAndLoss(db, startDate, endDate) });
    }

    if (type === 'sales') {
      const rows = db
        .prepare(
          `SELECT s.*, c.name as customer_name
           FROM sales s JOIN customers c ON c.id = s.customer_id
           WHERE s.is_cancelled = 0 AND s.sale_date >= ? AND s.sale_date <= ?
           ORDER BY s.sale_date DESC, s.id DESC`
        )
        .all(startDate, endDate);
      return NextResponse.json({ rows });
    }

    if (type === 'purchases') {
      const rows = db
        .prepare(
          `SELECT p.*, v.name as vendor_name
           FROM purchases p JOIN vendors v ON v.id = p.vendor_id
           WHERE p.is_cancelled = 0 AND p.purchase_date >= ? AND p.purchase_date <= ?
           ORDER BY p.purchase_date DESC, p.id DESC`
        )
        .all(startDate, endDate);
      return NextResponse.json({ rows });
    }

    if (type === 'stock') {
      const rows = db
        .prepare(
          `SELECT i.*, ic.name as category_name,
            CAST(ROUND((i.current_stock_milli * i.avg_cost_paisa) / 1000.0) AS INTEGER) as stock_value_paisa
           FROM items i LEFT JOIN item_categories ic ON ic.id = i.category_id
           WHERE i.status = 'active'
           ORDER BY i.name ASC`
        )
        .all();
      return NextResponse.json({ rows });
    }

    if (type === 'stock_movements') {
      const rows = db
        .prepare(
          `SELECT sm.*, i.name as item_name, i.unit_name
           FROM stock_movements sm JOIN items i ON i.id = sm.item_id
           WHERE sm.movement_date >= ? AND sm.movement_date <= ?
           ORDER BY sm.movement_date DESC, sm.id DESC
           LIMIT 500`
        )
        .all(startDate, endDate);
      return NextResponse.json({ rows });
    }

    if (type === 'receivables') {
      const rows = db
        .prepare(
          `SELECT c.id, c.code, c.name, c.phone,
            COALESCE(SUM(ct.debit_paisa - ct.credit_paisa), 0) as balance_paisa
           FROM customers c
           LEFT JOIN customer_transactions ct ON ct.customer_id = c.id
           WHERE c.status = 'active'
           GROUP BY c.id
           HAVING balance_paisa != 0
           ORDER BY balance_paisa DESC`
        )
        .all();
      return NextResponse.json({ rows });
    }

    if (type === 'payables') {
      const rows = db
        .prepare(
          `SELECT v.id, v.code, v.name, v.phone,
            COALESCE(SUM(vt.credit_paisa - vt.debit_paisa), 0) as balance_paisa
           FROM vendors v
           LEFT JOIN vendor_transactions vt ON vt.vendor_id = v.id
           WHERE v.status = 'active'
           GROUP BY v.id
           HAVING balance_paisa != 0
           ORDER BY balance_paisa DESC`
        )
        .all();
      return NextResponse.json({ rows });
    }

    if (type === 'cash_flow') {
      const cashIn = (
        db
          .prepare(`SELECT COALESCE(SUM(amount_paisa), 0) as v FROM cash_transactions WHERE direction='in' AND is_reversed=0 AND tx_date >= ? AND tx_date <= ?`)
          .get(startDate, endDate) as { v: number }
      ).v;
      const cashOut = (
        db
          .prepare(`SELECT COALESCE(SUM(amount_paisa), 0) as v FROM cash_transactions WHERE direction='out' AND is_reversed=0 AND tx_date >= ? AND tx_date <= ?`)
          .get(startDate, endDate) as { v: number }
      ).v;
      const bankIn = (
        db
          .prepare(`SELECT COALESCE(SUM(amount_paisa), 0) as v FROM bank_transactions WHERE direction='in' AND is_reversed=0 AND tx_date >= ? AND tx_date <= ?`)
          .get(startDate, endDate) as { v: number }
      ).v;
      const bankOut = (
        db
          .prepare(`SELECT COALESCE(SUM(amount_paisa), 0) as v FROM bank_transactions WHERE direction='out' AND is_reversed=0 AND tx_date >= ? AND tx_date <= ?`)
          .get(startDate, endDate) as { v: number }
      ).v;
      return NextResponse.json({
        cashFlow: { cashIn, cashOut, netCash: cashIn - cashOut, bankIn, bankOut, netBank: bankIn - bankOut, netTotal: cashIn - cashOut + (bankIn - bankOut) },
      });
    }

    if (type === 'journal') {
      const rows = db
        .prepare(
          `SELECT je.*,
            (SELECT SUM(debit_paisa) FROM journal_entry_lines WHERE journal_entry_id = je.id) as total_debit,
            (SELECT SUM(credit_paisa) FROM journal_entry_lines WHERE journal_entry_id = je.id) as total_credit
           FROM journal_entries je
           WHERE je.entry_date >= ? AND je.entry_date <= ?
           ORDER BY je.id DESC LIMIT 300`
        )
        .all(startDate, endDate);
      return NextResponse.json({ rows });
    }

    return NextResponse.json({ error: 'Unknown report type' }, { status: 400 });
  });
}
