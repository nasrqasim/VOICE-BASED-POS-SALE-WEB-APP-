'use client';
import { useEffect, useState, useCallback } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { PageHeader, Button, Input, Table, Tr, Td, Toast } from '@/components/ui';
import { formatPKR, toPaisa, todayISO } from '@/lib/utils/money';
import { subscribeVoiceUIActions } from '@/lib/voice/ui-bridge';

export default function BankTransfersPage() {
  const [cashAccounts, setCashAccounts] = useState<Array<{ id: number; name: string }>>([]);
  const [bankAccounts, setBankAccounts] = useState<Array<{ id: number; bank_name: string; account_title: string }>>([]);
  const [rows, setRows] = useState<Array<{ id: number; transfer_no: string; transfer_date: string; from_type: string; to_type: string; amount_paisa: number; description: string }>>([]);

  const [fromType, setFromType] = useState<'cash' | 'bank'>('cash');
  const [fromId, setFromId] = useState<number | ''>(1);
  const [toType, setToType] = useState<'cash' | 'bank'>('bank');
  const [toId, setToId] = useState<number | ''>('');
  const [amountPkr, setAmountPkr] = useState(0);
  const [date, setDate] = useState(todayISO());
  const [desc, setDesc] = useState('');
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const load = useCallback(async () => {
    const [acc, tr] = await Promise.all([
      fetch('/api/finance/accounts').then((r) => r.json()),
      fetch('/api/finance/transfers').then((r) => r.json()),
    ]);
    setCashAccounts(acc.cashAccounts || []);
    setBankAccounts(acc.bankAccounts || []);
    setRows(tr.rows || []);
    if (acc.bankAccounts?.[0] && !toId) setToId(acc.bankAccounts[0].id);
  }, [toId]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    return subscribeVoiceUIActions((action) => {
      if (action.type === 'transfers:fill_form') {
        if (action.fields.fromType) setFromType(action.fields.fromType);
        if (action.fields.fromAccountId !== undefined) setFromId(action.fields.fromAccountId);
        if (action.fields.toType) setToType(action.fields.toType);
        if (action.fields.toAccountId !== undefined) setToId(action.fields.toAccountId);
        if (action.fields.amountPkr !== undefined) setAmountPkr(action.fields.amountPkr);
        if (action.fields.description !== undefined) setDesc(action.fields.description);
      }
    });
  }, []);

  async function handleTransfer() {
    if (!fromId || !toId || amountPkr <= 0) {
      setToast({ msg: 'Select accounts and valid amount', type: 'error' });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/finance/transfers', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transferDate: date, fromType, fromAccountId: Number(fromId),
          toType, toAccountId: Number(toId), amountPaisa: toPaisa(amountPkr), description: desc,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Failed');
      setToast({ msg: `Transfer ${d.transferNo} completed`, type: 'success' });
      setAmountPkr(0);
      setDesc('');
      load();
    } catch (err: unknown) {
      setToast({ msg: (err as Error).message, type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <PageHeader title="Bank & Cash Transfers" subtitle="Atomic transfers between cash and bank accounts (no revenue/expense distortion)" />
      <div className="p-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white rounded-xl border p-5 space-y-3 h-fit" style={{ borderColor: 'var(--border)' }}>
          <h3 className="font-semibold text-sm">New Transfer</h3>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs font-medium block mb-1">From Type</label>
              <select value={fromType} onChange={(e) => { setFromType(e.target.value as 'cash' | 'bank'); setFromId(''); }} className="w-full px-2 py-2 border rounded-lg text-sm bg-white">
                <option value="cash">Cash</option>
                <option value="bank">Bank</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium block mb-1">From Account</label>
              <select value={fromId} onChange={(e) => setFromId(Number(e.target.value))} className="w-full px-2 py-2 border rounded-lg text-sm bg-white">
                <option value="">-- Select --</option>
                {(fromType === 'cash' ? cashAccounts : bankAccounts).map((a) => (
                  <option key={a.id} value={a.id}>{'bank_name' in a ? a.bank_name : a.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs font-medium block mb-1">To Type</label>
              <select value={toType} onChange={(e) => { setToType(e.target.value as 'cash' | 'bank'); setToId(''); }} className="w-full px-2 py-2 border rounded-lg text-sm bg-white">
                <option value="bank">Bank</option>
                <option value="cash">Cash</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium block mb-1">To Account</label>
              <select value={toId} onChange={(e) => setToId(Number(e.target.value))} className="w-full px-2 py-2 border rounded-lg text-sm bg-white">
                <option value="">-- Select --</option>
                {(toType === 'cash' ? cashAccounts : bankAccounts).map((a) => (
                  <option key={a.id} value={a.id}>{'bank_name' in a ? a.bank_name : a.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Input label="Amount (PKR)" type="number" min="1" value={amountPkr || ''} onChange={(e) => setAmountPkr(parseFloat(e.target.value) || 0)} />
            <Input label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <Input label="Description" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="e.g. Cash deposit to bank" />
          <Button className="w-full" icon={<ArrowLeftRight size={15} />} loading={saving} onClick={handleTransfer}>Execute Transfer</Button>
        </div>

        <div className="lg:col-span-2 bg-white rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
          <Table headers={['Transfer #', 'Date', 'From', 'To', 'Amount', 'Description']}>
            {rows.map((r) => (
              <Tr key={r.id}>
                <Td className="font-mono text-xs font-semibold">{r.transfer_no}</Td>
                <Td>{r.transfer_date}</Td>
                <Td className="uppercase text-xs">{r.from_type}</Td>
                <Td className="uppercase text-xs">{r.to_type}</Td>
                <Td align="right" className="font-mono font-semibold">{formatPKR(r.amount_paisa)}</Td>
                <Td className="text-xs text-gray-500">{r.description}</Td>
              </Tr>
            ))}
          </Table>
        </div>
      </div>
      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
