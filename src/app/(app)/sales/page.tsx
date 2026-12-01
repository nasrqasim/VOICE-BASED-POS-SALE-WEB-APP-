'use client';
import { useEffect, useState, useCallback } from 'react';
import { Plus, Search, Eye, Printer, FileDown, FileSpreadsheet } from 'lucide-react';
import { PageHeader, Button, Table, Tr, Td, Pagination, DateFilter, paymentStatusBadge, Toast } from '@/components/ui';
import { formatPKR } from '@/lib/utils/money';
import { exportTableToPDF, exportTableToExcel } from '@/lib/export/exports';
import { openA4TablePrintWindow } from '@/components/print/A4PrintUtils';

interface SaleRow {
  id: number; invoice_no: string; sale_date: string; customer_name: string;
  subtotal_paisa: number; discount_paisa: number;
  freight_paisa: number; rent_paisa: number; diesel_paisa: number; other_charges_paisa: number;
  grand_total_paisa: number; paid_paisa: number; due_paisa: number;
  payment_status: string; delivery_status: string; source: string;
}

export default function SalesPage() {
  const [rows, setRows] = useState<SaleRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [status, setStatus] = useState('');
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const pageSize = 50;

  const load = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams({
      search, startDate, endDate, status,
      page: String(page), pageSize: String(pageSize),
    });
    fetch(`/api/sales?${params}`)
      .then((r) => r.json())
      .then((d) => { setRows(d.rows || []); setTotal(d.total || 0); })
      .catch(() => setToast({ msg: 'Failed to load sales', type: 'error' }))
      .finally(() => setLoading(false));
  }, [search, startDate, endDate, status, page]);

  useEffect(() => { load(); }, [load]);

  async function fetchAllFiltered(): Promise<SaleRow[]> {
    const params = new URLSearchParams({ search, startDate, endDate, status, page: '1', pageSize: '500' });
    const d = await fetch(`/api/sales?${params}`).then((r) => r.json());
    return d.rows || [];
  }

  async function handleExport(type: 'a4' | 'pdf' | 'excel') {
    try {
      const all = await fetchAllFiltered();
      const headers = ['Invoice #', 'Date', 'Customer', 'Grand Total', 'Paid', 'Due', 'Status'];
      const dataRows = all.map((r) => [
        r.invoice_no, r.sale_date, r.customer_name,
        formatPKR(r.grand_total_paisa), formatPKR(r.paid_paisa), formatPKR(r.due_paisa), r.payment_status.toUpperCase()
      ]);
      const subtitle = startDate || endDate ? `Period: ${startDate || 'Start'} to ${endDate || 'Today'}` : 'All Sales';
      if (type === 'a4') {
        openA4TablePrintWindow({ companyName: 'Business ERP', title: 'Sales Invoices Report', subtitle, headers, rows: dataRows });
      } else if (type === 'pdf') {
        exportTableToPDF({ title: 'Sales Invoices Report', subtitle, headers, rows: dataRows, fileName: 'sales-report.pdf' });
      } else {
        await exportTableToExcel({ title: 'Sales Invoices Report', subtitle, headers, rows: dataRows, fileName: 'sales-report.xlsx' });
      }
    } catch (err: unknown) {
      setToast({ msg: (err as Error).message, type: 'error' });
    }
  }

  return (
    <div>
      <PageHeader
        title="Sales Invoices"
        subtitle={`${total} invoice${total !== 1 ? 's' : ''}`}
        actions={
          <>
            <Button variant="secondary" size="sm" icon={<Printer size={14} />} onClick={() => handleExport('a4')}>A4 Print</Button>
            <Button variant="secondary" size="sm" icon={<FileDown size={14} />} onClick={() => handleExport('pdf')}>PDF</Button>
            <Button variant="secondary" size="sm" icon={<FileSpreadsheet size={14} />} onClick={() => handleExport('excel')}>Excel</Button>
            <a href="/pos"><Button size="sm" icon={<Plus size={14} />}>New Sale</Button></a>
          </>
        }
      />

      <div className="px-6 py-4 border-b bg-white flex flex-wrap gap-3 items-center" style={{ borderColor: 'var(--border)' }}>
        <div className="relative flex-1 min-w-48 max-w-xs">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-secondary)' }} />
          <input
            type="text" placeholder="Search invoice, customer, vehicle…"
            value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="w-full pl-9 pr-3 py-2 rounded-lg border text-sm" style={{ borderColor: 'var(--border)' }}
          />
        </div>
        <select
          value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}
          className="px-3 py-2 rounded-lg border text-sm bg-white" style={{ borderColor: 'var(--border)' }}
        >
          <option value="">All Statuses</option>
          <option value="paid">Paid</option>
          <option value="partial">Partial</option>
          <option value="unpaid">Unpaid</option>
          <option value="cancelled">Cancelled</option>
        </select>
        <DateFilter startDate={startDate} endDate={endDate} onStartChange={setStartDate} onEndChange={setEndDate} />
      </div>

      <div className="bg-white mx-6 mt-4 rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
        <Table headers={['Invoice #', 'Date', 'Customer', 'Grand Total', 'Paid', 'Due', 'Status', 'Actions']} loading={loading}>
          {rows.map((s) => (
            <Tr key={s.id}>
              <Td>
                <a href={`/sales/${s.id}`} className="font-mono font-semibold hover:underline" style={{ color: 'var(--indigo)' }}>
                  {s.invoice_no}
                </a>
                {s.source === 'voice_pos' && <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700">Voice</span>}
              </Td>
              <Td>{s.sale_date}</Td>
              <Td className="font-medium">{s.customer_name}</Td>
              <Td align="right" className="font-mono">{formatPKR(s.grand_total_paisa)}</Td>
              <Td align="right" className="font-mono text-emerald-700">{formatPKR(s.paid_paisa)}</Td>
              <Td align="right" className="font-mono text-red-600">{formatPKR(s.due_paisa)}</Td>
              <Td>{paymentStatusBadge(s.payment_status)}</Td>
              <Td>
                <a href={`/sales/${s.id}`} className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline">
                  <Eye size={14} /> View
                </a>
              </Td>
            </Tr>
          ))}
        </Table>
        <Pagination page={page} totalPages={Math.ceil(total / pageSize)} total={total} pageSize={pageSize} onPageChange={setPage} />
      </div>

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
