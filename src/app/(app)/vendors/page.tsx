'use client';
import { useEffect, useState, useCallback } from 'react';
import { Plus, Search, Eye, BookOpen, Archive, MessageCircle, Phone } from 'lucide-react';
import {
  PageHeader, Button, Input, Table, Tr, Td, Badge,
  Modal, ConfirmDialog, Toast, Pagination, BalanceCell
} from '@/components/ui';
import { formatPKR, toPaisa, fromPaisa, normalizePKPhone } from '@/lib/utils/money';
import { reportActiveFormState, subscribeVoiceUIActions } from '@/lib/voice/ui-bridge';

interface Vendor {
  id: number; code: string; name: string; phone: string; address: string;
  opening_balance_paisa: number; opening_balance_type: string;
  total_purchases_paisa: number; total_paid_paisa: number; balance_paisa: number;
  status: string; created_at: string;
}

export default function VendorsPage() {
  const [rows, setRows] = useState<Vendor[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [archiveId, setArchiveId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: '', phone: '', cnic: '', address: '',
    openingBalancePaisa: 0, openingBalanceType: 'payable', notes: '',
  });
  const pageSize = 50;

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams({ search: debouncedSearch, page: String(page), pageSize: String(pageSize) });
    fetch(`/api/vendors?${params}`)
      .then((r) => r.json())
      .then((d) => { setRows(d.rows); setTotal(d.total); })
      .catch(() => setToast({ msg: 'Failed to load vendors', type: 'error' }))
      .finally(() => setLoading(false));
  }, [debouncedSearch, page]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const onRefresh = () => load();
    window.addEventListener('erp-voice-refresh', onRefresh);
    return () => window.removeEventListener('erp-voice-refresh', onRefresh);
  }, [load]);

  useEffect(() => {
    const isDirty = Boolean(
      addOpen && (form.name.trim() || form.phone.trim() || form.cnic.trim() || form.address.trim() || form.openingBalancePaisa > 0 || form.notes.trim())
    );
    reportActiveFormState({ page: '/vendors', formName: addOpen ? 'Add Vendor' : null, isOpen: addOpen, isDirty });
  }, [addOpen, form]);

  useEffect(() => {
    return subscribeVoiceUIActions((action) => {
      if (action.type === 'vendors:open_add') {
        if (action.reset) {
          setForm({ name: '', phone: '', cnic: '', address: '', openingBalancePaisa: 0, openingBalanceType: 'payable', notes: '' });
        }
        setAddOpen(true);
      } else if (action.type === 'vendors:fill_form') {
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
      } else if (action.type === 'vendors:cancel_form') {
        setAddOpen(false);
        setForm({ name: '', phone: '', cnic: '', address: '', openingBalancePaisa: 0, openingBalanceType: 'payable', notes: '' });
      } else if (action.type === 'vendors:search') {
        setSearch(action.query);
        setPage(1);
      } else if (action.type === 'vendors:save_form') {
        if (form.name.trim()) handleAdd();
      }
    });
  });

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get('action') === 'add') setAddOpen(true);
    }
  }, []);

  async function handleAdd() {
    setSaving(true);
    try {
      const res = await fetch('/api/vendors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, openingBalancePaisa: toPaisa(form.openingBalancePaisa) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      setToast({ msg: `Vendor "${form.name}" added`, type: 'success' });
      setAddOpen(false);
      setForm({ name: '', phone: '', cnic: '', address: '', openingBalancePaisa: 0, openingBalanceType: 'payable', notes: '' });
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
      const res = await fetch('/api/vendors', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status: 'archived' }),
      });
      if (!res.ok) throw new Error('Failed');
      setToast({ msg: 'Vendor archived', type: 'success' });
      setArchiveId(null);
      load();
    } catch (err: unknown) {
      setToast({ msg: (err as Error).message, type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="Vendors / Suppliers"
        subtitle={`${total} vendor${total !== 1 ? 's' : ''}`}
        actions={<Button icon={<Plus size={16} />} onClick={() => setAddOpen(true)}>Add Vendor</Button>}
      />

      <div className="px-6 py-4 border-b bg-white flex flex-wrap gap-3 items-center" style={{ borderColor: 'var(--border)' }}>
        <div className="relative flex-1 min-w-48 max-w-xs">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-secondary)' }} />
          <input
            type="text"
            placeholder="Search vendors…"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="w-full pl-9 pr-3 py-2 rounded-lg border text-sm"
            style={{ borderColor: 'var(--border)', outline: 'none' }}
          />
        </div>
      </div>

      <div className="bg-white mx-6 mt-4 rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
        <Table
          headers={['Code', 'Name', 'Phone', 'Total Purchases', 'Balance', 'Status', 'Actions']}
          loading={loading}
          emptyMessage="No vendors found."
        >
          {rows.map((v) => (
            <Tr key={v.id}>
              <Td><span className="font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>{v.code}</span></Td>
              <Td>
                <div>
                  <a href={`/vendors/${v.id}`} className="font-semibold hover:underline" style={{ color: 'var(--navy)' }}>{v.name}</a>
                  {v.address && <div className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>{v.address}</div>}
                </div>
              </Td>
              <Td>{v.phone || '—'}</Td>
              <Td align="right"><span className="font-mono text-sm">{formatPKR(v.total_purchases_paisa)}</span></Td>
              <Td align="right"><BalanceCell paisa={v.balance_paisa} dueTerm="PAYABLE" advanceTerm="ADV" /></Td>
              <Td><Badge label={v.status === 'active' ? 'Active' : 'Archived'} color={v.status === 'active' ? 'green' : 'gray'} /></Td>
              <Td>
                <div className="flex items-center gap-1.5">
                  <a href={`/vendors/${v.id}`} title="View"><Eye size={15} style={{ color: 'var(--text-secondary)' }} /></a>
                  <a href={`/vendors/${v.id}/ledger`} title="Ledger"><BookOpen size={15} style={{ color: 'var(--indigo)' }} /></a>
                  {v.status === 'active' && (
                    <button onClick={() => setArchiveId(v.id)} title="Archive">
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

      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add Vendor"
        actions={
          <>
            <Button variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button onClick={handleAdd} loading={saving} disabled={!form.name.trim()}>Save Vendor</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input label="Vendor Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Pakistan Cement Ltd" required />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="03001234567" />
            <Input label="CNIC" value={form.cnic} onChange={(e) => setForm({ ...form, cnic: e.target.value })} />
          </div>
          <Input label="Address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Opening Balance (PKR)"
              type="number" min="0" step="0.01"
              value={form.openingBalancePaisa === 0 ? '' : form.openingBalancePaisa}
              onChange={(e) => setForm({ ...form, openingBalancePaisa: parseFloat(e.target.value) || 0 })}
            />
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium" style={{ color: '#374151' }}>Balance Type</label>
              <select value={form.openingBalanceType} onChange={(e) => setForm({ ...form, openingBalanceType: e.target.value })}
                className="px-3 py-2 rounded-lg border text-sm bg-white" style={{ borderColor: 'var(--border)' }}>
                <option value="payable">Payable (We owe vendor)</option>
                <option value="advance">Advance (Vendor owes us)</option>
              </select>
            </div>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={archiveId !== null}
        title="Archive Vendor?"
        message="This will hide the vendor from active lists. History is preserved."
        onConfirm={() => archiveId && handleArchive(archiveId)}
        onCancel={() => setArchiveId(null)}
        confirmLabel="Archive"
        confirmDanger
        loading={saving}
      />

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
