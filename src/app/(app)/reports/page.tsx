'use client';
import { useEffect, useState, useCallback } from 'react';
import { Printer, FileDown, FileSpreadsheet } from 'lucide-react';
import { PageHeader, Button, DateFilter, Table, Tr, Td, Badge } from '@/components/ui';
import { formatPKR, formatQty, todayISO } from '@/lib/utils/money';
import { exportTableToPDF, exportTableToExcel } from '@/lib/export/exports';
import { openA4TablePrintWindow } from '@/components/print/A4PrintUtils';
import { subscribeVoiceUIActions } from '@/lib/voice/ui-bridge';

type ReportTab = 'pnl' | 'sales' | 'purchases' | 'stock' | 'receivables' | 'payables' | 'cash_flow' | 'journal';

export default function ReportsPage() {
  const [tab, setTab] = useState<ReportTab>('pnl');
  const [startDate, setStartDate] = useState(`${todayISO().slice(0, 7)}-01`);
  const [endDate, setEndDate] = useState(todayISO());
  const [data, setData] = useState<Record<string, unknown>>({});
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    fetch(`/api/reports?type=${tab}&startDate=${startDate}&endDate=${endDate}`)
      .then((r) => r.json())
      .then(setData)
      .finally(() => setLoading(false));
  }, [tab, startDate, endDate]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    return subscribeVoiceUIActions((action) => {
      if (action.type === 'reports:select_tab') {
        setTab(action.tab);
      } else if (action.type === 'reports:print_report') {
        const cfg = getExportConfig();
        openA4TablePrintWindow({ companyName: 'Business ERP', subtitle: `${startDate} to ${endDate}`, ...cfg });
      } else if (action.type === 'reports:export_excel') {
        const cfg = getExportConfig();
        exportTableToExcel({ subtitle: `${startDate} to ${endDate}`, ...cfg, fileName: `${tab}-report.xlsx` });
      }
    });
  });

  const pnl = data.pnl as {
    grossItemSales: number; billedCharges: number; grossSales: number; salesReturns: number;
    netSales: number; cogs: number; grossProfit: number; operatingExpenses: number;
    payrollExpenses: number; shrinkageExpenses: number; totalExpenses: number; netProfit: number;
    expenseByCategory: Array<{ category_name: string; total_paisa: number }>;
  } | undefined;

  const cashFlow = data.cashFlow as {
    cashIn: number; cashOut: number; netCash: number; bankIn: number; bankOut: number; netBank: number; netTotal: number;
  } | undefined;

  const rows = (data.rows as Array<Record<string, unknown>>) || [];

  function getExportConfig() {
    if (tab === 'pnl' && pnl) {
      return {
        title: 'Profit & Loss Statement',
        headers: ['Account / Line Item', 'Amount (PKR)'],
        rows: [
          ['Gross Item Sales', formatPKR(pnl.grossItemSales)],
          ['Billed Freight & Other Charges', formatPKR(pnl.billedCharges)],
          ['Gross Sales', formatPKR(pnl.grossSales)],
          ['Less: Sales Returns', formatPKR(pnl.salesReturns)],
          ['Net Sales', formatPKR(pnl.netSales)],
          ['Less: Cost of Goods Sold (Weighted Avg)', formatPKR(pnl.cogs)],
          ['Gross Profit', formatPKR(pnl.grossProfit)],
          ['Operating Expenses', formatPKR(pnl.operatingExpenses)],
          ['Payroll Expenses', formatPKR(pnl.payrollExpenses)],
          ['Inventory Shrinkage / Damage', formatPKR(pnl.shrinkageExpenses)],
          ['Total Expenses', formatPKR(pnl.totalExpenses)],
          ['NET PROFIT / (LOSS)', formatPKR(pnl.netProfit)],
        ],
      };
    }
    if (tab === 'sales') {
      return {
        title: 'Sales Report',
        headers: ['Invoice #', 'Date', 'Customer', 'Total', 'Paid', 'Due', 'Status'],
        rows: rows.map((r) => [String(r.invoice_no), String(r.sale_date), String(r.customer_name), formatPKR(Number(r.grand_total_paisa)), formatPKR(Number(r.paid_paisa)), formatPKR(Number(r.due_paisa)), String(r.payment_status)]),
      };
    }
    if (tab === 'purchases') {
      return {
        title: 'Purchase Report',
        headers: ['Purchase #', 'Date', 'Vendor', 'Total', 'Paid', 'Due', 'Status'],
        rows: rows.map((r) => [String(r.purchase_no), String(r.purchase_date), String(r.vendor_name), formatPKR(Number(r.grand_total_paisa)), formatPKR(Number(r.paid_paisa)), formatPKR(Number(r.due_paisa)), String(r.payment_status)]),
      };
    }
    if (tab === 'stock') {
      return {
        title: 'Stock Valuation Report',
        headers: ['SKU', 'Item', 'Category', 'Stock', 'Avg Cost', 'Stock Value'],
        rows: rows.map((r) => [String(r.sku), String(r.name), String(r.category_name || 'General'), `${formatQty(Number(r.current_stock_milli))} ${r.unit_name}`, formatPKR(Number(r.avg_cost_paisa)), formatPKR(Number(r.stock_value_paisa))]),
      };
    }
    if (tab === 'receivables' || tab === 'payables') {
      return {
        title: tab === 'receivables' ? 'Customer Receivables Report' : 'Vendor Payables Report',
        headers: ['Code', 'Party Name', 'Phone', 'Balance'],
        rows: rows.map((r) => [String(r.code), String(r.name), String(r.phone || ''), formatPKR(Number(r.balance_paisa))]),
      };
    }
    return {
      title: 'General Journal Entries',
      headers: ['Entry #', 'Date', 'Type', 'Ref #', 'Description', 'Debit', 'Credit'],
      rows: rows.map((r) => [String(r.entry_no), String(r.entry_date), String(r.reference_type), String(r.reference_no || ''), String(r.description), formatPKR(Number(r.total_debit)), formatPKR(Number(r.total_credit))]),
    };
  }

  return (
    <div>
      <PageHeader
        title="Financial & Business Reports"
        subtitle="All figures derived directly from posted SQLite transactions & double-entry journal"
        actions={
          <>
            <Button variant="secondary" size="sm" icon={<Printer size={14} />}
              onClick={() => { const cfg = getExportConfig(); openA4TablePrintWindow({ companyName: 'Business ERP', subtitle: `${startDate} to ${endDate}`, ...cfg }); }}
            >A4 Print</Button>
            <Button variant="secondary" size="sm" icon={<FileDown size={14} />}
              onClick={() => { const cfg = getExportConfig(); exportTableToPDF({ subtitle: `${startDate} to ${endDate}`, ...cfg, fileName: `${tab}-report.pdf` }); }}
            >PDF</Button>
            <Button variant="secondary" size="sm" icon={<FileSpreadsheet size={14} />}
              onClick={() => { const cfg = getExportConfig(); exportTableToExcel({ subtitle: `${startDate} to ${endDate}`, ...cfg, fileName: `${tab}-report.xlsx` }); }}
            >Excel</Button>
          </>
        }
      />

      <div className="px-6 py-4 bg-white border-b flex flex-wrap gap-3 items-center justify-between" style={{ borderColor: 'var(--border)' }}>
        <div className="flex flex-wrap gap-1.5">
          {([
            ['pnl', 'Profit & Loss'],
            ['sales', 'Sales'],
            ['purchases', 'Purchases'],
            ['stock', 'Stock Valuation'],
            ['receivables', 'Receivables'],
            ['payables', 'Payables'],
            ['cash_flow', 'Cash Flow'],
            ['journal', 'Journal Entries'],
          ] as Array<[ReportTab, string]>).map(([k, label]) => (
            <Button key={k} size="sm" variant={tab === k ? 'primary' : 'secondary'} onClick={() => setTab(k)}>
              {label}
            </Button>
          ))}
        </div>
        <DateFilter startDate={startDate} endDate={endDate} onStartChange={setStartDate} onEndChange={setEndDate} />
      </div>

      <div className="p-6">
        {loading ? (
          <div className="text-center py-12 text-sm text-gray-500">Generating report…</div>
        ) : tab === 'pnl' && pnl ? (
          <div className="max-w-2xl bg-white rounded-xl border p-6 space-y-3" style={{ borderColor: 'var(--border)' }}>
            <h3 className="font-bold text-base" style={{ color: 'var(--navy)' }}>Profit &amp; Loss Statement ({startDate} to {endDate})</h3>
            <div className="divide-y text-sm">
              <div className="py-2 flex justify-between"><span>Gross Item Sales</span><span className="font-mono">{formatPKR(pnl.grossItemSales)}</span></div>
              <div className="py-2 flex justify-between"><span>Freight &amp; Billed Charges</span><span className="font-mono">{formatPKR(pnl.billedCharges)}</span></div>
              <div className="py-2 flex justify-between text-red-600"><span>Less: Sales Returns</span><span className="font-mono">-{formatPKR(pnl.salesReturns)}</span></div>
              <div className="py-2 flex justify-between font-semibold"><span>Net Sales</span><span className="font-mono">{formatPKR(pnl.netSales)}</span></div>
              <div className="py-2 flex justify-between text-red-600"><span>Less: Cost of Goods Sold (COGS)</span><span className="font-mono">-{formatPKR(pnl.cogs)}</span></div>
              <div className="py-2 flex justify-between font-bold text-indigo-700"><span>Gross Profit</span><span className="font-mono">{formatPKR(pnl.grossProfit)}</span></div>
              <div className="py-2 flex justify-between"><span>Operating Expenses</span><span className="font-mono">{formatPKR(pnl.operatingExpenses)}</span></div>
              <div className="py-2 flex justify-between"><span>Payroll Expenses</span><span className="font-mono">{formatPKR(pnl.payrollExpenses)}</span></div>
              <div className="py-2 flex justify-between"><span>Inventory Shrinkage / Damage</span><span className="font-mono">{formatPKR(pnl.shrinkageExpenses)}</span></div>
              <div className="py-3 flex justify-between font-bold text-lg" style={{ color: pnl.netProfit >= 0 ? 'var(--emerald)' : 'var(--danger)' }}>
                <span>Net Profit</span><span className="font-mono">{formatPKR(pnl.netProfit)}</span>
              </div>
            </div>
          </div>
        ) : tab === 'cash_flow' && cashFlow ? (
          <div className="max-w-xl bg-white rounded-xl border p-6 space-y-3 text-sm" style={{ borderColor: 'var(--border)' }}>
            <h3 className="font-bold text-base">Cash Flow Summary ({startDate} to {endDate})</h3>
            <div className="flex justify-between"><span>Cash Inflow</span><span className="font-mono text-emerald-700">{formatPKR(cashFlow.cashIn)}</span></div>
            <div className="flex justify-between"><span>Cash Outflow</span><span className="font-mono text-red-600">{formatPKR(cashFlow.cashOut)}</span></div>
            <div className="flex justify-between font-semibold border-b pb-2"><span>Net Cash Flow</span><span className="font-mono">{formatPKR(cashFlow.netCash)}</span></div>
            <div className="flex justify-between"><span>Bank Inflow</span><span className="font-mono text-emerald-700">{formatPKR(cashFlow.bankIn)}</span></div>
            <div className="flex justify-between"><span>Bank Outflow</span><span className="font-mono text-red-600">{formatPKR(cashFlow.bankOut)}</span></div>
            <div className="flex justify-between font-semibold border-b pb-2"><span>Net Bank Flow</span><span className="font-mono">{formatPKR(cashFlow.netBank)}</span></div>
            <div className="flex justify-between font-bold text-base pt-1"><span>Net Cash &amp; Bank Change</span><span className="font-mono">{formatPKR(cashFlow.netTotal)}</span></div>
          </div>
        ) : (
          <div className="bg-white rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
            <Table headers={getExportConfig().headers}>
              {getExportConfig().rows.map((r, i) => (
                <Tr key={i}>
                  {r.map((cell, j) => (
                    <Td key={j}>{j === r.length - 1 && tab === 'journal' ? <Badge label={String(cell)} color="green" /> : String(cell)}</Td>
                  ))}
                </Tr>
              ))}
            </Table>
          </div>
        )}
      </div>
    </div>
  );
}
