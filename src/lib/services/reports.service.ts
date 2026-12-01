import type Database from 'better-sqlite3';
import { ACCOUNT_CODES } from '@/lib/accounting/engine';
import { todayISO } from '@/lib/utils/money';

export function getProfitAndLoss(db: Database.Database, startDate: string, endDate: string) {
  const rows = db
    .prepare(
      `SELECT a.code, a.name, a.account_type,
              COALESCE(SUM(jel.debit_paisa), 0) as total_debit,
              COALESCE(SUM(jel.credit_paisa), 0) as total_credit
       FROM accounts a
       LEFT JOIN journal_entry_lines jel ON jel.account_id = a.id
       LEFT JOIN journal_entries je ON je.id = jel.journal_entry_id
         AND je.entry_date >= ? AND je.entry_date <= ?
       GROUP BY a.id`
    )
    .all(startDate, endDate) as Array<{
    code: string;
    name: string;
    account_type: string;
    total_debit: number;
    total_credit: number;
  }>;

  const byCode = new Map(rows.map((r) => [r.code, r]));
  const netCredit = (code: string) => {
    const r = byCode.get(code);
    return r ? r.total_credit - r.total_debit : 0;
  };
  const netDebit = (code: string) => {
    const r = byCode.get(code);
    return r ? r.total_debit - r.total_credit : 0;
  };

  const grossItemSales = netCredit(ACCOUNT_CODES.SALES_REVENUE);
  const billedCharges = netCredit(ACCOUNT_CODES.FREIGHT_REVENUE);
  const grossSales = grossItemSales + billedCharges;
  const salesReturns = netDebit(ACCOUNT_CODES.SALES_RETURNS);
  const netSales = grossSales - salesReturns;
  const cogs = netDebit(ACCOUNT_CODES.COGS);
  const grossProfit = netSales - cogs;

  const operatingExpenses = netDebit(ACCOUNT_CODES.OPERATING_EXPENSES);
  const payrollExpenses = netDebit(ACCOUNT_CODES.PAYROLL_EXPENSE);
  const shrinkageExpenses = netDebit(ACCOUNT_CODES.INVENTORY_SHRINKAGE);
  const totalExpenses = operatingExpenses + payrollExpenses + shrinkageExpenses;

  const netProfit = grossProfit - totalExpenses;

  // Expense breakdown by category from expenses table
  const expenseByCategory = db
    .prepare(
      `SELECT category_name, COALESCE(SUM(amount_paisa), 0) as total_paisa
       FROM expenses
       WHERE is_reversed = 0 AND expense_date >= ? AND expense_date <= ?
       GROUP BY category_name
       ORDER BY total_paisa DESC`
    )
    .all(startDate, endDate) as Array<{ category_name: string; total_paisa: number }>;

  return {
    startDate,
    endDate,
    grossItemSales,
    billedCharges,
    grossSales,
    salesReturns,
    netSales,
    cogs,
    grossProfit,
    operatingExpenses,
    payrollExpenses,
    shrinkageExpenses,
    totalExpenses,
    netProfit,
    expenseByCategory,
  };
}

export function getDashboardSummary(db: Database.Database) {
  const today = todayISO();
  const monthStart = `${today.slice(0, 7)}-01`;
  const yearStart = `${today.slice(0, 4)}-01-01`;

  const todaySales = (
    db
      .prepare(`SELECT COALESCE(SUM(grand_total_paisa), 0) as v FROM sales WHERE is_cancelled = 0 AND sale_date = ?`)
      .get(today) as { v: number }
  ).v;

  const monthlySales = (
    db
      .prepare(`SELECT COALESCE(SUM(grand_total_paisa), 0) as v FROM sales WHERE is_cancelled = 0 AND sale_date >= ?`)
      .get(monthStart) as { v: number }
  ).v;

  const yearlySales = (
    db
      .prepare(`SELECT COALESCE(SUM(grand_total_paisa), 0) as v FROM sales WHERE is_cancelled = 0 AND sale_date >= ?`)
      .get(yearStart) as { v: number }
  ).v;

  const todayPurchases = (
    db
      .prepare(`SELECT COALESCE(SUM(grand_total_paisa), 0) as v FROM purchases WHERE is_cancelled = 0 AND purchase_date = ?`)
      .get(today) as { v: number }
  ).v;

  const monthlyPurchases = (
    db
      .prepare(`SELECT COALESCE(SUM(grand_total_paisa), 0) as v FROM purchases WHERE is_cancelled = 0 AND purchase_date >= ?`)
      .get(monthStart) as { v: number }
  ).v;

  const pnlMonth = getProfitAndLoss(db, monthStart, today);

  // Cash in Hand (all active cash accounts)
  const cashOpening = (
    db.prepare(`SELECT COALESCE(SUM(opening_balance_paisa), 0) as v FROM cash_accounts WHERE status = 'active'`).get() as {
      v: number;
    }
  ).v;
  const cashNet = (
    db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount_paisa ELSE -amount_paisa END), 0) as v FROM cash_transactions`
      )
      .get() as { v: number }
  ).v;
  const cashInHand = cashOpening + cashNet;

  // Total Bank Balance
  const bankOpening = (
    db.prepare(`SELECT COALESCE(SUM(opening_balance_paisa), 0) as v FROM bank_accounts WHERE status = 'active'`).get() as {
      v: number;
    }
  ).v;
  const bankNet = (
    db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount_paisa ELSE -amount_paisa END), 0) as v FROM bank_transactions`
      )
      .get() as { v: number }
  ).v;
  const totalBankBalance = bankOpening + bankNet;

  // Customer Receivables (sum of positive customer balances)
  const customerReceivables = (
    db
      .prepare(
        `SELECT COALESCE(SUM(bal), 0) as v FROM (
          SELECT COALESCE(SUM(debit_paisa - credit_paisa), 0) as bal
          FROM customer_transactions
          GROUP BY customer_id
          HAVING bal > 0
        )`
      )
      .get() as { v: number }
  ).v;

  // Vendor Payables (sum of positive vendor balances)
  const vendorPayables = (
    db
      .prepare(
        `SELECT COALESCE(SUM(bal), 0) as v FROM (
          SELECT COALESCE(SUM(credit_paisa - debit_paisa), 0) as bal
          FROM vendor_transactions
          GROUP BY vendor_id
          HAVING bal > 0
        )`
      )
      .get() as { v: number }
  ).v;

  // Inventory Value
  const inventoryValue = (
    db
      .prepare(
        `SELECT COALESCE(SUM(CAST(ROUND((current_stock_milli * avg_cost_paisa) / 1000.0) AS INTEGER)), 0) as v
         FROM items WHERE status = 'active' AND current_stock_milli > 0`
      )
      .get() as { v: number }
  ).v;

  const lowStockItems = db
    .prepare(
      `SELECT id, sku, name, unit_name, current_stock_milli, low_stock_limit_milli
       FROM items
       WHERE status = 'active' AND current_stock_milli <= low_stock_limit_milli
       ORDER BY current_stock_milli ASC
       LIMIT 10`
    )
    .all();

  const totalLowStock = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM items WHERE status = 'active' AND current_stock_milli <= low_stock_limit_milli`
      )
      .get() as { c: number }
  ).c;

  const totalCustomers = (
    db.prepare(`SELECT COUNT(*) as c FROM customers WHERE status = 'active'`).get() as { c: number }
  ).c;

  const totalVendors = (
    db.prepare(`SELECT COUNT(*) as c FROM vendors WHERE status = 'active'`).get() as { c: number }
  ).c;

  const recentSales = db
    .prepare(
      `SELECT s.id, s.invoice_no, s.sale_date, c.name as customer_name, s.grand_total_paisa, s.paid_paisa, s.due_paisa, s.payment_status, s.source
       FROM sales s
       JOIN customers c ON c.id = s.customer_id
       WHERE s.is_cancelled = 0
       ORDER BY s.id DESC
       LIMIT 8`
    )
    .all();

  const recentPurchases = db
    .prepare(
      `SELECT p.id, p.purchase_no, p.purchase_date, v.name as vendor_name, p.grand_total_paisa, p.paid_paisa, p.due_paisa, p.payment_status
       FROM purchases p
       JOIN vendors v ON v.id = p.vendor_id
       WHERE p.is_cancelled = 0
       ORDER BY p.id DESC
       LIMIT 8`
    )
    .all();

  const topSellingItems = db
    .prepare(
      `SELECT si.item_id, si.item_name, si.unit_name,
              SUM(si.quantity_milli) as total_qty_milli,
              SUM(si.line_total_paisa) as total_revenue_paisa
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       WHERE s.is_cancelled = 0 AND s.sale_date >= ?
       GROUP BY si.item_id
       ORDER BY total_revenue_paisa DESC
       LIMIT 6`
    )
    .all(yearStart);

  const topCustomers = db
    .prepare(
      `SELECT c.id, c.name, c.phone,
              COALESCE(SUM(s.grand_total_paisa), 0) as total_sales_paisa,
              COALESCE((SELECT SUM(ct.debit_paisa - ct.credit_paisa) FROM customer_transactions ct WHERE ct.customer_id = c.id), 0) as balance_paisa
       FROM customers c
       LEFT JOIN sales s ON s.customer_id = c.id AND s.is_cancelled = 0
       WHERE c.status = 'active'
       GROUP BY c.id
       ORDER BY total_sales_paisa DESC
       LIMIT 6`
    )
    .all();

  // Monthly chart series for current year (1..12)
  const currentYear = today.slice(0, 4);
  const monthlyChart = db
    .prepare(
      `WITH months(m) AS (
        VALUES ('01'),('02'),('03'),('04'),('05'),('06'),('07'),('08'),('09'),('10'),('11'),('12')
      )
      SELECT
        months.m as month,
        COALESCE((SELECT SUM(grand_total_paisa) FROM sales WHERE is_cancelled = 0 AND strftime('%Y', sale_date) = ? AND strftime('%m', sale_date) = months.m), 0) as sales_paisa,
        COALESCE((SELECT SUM(grand_total_paisa) FROM purchases WHERE is_cancelled = 0 AND strftime('%Y', purchase_date) = ? AND strftime('%m', purchase_date) = months.m), 0) as purchases_paisa,
        COALESCE((SELECT SUM(amount_paisa) FROM expenses WHERE is_reversed = 0 AND strftime('%Y', expense_date) = ? AND strftime('%m', expense_date) = months.m), 0) as expenses_paisa
      FROM months
      ORDER BY months.m ASC`
    )
    .all(currentYear, currentYear, currentYear);

  return {
    kpis: {
      todaySales,
      monthlySales,
      yearlySales,
      todayPurchases,
      monthlyPurchases,
      totalExpenses: pnlMonth.totalExpenses,
      grossProfit: pnlMonth.grossProfit,
      netProfit: pnlMonth.netProfit,
      cashInHand,
      totalBankBalance,
      customerReceivables,
      vendorPayables,
      inventoryValue,
      lowStockCount: totalLowStock,
      totalCustomers,
      totalVendors,
    },
    lowStockItems,
    recentSales,
    recentPurchases,
    topSellingItems,
    topCustomers,
    monthlyChart,
  };
}
