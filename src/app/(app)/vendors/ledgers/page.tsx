'use client';
import { useEffect, useState } from 'react';
import { BookOpen, Search } from 'lucide-react';
import { PageHeader, Table, Tr, Td, BalanceCell } from '@/components/ui';
import { formatPKR } from '@/lib/utils/money';

interface VendorRow { id: number; code: string; name: string; phone: string; total_purchases_paisa: number; balance_paisa: number; }

export default function VendorLedgersOverviewPage() {
  const [rows, setRows] = useState<VendorRow[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/vendors?pageSize=200&search=${encodeURIComponent(search)}`)
      .then((r) => r.json())
      .then((d) => setRows(d.rows || []))
      .finally(() => setLoading(false));
  }, [search]);

  return (
    <div>
      <PageHeader title="Vendor Ledgers" subtitle="Click any vendor to open full payable/advance statement" />
      <div className="px-6 py-4 bg-white border-b" style={{ borderColor: 'var(--border)' }}>
        <div className="relative max-w-xs">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text" placeholder="Search vendor…" value={search} onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 rounded-lg border text-sm" style={{ borderColor: 'var(--border)' }}
          />
        </div>
      </div>
      <div className="bg-white mx-6 mt-4 rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
        <Table headers={['Code', 'Vendor', 'Phone', 'Total Purchases', 'Current Balance', 'Ledger']} loading={loading}>
          {rows.map((v) => (
            <Tr key={v.id}>
              <Td className="font-mono text-xs">{v.code}</Td>
              <Td className="font-semibold">{v.name}</Td>
              <Td>{v.phone || '—'}</Td>
              <Td align="right" className="font-mono">{formatPKR(v.total_purchases_paisa)}</Td>
              <Td align="right"><BalanceCell paisa={v.balance_paisa} dueTerm="PAYABLE" advanceTerm="ADV" /></Td>
              <Td>
                <a href={`/vendors/${v.id}/ledger`} className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline">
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
