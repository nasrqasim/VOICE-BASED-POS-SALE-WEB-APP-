'use client';
import { useEffect, useState, useCallback } from 'react';
import { CheckCircle2, Printer } from 'lucide-react';
import { PageHeader, Button, Input, Table, Tr, Td, Badge, Toast } from '@/components/ui';
import { formatPKR, toPaisa, todayISO } from '@/lib/utils/money';
import { openA4TablePrintWindow } from '@/components/print/A4PrintUtils';
import { subscribeVoiceUIActions } from '@/lib/voice/ui-bridge';

export function PartyVoucherPage({
  mode,
  title,
  subtitle,
}: {
  mode: 'cash_receipt' | 'cash_payment' | 'bank_receipt' | 'bank_payment';
  title: string;
  subtitle: string;
}) {
  const isBank = mode.startsWith('bank');
  const isReceipt = mode.endsWith('receipt');

  const [partyType, setPartyType] = useState<'customer' | 'vendor'>(isReceipt ? 'customer' : 'vendor');
  const [customers, setCustomers] = useState<Array<{ id: number; name: string }>>([]);
  const [vendors, setVendors] = useState<Array<{ id: number; name: string }>>([]);
  const [accounts, setAccounts] = useState<Array<{ id: number; name?: string; bank_name?: string; account_title?: string }>>([]);
  const [rows, setRows] = useState<Array<{
    id: number; tx_no: string; tx_date: string; party_name: string; party_type: string;
    account_name: string; amount_paisa: number; reference_no: string; description: string;
  }>>([]);

  const [partyId, setPartyId] = useState<number | ''>('');
  const [accountId, setAccountId] = useState<number | ''>('');
  const [amountPkr, setAmountPkr] = useState<number>(0);
  const [txDate, setTxDate] = useState(todayISO());
  const [referenceNo, setReferenceNo] = useState('');
  const [remarks, setRemarks] = useState('');
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const load = useCallback(async () => {
    const [cu, ve, acc, vx] = await Promise.all([
      fetch('/api/customers?pageSize=200').then((r) => r.json()),
      fetch('/api/vendors?pageSize=200').then((r) => r.json()),
      fetch('/api/finance/accounts').then((r) => r.json()),
      fetch(`/api/finance/vouchers?mode=${mode}`).then((r) => r.json()),
    ]);
    setCustomers(cu.rows || []);
    setVendors(ve.rows || []);
    const list = isBank ? acc.bankAccounts || [] : acc.cashAccounts || [];
    setAccounts(list);
    if (list[0] && !accountId) setAccountId(list[0].id);
    setRows(vx.rows || []);
  }, [mode, isBank, accountId]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const onRefresh = () => load();
    window.addEventListener('erp-voice-refresh', onRefresh);
    return () => window.removeEventListener('erp-voice-refresh', onRefresh);
  }, [load]);

  useEffect(() => {
    return subscribeVoiceUIActions((action) => {
      if (action.type === 'vouchers:fill_form') {
        if (action.fields.partyType) setPartyType(action.fields.partyType);
        if (action.fields.partyId !== undefined) setPartyId(action.fields.partyId);
        if (action.fields.accountId !== undefined) setAccountId(action.fields.accountId);
        if (action.fields.amountPkr !== undefined) setAmountPkr(action.fields.amountPkr);
        if (action.fields.remarks !== undefined) setRemarks(action.fields.remarks);
      }
    });
  }, []);

  async function handleSubmit() {
    if (!partyId || !accountId || amountPkr <= 0) {
      setToast({ msg: 'Please select party, account, and valid amount', type: 'error' });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/finance/vouchers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          partyType,
          partyId: Number(partyId),
          accountId: Number(accountId),
          amountPaisa: toPaisa(amountPkr),
          txDate,
          referenceNo,
          remarks,
          idempotencyKey: `${mode}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Failed');
      setToast({ msg: `Voucher ${d.txNo} posted successfully`, type: 'success' });
      setAmountPkr(0);
      setReferenceNo('');
      setRemarks('');
      load();
    } catch (err: unknown) {
      setToast({ msg: (err as Error).message, type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  const parties = partyType === 'customer' ? customers : vendors;

  return (
    <div>
      <PageHeader
        title={title}
        subtitle={subtitle}
        actions={
          <Button
            variant="secondary" size="sm" icon={<Printer size={14} />}
            onClick={() => openA4TablePrintWindow({
              companyName: 'Business ERP', title,
              headers: ['Voucher #', 'Date', 'Party', 'Account', 'Amount', 'Remarks'],
              rows: rows.map((r) => [r.tx_no, r.tx_date, r.party_name, r.account_name || '', formatPKR(r.amount_paisa), r.description]),
            })}
          >A4 Print</Button>
        }
      />

      <div className="p-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white rounded-xl border p-5 space-y-4 h-fit" style={{ borderColor: 'var(--border)' }}>
          <h3 className="font-semibold text-sm" style={{ color: 'var(--navy)' }}>New {title}</h3>
          <div>
            <label className="text-xs font-medium block mb-1">Party Type</label>
            <select value={partyType} onChange={(e) => { setPartyType(e.target.value as 'customer' | 'vendor'); setPartyId(''); }}
              className="w-full px-3 py-2 rounded-lg border text-sm bg-white" style={{ borderColor: 'var(--border)' }}>
              <option value="customer">Customer</option>
              <option value="vendor">Vendor</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-medium block mb-1">{partyType === 'customer' ? 'Customer' : 'Vendor'} *</label>
            <select value={partyId} onChange={(e) => setPartyId(e.target.value ? Number(e.target.value) : '')}
              className="w-full px-3 py-2 rounded-lg border text-sm bg-white" style={{ borderColor: 'var(--border)' }}>
              <option value="">-- Select --</option>
              {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs font-medium block mb-1">{isBank ? 'Bank Account' : 'Cash Account'} *</label>
            <select value={accountId} onChange={(e) => setAccountId(e.target.value ? Number(e.target.value) : '')}
              className="w-full px-3 py-2 rounded-lg border text-sm bg-white" style={{ borderColor: 'var(--border)' }}>
              <option value="">-- Select Account --</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{isBank ? `${a.bank_name} - ${a.account_title}` : a.name}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Amount (PKR) *" type="number" min="1" value={amountPkr || ''} onChange={(e) => setAmountPkr(parseFloat(e.target.value) || 0)} />
            <Input label="Date" type="date" value={txDate} onChange={(e) => setTxDate(e.target.value)} />
          </div>
          <Input label="Reference #" value={referenceNo} onChange={(e) => setReferenceNo(e.target.value)} placeholder="Optional" />
          <Input label="Remarks" value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Payment details" />
          <Button className="w-full" icon={<CheckCircle2 size={15} />} loading={saving} onClick={handleSubmit}>
            Post Voucher
          </Button>
        </div>

        <div className="lg:col-span-2 bg-white rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
          <Table headers={['Voucher #', 'Date', 'Party', 'Account', 'Amount', 'Remarks']}>
            {rows.map((r) => (
              <Tr key={r.id}>
                <Td className="font-mono text-xs font-semibold">{r.tx_no}</Td>
                <Td>{r.tx_date}</Td>
                <Td>
                  <span className="font-medium">{r.party_name}</span>{' '}
                  <Badge label={r.party_type || ''} color="gray" />
                </Td>
                <Td className="text-xs">{r.account_name || '—'}</Td>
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
