'use client';
import { useEffect, useState, useCallback } from 'react';
import { Plus, Search, Eye } from 'lucide-react';
import { PageHeader, Button, Table, Tr, Td, Pagination, DateFilter, paymentStatusBadge, Toast } from '@/components/ui';
import { formatPKR } from '@/lib/utils/money';

interface PurchaseRow {
  id: number; purchase_no: string; purchase_date: string; vendor_name: string;
  vendor_invoice_no: string; grand_total_paisa: number; paid_paisa: number; due_paisa: number;
  payment_status: string;
}

export default function PurchasesPage() {
  const [rows, setRows] = useState<PurchaseRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [toast, setToast] = useState<{ msg: string; type: 'error' } | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams({ search, startDate, endDate, page: String(page), pageSize: '50' });
    fetch(`/api/purchases?${params}`)
      .then((r) => r.json())
      .then((d) => { setRows(d.rows || []); setTotal(d.total || 0); })
      .catch(() => setToast({ msg: 'Failed to load purchases', type: 'error' }))
      .finally(() => setLoading(false));
  }, [search, startDate, endDate, page]);

  useEffect(() => { load(); }, [load]);

  return (
    <div>
      <PageHeader
        title="Purchases"
        subtitle={`${total} purchase${total !== 1 ? 's' : ''}`}
        actions={<a href="/purchases/new"><Button size="sm" icon={<Plus size={14} />}>New Purchase</Button></a>}
      />

      <div className="px-6 py-4 border-b bg-white flex flex-wrap gap-3 items-center" style={{ borderColor: 'var(--border)' }}>
        <div className="relative flex-1 min-w-48 max-w-xs">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-secondary)' }} />
          <input
            type="text" placeholder="Search purchase #, vendor…"
            value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="w-full pl-9 pr-3 py-2 rounded-lg border text-sm" style={{ borderColor: 'var(--border)' }}
          />
        </div>
        <DateFilter startDate={startDate} endDate={endDate} onStartChange={setStartDate} onEndChange={setEndDate} />
      </div>

      <div className="bg-white mx-6 mt-4 rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
        <Table headers={['Purchase #', 'Date', 'Vendor', 'Vendor Inv', 'Grand Total', 'Paid', 'Due', 'Status', 'View']} loading={loading}>
          {rows.map((p) => (
            <Tr key={p.id}>
              <Td><a href={`/purchases/${p.id}`} className="font-mono font-semibold hover:underline" style={{ color: 'var(--indigo)' }}>{p.purchase_no}</a></Td>
              <Td>{p.purchase_date}</Td>
              <Td className="font-medium">{p.vendor_name}</Td>
              <Td>{p.vendor_invoice_no || '—'}</Td>
              <Td align="right" className="font-mono">{formatPKR(p.grand_total_paisa)}</Td>
              <Td align="right" className="font-mono text-emerald-700">{formatPKR(p.paid_paisa)}</Td>
              <Td align="right" className="font-mono text-red-600">{formatPKR(p.due_paisa)}</Td>
              <Td>{paymentStatusBadge(p.payment_status)}</Td>
              <Td><a href={`/purchases/${p.id}`} className="text-indigo-600 hover:underline inline-flex items-center gap-1 text-xs"><Eye size={14} /> View</a></Td>
            </Tr>
          ))}
        </Table>
        <Pagination page={page} totalPages={Math.ceil(total / 50)} total={total} pageSize={50} onPageChange={setPage} />
      </div>

      {toast && <Toast message={toast.msg} type="error" onClose={() => setToast(null)} />}
    </div>
  );
}
