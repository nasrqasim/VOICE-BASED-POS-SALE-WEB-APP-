'use client';
import { useEffect, useState, useCallback } from 'react';
import { Plus, Printer } from 'lucide-react';
import { PageHeader, Button, Input, Modal, Table, Tr, Td, Badge, Toast } from '@/components/ui';
import { formatPKR, toPaisa } from '@/lib/utils/money';
import { openA4TablePrintWindow } from '@/components/print/A4PrintUtils';
import { subscribeVoiceUIActions } from '@/lib/voice/ui-bridge';

export default function BankManagementPage() {
  const [banks, setBanks] = useState<Array<{
    id: number; bank_name: string; account_title: string; account_number: string; branch: string;
    opening_balance_paisa: number; total_in_paisa: number; total_out_paisa: number; balance_paisa: number;
  }>>([]);
  const [selectedId, setSelectedId] = useState<number | ''>('');
  const [ledger, setLedger] = useState<Array<{
    id: number; tx_no: string; tx_date: string; tx_type: string; party_name: string;
    reference_no: string; description: string; direction: string; amount_paisa: number; running_balance_paisa: number;
  }>>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({ bankName: '', accountTitle: '', accountNumber: '', branch: '', openingBalance: 0 });
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const load = useCallback(() => {
    const q = selectedId ? `?bankAccountId=${selectedId}` : '';
    fetch(`/api/finance/accounts${q}`)
      .then((r) => r.json())
      .then((d) => {
        setBanks(d.bankAccounts || []);
        setLedger(d.bankLedger || []);
        if (!selectedId && d.bankAccounts?.[0]) setSelectedId(d.bankAccounts[0].id);
      });
  }, [selectedId]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    return subscribeVoiceUIActions((action) => {
      if (action.type === 'banks:open_add') setAddOpen(true);
    });
  }, []);

  async function handleAddBank() {
    try {
      const res = await fetch('/api/finance/accounts', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, openingBalancePaisa: toPaisa(form.openingBalance) }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Failed');
      setToast({ msg: 'Bank account added', type: 'success' });
      setAddOpen(false);
      setForm({ bankName: '', accountTitle: '', accountNumber: '', branch: '', openingBalance: 0 });
      load();
    } catch (err: unknown) {
      setToast({ msg: (err as Error).message, type: 'error' });
    }
  }

  return (
    <div>
      <PageHeader
        title="Bank Management"
        subtitle="Manage bank accounts and inspect bank ledgers"
        actions={
          <>
            <Button variant="secondary" size="sm" icon={<Printer size={14} />}
              onClick={() => openA4TablePrintWindow({
                companyName: 'Business ERP', title: 'Bank Ledger',
                headers: ['Date', 'Ref #', 'Type', 'Party', 'Description', 'IN', 'OUT', 'Balance'],
                rows: ledger.map((l) => [l.tx_date, l.reference_no || l.tx_no, l.tx_type, l.party_name || '—', l.description, l.direction === 'in' ? formatPKR(l.amount_paisa) : '—', l.direction === 'out' ? formatPKR(l.amount_paisa) : '—', formatPKR(l.running_balance_paisa)]),
              })}
            >A4 Print</Button>
            <Button size="sm" icon={<Plus size={14} />} onClick={() => setAddOpen(true)}>Add Bank Account</Button>
          </>
        }
      />

      <div className="p-6 space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {banks.map((b) => (
            <button
              key={b.id}
              onClick={() => setSelectedId(b.id)}
              className={`text-left p-4 rounded-xl border bg-white transition-all ${b.id === selectedId ? 'ring-2 ring-indigo-500' : ''}`}
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="font-bold text-sm" style={{ color: 'var(--navy)' }}>{b.bank_name}</div>
              <div className="text-xs text-gray-500">{b.account_title} • {b.account_number}</div>
              <div className="text-xl font-bold mt-2" style={{ color: 'var(--indigo)' }}>{formatPKR(b.balance_paisa)}</div>
            </button>
          ))}
          {banks.length === 0 && (
            <div className="col-span-full p-6 bg-white rounded-xl border text-center text-sm text-gray-500">
              No bank accounts added yet. Click &quot;Add Bank Account&quot; to create one.
            </div>
          )}
        </div>

        {selectedId && (
          <div className="bg-white rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
            <Table headers={['Date', 'Ref #', 'Type', 'Party', 'Description', 'Bank IN', 'Bank OUT', 'Balance']}>
              {ledger.map((l) => (
                <Tr key={l.id}>
                  <Td>{l.tx_date}</Td>
                  <Td className="font-mono text-xs">{l.reference_no || l.tx_no}</Td>
                  <Td><Badge label={l.tx_type.toUpperCase()} color={l.direction === 'in' ? 'green' : 'red'} /></Td>
                  <Td>{l.party_name || '—'}</Td>
                  <Td className="text-xs">{l.description}</Td>
                  <Td align="right" className="font-mono text-emerald-700">{l.direction === 'in' ? formatPKR(l.amount_paisa) : '—'}</Td>
                  <Td align="right" className="font-mono text-red-600">{l.direction === 'out' ? formatPKR(l.amount_paisa) : '—'}</Td>
                  <Td align="right" className="font-mono font-bold">{formatPKR(l.running_balance_paisa)}</Td>
                </Tr>
              ))}
            </Table>
          </div>
        )}
      </div>

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Bank Account"
        actions={<><Button variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button><Button onClick={handleAddBank}>Save Bank</Button></>}>
        <div className="space-y-3">
          <Input label="Bank Name *" value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} placeholder="e.g. Meezan Bank" />
          <Input label="Account Title *" value={form.accountTitle} onChange={(e) => setForm({ ...form, accountTitle: e.target.value })} placeholder="e.g. Al-Madina Traders" />
          <Input label="Account Number *" value={form.accountNumber} onChange={(e) => setForm({ ...form, accountNumber: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Branch" value={form.branch} onChange={(e) => setForm({ ...form, branch: e.target.value })} />
            <Input label="Opening Balance (PKR)" type="number" min="0" value={form.openingBalance || ''} onChange={(e) => setForm({ ...form, openingBalance: parseFloat(e.target.value) || 0 })} />
          </div>
        </div>
      </Modal>

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
