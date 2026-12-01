'use client';
import { useEffect, useState } from 'react';
import {
  TrendingUp, TrendingDown, Package, Users, Building2,
  Wallet, Landmark, AlertTriangle, ShoppingCart, FileText,
  DollarSign, BarChart3
} from 'lucide-react';
import { KpiCard, Badge, paymentStatusBadge, AmountCell } from '@/components/ui';
import { formatPKR, formatQty } from '@/lib/utils/money';

interface DashData {
  kpis: {
    todaySales: number; monthlySales: number; yearlySales: number;
    todayPurchases: number; monthlyPurchases: number; totalExpenses: number;
    grossProfit: number; netProfit: number; cashInHand: number;
    totalBankBalance: number; customerReceivables: number; vendorPayables: number;
    inventoryValue: number; lowStockCount: number; totalCustomers: number; totalVendors: number;
  };
  lowStockItems: Array<{ id: number; name: string; unit_name: string; current_stock_milli: number; low_stock_limit_milli: number }>;
  recentSales: Array<{ id: number; invoice_no: string; sale_date: string; customer_name: string; grand_total_paisa: number; payment_status: string; source: string }>;
  recentPurchases: Array<{ id: number; purchase_no: string; purchase_date: string; vendor_name: string; grand_total_paisa: number; payment_status: string }>;
  topSellingItems: Array<{ item_name: string; unit_name: string; total_qty_milli: number; total_revenue_paisa: number }>;
  topCustomers: Array<{ id: number; name: string; total_sales_paisa: number; balance_paisa: number }>;
}

export default function DashboardPage() {
  const [data, setData] = useState<DashData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/dashboard')
      .then((r) => r.json())
      .then(setData)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center">
          <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Loading dashboard…</p>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="p-6 text-center">
        <p className="text-sm" style={{ color: 'var(--danger)' }}>Failed to load dashboard data.</p>
      </div>
    );
  }

  const { kpis } = data;

  return (
    <div className="p-6 space-y-6">
      {/* KPI Grid */}
      <div>
        <h2 className="text-sm font-semibold mb-3 uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
          Today &amp; Month
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
          <KpiCard title="Today Sales" valuePaisa={kpis.todaySales} icon={<ShoppingCart size={16} />} color="var(--indigo)" href="/sales" />
          <KpiCard title="Monthly Sales" valuePaisa={kpis.monthlySales} icon={<TrendingUp size={16} />} color="var(--indigo)" href="/sales" />
          <KpiCard title="Monthly Purchases" valuePaisa={kpis.monthlyPurchases} icon={<Package size={16} />} color="#7C3AED" href="/purchases" />
          <KpiCard title="Gross Profit" valuePaisa={kpis.grossProfit} icon={<BarChart3 size={16} />} color="var(--emerald)" href="/reports" />
          <KpiCard title="Net Profit" valuePaisa={kpis.netProfit} icon={<TrendingUp size={16} />} color={kpis.netProfit >= 0 ? 'var(--emerald)' : 'var(--danger)'} href="/reports" />
        </div>
      </div>

      {/* Financial Position */}
      <div>
        <h2 className="text-sm font-semibold mb-3 uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
          Financial Position
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          <KpiCard title="Cash in Hand" valuePaisa={kpis.cashInHand} icon={<Wallet size={16} />} color="#0891B2" href="/finance/cash" />
          <KpiCard title="Bank Balance" valuePaisa={kpis.totalBankBalance} icon={<Landmark size={16} />} color="#0284C7" href="/finance/banks" />
          <KpiCard title="Receivables" valuePaisa={kpis.customerReceivables} icon={<Users size={16} />} color="var(--danger)" href="/customers/ledgers" />
          <KpiCard title="Payables" valuePaisa={kpis.vendorPayables} icon={<Building2 size={16} />} color="#7C3AED" href="/vendors/ledgers" />
        </div>
      </div>

      {/* Inventory & People */}
      <div>
        <h2 className="text-sm font-semibold mb-3 uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
          Inventory &amp; People
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <KpiCard title="Inventory Value" valuePaisa={kpis.inventoryValue} icon={<Package size={16} />} color="#D97706" href="/stock" />
          <KpiCard title="Total Expenses (Month)" valuePaisa={kpis.totalExpenses} icon={<DollarSign size={16} />} color="var(--danger)" href="/finance/expenses" />
          <div className="bg-white rounded-xl border p-4" style={{ borderColor: 'var(--border)' }}>
            <p className="text-xs font-medium uppercase tracking-wide mb-2" style={{ color: 'var(--text-secondary)' }}>Customers</p>
            <p className="text-2xl font-bold" style={{ color: 'var(--navy)' }}>{kpis.totalCustomers}</p>
            <a href="/customers" className="text-xs mt-1 hover:underline" style={{ color: 'var(--indigo)' }}>View all →</a>
          </div>
          <div
            className="bg-white rounded-xl border p-4"
            style={{ borderColor: kpis.lowStockCount > 0 ? 'var(--warning)' : 'var(--border)' }}
          >
            <div className="flex items-start justify-between">
              <p className="text-xs font-medium uppercase tracking-wide mb-2" style={{ color: 'var(--text-secondary)' }}>Low Stock</p>
              {kpis.lowStockCount > 0 && <AlertTriangle size={14} style={{ color: 'var(--warning)' }} />}
            </div>
            <p className="text-2xl font-bold" style={{ color: kpis.lowStockCount > 0 ? 'var(--warning)' : 'var(--navy)' }}>
              {kpis.lowStockCount}
            </p>
            <a href="/items?lowStock=1" className="text-xs mt-1 hover:underline" style={{ color: 'var(--indigo)' }}>View items →</a>
          </div>
        </div>
      </div>

      {/* Quick Actions */}
      <div>
        <h2 className="text-sm font-semibold mb-3 uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
          Quick Actions
        </h2>
        <div className="flex flex-wrap gap-2">
          {[
            { label: '+ New Sale', href: '/pos', color: 'var(--indigo)' },
            { label: '+ Purchase', href: '/purchases/new', color: '#7C3AED' },
            { label: '+ Customer', href: '/customers?action=add', color: 'var(--emerald)' },
            { label: '+ Vendor', href: '/vendors?action=add', color: '#0891B2' },
            { label: '+ Item', href: '/items?action=add', color: '#D97706' },
            { label: 'Cash Receipt', href: '/finance/cash-receipts?action=add', color: 'var(--emerald)' },
            { label: 'Cash Payment', href: '/finance/cash-payments?action=add', color: 'var(--danger)' },
            { label: 'Bank Receipt', href: '/finance/bank-receipts?action=add', color: 'var(--emerald)' },
            { label: 'Bank Payment', href: '/finance/bank-payments?action=add', color: 'var(--danger)' },
          ].map((a) => (
            <a
              key={a.href}
              href={a.href}
              className="px-4 py-2 rounded-lg text-sm font-medium text-white transition-opacity hover:opacity-90"
              style={{ background: a.color }}
            >
              {a.label}
            </a>
          ))}
        </div>
      </div>

      {/* Tables row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent Sales */}
        <div className="bg-white rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
          <div className="flex items-center justify-between px-4 py-3 border-b" style={{ borderColor: 'var(--border)' }}>
            <h3 className="font-semibold text-sm" style={{ color: 'var(--navy)' }}>Recent Sales</h3>
            <a href="/sales" className="text-xs hover:underline" style={{ color: 'var(--indigo)' }}>View all →</a>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr style={{ background: '#F8FAFC', borderBottom: '1px solid var(--border)' }}>
                  <th className="px-3 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Invoice</th>
                  <th className="px-3 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Customer</th>
                  <th className="px-3 py-2 text-right font-semibold" style={{ color: 'var(--text-secondary)' }}>Amount</th>
                  <th className="px-3 py-2 text-center font-semibold" style={{ color: 'var(--text-secondary)' }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {data.recentSales.length === 0 ? (
                  <tr><td colSpan={4} className="text-center py-8" style={{ color: 'var(--text-secondary)' }}>No sales yet</td></tr>
                ) : data.recentSales.map((s) => (
                  <tr key={s.id} className="border-b hover:bg-gray-50" style={{ borderColor: 'var(--border)' }}>
                    <td className="px-3 py-2">
                      <a href={`/sales/${s.id}`} className="font-mono hover:underline" style={{ color: 'var(--indigo)' }}>
                        {s.invoice_no}
                      </a>
                      <span className="ml-1 text-xs" style={{ color: 'var(--text-secondary)' }}>{s.sale_date}</span>
                    </td>
                    <td className="px-3 py-2 truncate max-w-[100px]">{s.customer_name}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatPKR(s.grand_total_paisa)}</td>
                    <td className="px-3 py-2 text-center">{paymentStatusBadge(s.payment_status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Recent Purchases */}
        <div className="bg-white rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
          <div className="flex items-center justify-between px-4 py-3 border-b" style={{ borderColor: 'var(--border)' }}>
            <h3 className="font-semibold text-sm" style={{ color: 'var(--navy)' }}>Recent Purchases</h3>
            <a href="/purchases" className="text-xs hover:underline" style={{ color: 'var(--indigo)' }}>View all →</a>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr style={{ background: '#F8FAFC', borderBottom: '1px solid var(--border)' }}>
                  <th className="px-3 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Reference</th>
                  <th className="px-3 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Vendor</th>
                  <th className="px-3 py-2 text-right font-semibold" style={{ color: 'var(--text-secondary)' }}>Amount</th>
                  <th className="px-3 py-2 text-center font-semibold" style={{ color: 'var(--text-secondary)' }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {data.recentPurchases.length === 0 ? (
                  <tr><td colSpan={4} className="text-center py-8" style={{ color: 'var(--text-secondary)' }}>No purchases yet</td></tr>
                ) : data.recentPurchases.map((p) => (
                  <tr key={p.id} className="border-b hover:bg-gray-50" style={{ borderColor: 'var(--border)' }}>
                    <td className="px-3 py-2">
                      <a href={`/purchases/${p.id}`} className="font-mono hover:underline" style={{ color: 'var(--indigo)' }}>
                        {p.purchase_no}
                      </a>
                    </td>
                    <td className="px-3 py-2 truncate max-w-[100px]">{p.vendor_name}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatPKR(p.grand_total_paisa)}</td>
                    <td className="px-3 py-2 text-center">{paymentStatusBadge(p.payment_status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Low Stock Alert + Top Items */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {data.lowStockItems.length > 0 && (
          <div className="bg-white rounded-xl border overflow-hidden" style={{ borderColor: 'var(--warning)' }}>
            <div className="flex items-center gap-2 px-4 py-3 border-b" style={{ borderColor: 'var(--border)' }}>
              <AlertTriangle size={15} style={{ color: 'var(--warning)' }} />
              <h3 className="font-semibold text-sm" style={{ color: 'var(--navy)' }}>Low Stock Alerts</h3>
              <a href="/items?lowStock=1" className="text-xs ml-auto hover:underline" style={{ color: 'var(--indigo)' }}>View all →</a>
            </div>
            <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
              {data.lowStockItems.map((item) => (
                <div key={item.id} className="flex items-center justify-between px-4 py-2.5">
                  <span className="text-sm font-medium">{item.name}</span>
                  <span className="text-xs" style={{ color: 'var(--danger)' }}>
                    {formatQty(item.current_stock_milli)} / {formatQty(item.low_stock_limit_milli)} {item.unit_name}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Top Selling */}
        {data.topSellingItems.length > 0 && (
          <div className="bg-white rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
            <div className="px-4 py-3 border-b" style={{ borderColor: 'var(--border)' }}>
              <h3 className="font-semibold text-sm" style={{ color: 'var(--navy)' }}>Top Selling Items (Year)</h3>
            </div>
            <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
              {data.topSellingItems.map((item, i) => (
                <div key={item.item_name} className="flex items-center justify-between px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold text-white"
                      style={{ background: i === 0 ? '#D97706' : i === 1 ? '#94A3B8' : '#CD7F32' }}
                    >
                      {i + 1}
                    </span>
                    <span className="text-sm font-medium">{item.item_name}</span>
                  </div>
                  <div className="text-right">
                    <div className="text-xs font-mono" style={{ color: 'var(--navy)' }}>{formatPKR(item.total_revenue_paisa)}</div>
                    <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>{formatQty(item.total_qty_milli)} {item.unit_name}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
