'use client';
import { useEffect, useState, useCallback } from 'react';
import { Plus, Search, Eye, Edit, BookOpen, Phone, MessageCircle, Archive } from 'lucide-react';
import {
  PageHeader, Button, Input, Table, Tr, Td, Badge,
  Modal, ConfirmDialog, Toast, Pagination, BalanceCell
} from '@/components/ui';
import { formatPKR, toPaisa, fromPaisa, normalizePKPhone } from '@/lib/utils/money';
import { reportActiveFormState, subscribeVoiceUIActions } from '@/lib/voice/ui-bridge';

interface Customer {
  id: number; code: string; name: string; phone: string; address: string;
  opening_balance_paisa: number; opening_balance_type: string;
  total_sales_paisa: number; total_paid_paisa: number; balance_paisa: number;
  status: string; created_at: string;
}

export default function CustomersPage() {
  const [rows, setRows] = useState<Customer[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  // Modal state
  const [addOpen, setAddOpen] = useState(false);
  const [archiveId, setArchiveId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: '', phone: '', cnic: '', address: '',
    openingBalancePaisa: 0, openingBalanceType: 'due',
    notes: '',
  });

  const pageSize = 50;

  // Debounce search
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams({ search: debouncedSearch, page: String(page), pageSize: String(pageSize) });
    fetch(`/api/customers?${params}`)
      .then((r) => r.json())
      .then((d) => { setRows(d.rows); setTotal(d.total); })
      .catch(() => setToast({ msg: 'Failed to load customers', type: 'error' }))
      .finally(() => setLoading(false));
  }, [debouncedSearch, page]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const onRefresh = () => load();
    window.addEventListener('erp-voice-refresh', onRefresh);
    return () => window.removeEventListener('erp-voice-refresh', onRefresh);
  }, [load]);

  // Report live form state & subscribe to semantic voice UI actions
  useEffect(() => {
    const isDirty = Boolean(
      addOpen && (form.name.trim() || form.phone.trim() || form.cnic.trim() || form.address.trim() || form.openingBalancePaisa > 0 || form.notes.trim())
    );
    reportActiveFormState({ page: '/customers', formName: addOpen ? 'Add Customer' : null, isOpen: addOpen, isDirty });
  }, [addOpen, form]);

  useEffect(() => {
    return subscribeVoiceUIActions((action) => {
      if (action.type === 'customers:open_add') {
        if (action.reset) {
          setForm({ name: '', phone: '', cnic: '', address: '', openingBalancePaisa: 0, openingBalanceType: 'due', notes: '' });
        }
        setAddOpen(true);
      } else if (action.type === 'customers:fill_form') {
        setAddOpen(true);
        setForm((prev) => ({
          ...prev,
          name: action.fields.name !== undefined ? action.fields.name : prev.name,
          phone: action.fields.phone !== undefined ? action.fields.phone : prev.phone,
          cnic: action.fields.cnic !== undefined ? action.fields.cnic : prev.cnic,
          address: action.fields.address !== undefined ? action.fields.address : prev.address,
          openingBalancePaisa:
            action.fields.openingBalancePkr !== undefined ? action.fields.openingBalancePkr : prev.openingBalancePaisa,
          openingBalanceType:
            action.fields.openingBalanceType !== undefined ? action.fields.openingBalanceType : prev.openingBalanceType,
          notes: action.fields.notes !== undefined ? action.fields.notes : prev.notes,
        }));
      } else if (action.type === 'customers:cancel_form') {
        setAddOpen(false);
        setForm({ name: '', phone: '', cnic: '', address: '', openingBalancePaisa: 0, openingBalanceType: 'due', notes: '' });
      } else if (action.type === 'customers:search') {
        setSearch(action.query);
        setPage(1);
      } else if (action.type === 'customers:save_form') {
        if (form.name.trim()) handleAdd();
      }
    });
  });

  // Check URL param for auto-open
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get('action') === 'add') setAddOpen(true);
    }
  }, []);

  async function handleAdd() {
    setSaving(true);
    try {
      const res = await fetch('/api/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          openingBalancePaisa: toPaisa(form.openingBalancePaisa),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      setToast({ msg: `Customer "${form.name}" added successfully`, type: 'success' });
      setAddOpen(false);
      setForm({ name: '', phone: '', cnic: '', address: '', openingBalancePaisa: 0, openingBalanceType: 'due', notes: '' });
      load();
    } catch (err: unknown) {
      setToast({ msg: (err as Error).message, type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function handleArchive(id: number) {
    setSaving(true);
    try {
      const res = await fetch('/api/customers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status: 'archived' }),
      });
      if (!res.ok) throw new Error('Failed to archive');
      setToast({ msg: 'Customer archived', type: 'success' });
      setArchiveId(null);
      load();
    } catch (err: unknown) {
      setToast({ msg: (err as Error).message, type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  function whatsappLink(phone: string, name: string, balance: number) {
    const num = normalizePKPhone(phone);
    if (!num) return null;
    const msg = balance > 0
      ? `Assalam-o-Alaikum ${name}, your outstanding balance is PKR ${fromPaisa(balance).toLocaleString()}. Please arrange payment. Thank you.`
      : `Assalam-o-Alaikum ${name}, thank you for your business!`;
    return `https://wa.me/${num}?text=${encodeURIComponent(msg)}`;
  }

  return (
    <div>
      <PageHeader
        title="Customers"
        subtitle={`${total} customer${total !== 1 ? 's' : ''}`}
        actions={
          <Button icon={<Plus size={16} />} onClick={() => setAddOpen(true)}>
            Add Customer
          </Button>
        }
      />

      {/* Filters */}
      <div className="px-6 py-4 border-b bg-white flex flex-wrap gap-3 items-center" style={{ borderColor: 'var(--border)' }}>
        <div className="relative flex-1 min-w-48 max-w-xs">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-secondary)' }} />
          <input
            type="text"
            placeholder="Search by name, phone, code…"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="w-full pl-9 pr-3 py-2 rounded-lg border text-sm"
            style={{ borderColor: 'var(--border)', outline: 'none' }}
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-white mx-6 mt-4 rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
        <Table
          headers={['Code', 'Name', 'Phone', 'Total Sales', 'Balance', 'Status', 'Actions']}
          loading={loading}
          emptyMessage="No customers found. Add your first customer."
        >
          {rows.map((c) => (
            <Tr key={c.id}>
              <Td><span className="font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>{c.code}</span></Td>
              <Td>
                <div>
                  <a href={`/customers/${c.id}`} className="font-semibold hover:underline" style={{ color: 'var(--navy)' }}>{c.name}</a>
                  {c.address && <div className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>{c.address}</div>}
                </div>
              </Td>
              <Td>
                {c.phone ? (
                  <a href={`tel:${c.phone}`} className="flex items-center gap-1 text-sm hover:underline" style={{ color: 'var(--indigo)' }}>
                    <Phone size={12} /> {c.phone}
                  </a>
                ) : '—'}
              </Td>
              <Td align="right"><span className="font-mono text-sm">{formatPKR(c.total_sales_paisa)}</span></Td>
              <Td align="right"><BalanceCell paisa={c.balance_paisa} /></Td>
              <Td><Badge label={c.status === 'active' ? 'Active' : 'Archived'} color={c.status === 'active' ? 'green' : 'gray'} /></Td>
              <Td>
                <div className="flex items-center gap-1.5">
                  <a href={`/customers/${c.id}`} title="View"><Eye size={15} style={{ color: 'var(--text-secondary)' }} /></a>
                  <a href={`/customers/${c.id}/ledger`} title="Ledger"><BookOpen size={15} style={{ color: 'var(--indigo)' }} /></a>
                  {c.phone && whatsappLink(c.phone, c.name, c.balance_paisa) && (
                    <a href={whatsappLink(c.phone, c.name, c.balance_paisa)!} target="_blank" rel="noopener noreferrer" title="WhatsApp">
                      <MessageCircle size={15} style={{ color: 'var(--emerald)' }} />
                    </a>
                  )}
                  {c.status === 'active' && (
                    <button onClick={() => setArchiveId(c.id)} title="Archive">
                      <Archive size={15} style={{ color: 'var(--warning)' }} />
                    </button>
                  )}
                </div>
              </Td>
            </Tr>
          ))}
        </Table>
        <Pagination page={page} totalPages={Math.ceil(total / pageSize)} total={total} pageSize={pageSize} onPageChange={setPage} />
      </div>

      {/* Add Customer Modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add Customer"
        actions={
          <>
            <Button variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button onClick={handleAdd} loading={saving} disabled={!form.name.trim()}>Save Customer</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label="Full Name *"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="e.g. Ali Hassan"
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Phone"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="03001234567"
              type="tel"
            />
            <Input
              label="CNIC"
              value={form.cnic}
              onChange={(e) => setForm({ ...form, cnic: e.target.value })}
              placeholder="35202-1234567-8"
            />
          </div>
          <Input
            label="Address"
            value={form.address}
            onChange={(e) => setForm({ ...form, address: e.target.value })}
            placeholder="City, Area"
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Opening Balance (PKR)"
              type="number"
              min="0"
              step="0.01"
              value={form.openingBalancePaisa === 0 ? '' : form.openingBalancePaisa}
              onChange={(e) => setForm({ ...form, openingBalancePaisa: parseFloat(e.target.value) || 0 })}
              placeholder="0.00"
            />
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium" style={{ color: '#374151' }}>Balance Type</label>
              <select
                value={form.openingBalanceType}
                onChange={(e) => setForm({ ...form, openingBalanceType: e.target.value })}
                className="px-3 py-2 rounded-lg border text-sm bg-white"
                style={{ borderColor: 'var(--border)' }}
              >
                <option value="due">Due (Receivable)</option>
                <option value="advance">Advance (Customer paid ahead)</option>
              </select>
            </div>
          </div>
          <Input
            label="Notes"
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            placeholder="Optional notes"
          />
        </div>
      </Modal>

      {/* Archive Confirm */}
      <ConfirmDialog
        open={archiveId !== null}
        title="Archive Customer?"
        message="This will hide the customer from active lists. All transaction history is preserved."
        onConfirm={() => archiveId && handleArchive(archiveId)}
        onCancel={() => setArchiveId(null)}
        confirmLabel="Archive"
        confirmDanger
        loading={saving}
      />

      {/* Toast */}
      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
