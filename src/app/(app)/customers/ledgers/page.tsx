'use client';
import { useEffect, useState } from 'react';
import { BookOpen, Search } from 'lucide-react';
import { PageHeader, Table, Tr, Td, BalanceCell } from '@/components/ui';
import { formatPKR } from '@/lib/utils/money';

interface CustomerRow { id: number; code: string; name: string; phone: string; total_sales_paisa: number; balance_paisa: number; }

export default function CustomerLedgersOverviewPage() {
  const [rows, setRows] = useState<CustomerRow[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/customers?pageSize=200&search=${encodeURIComponent(search)}`)
      .then((r) => r.json())
      .then((d) => setRows(d.rows || []))
      .finally(() => setLoading(false));
  }, [search]);

  return (
    <div>
      <PageHeader title="Customer Ledgers (Khata)" subtitle="Click any customer to open full statement & WhatsApp/PDF export" />
      <div className="px-6 py-4 bg-white border-b" style={{ borderColor: 'var(--border)' }}>
        <div className="relative max-w-xs">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text" placeholder="Search customer…" value={search} onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 rounded-lg border text-sm" style={{ borderColor: 'var(--border)' }}
          />
        </div>
      </div>
      <div className="bg-white mx-6 mt-4 rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
        <Table headers={['Code', 'Customer', 'Phone', 'Total Sales', 'Current Balance', 'Ledger']} loading={loading}>
          {rows.map((c) => (
            <Tr key={c.id}>
              <Td className="font-mono text-xs">{c.code}</Td>
              <Td className="font-semibold">{c.name}</Td>
              <Td>{c.phone || '—'}</Td>
              <Td align="right" className="font-mono">{formatPKR(c.total_sales_paisa)}</Td>
              <Td align="right"><BalanceCell paisa={c.balance_paisa} /></Td>
              <Td>
                <a href={`/customers/${c.id}/ledger`} className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline">
                  <BookOpen size={14} /> Open Ledger
                </a>
              </Td>
            </Tr>
          ))}
        </Table>
      </div>
    </div>
  );
}
