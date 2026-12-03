'use client';
import { useEffect, useState, useCallback } from 'react';
import { CheckCircle2, Printer } from 'lucide-react';
import { PageHeader, Button, Input, Table, Tr, Td, Badge, Toast } from '@/components/ui';
import { formatPKR, toPaisa, todayISO } from '@/lib/utils/money';
import { openA4TablePrintWindow } from '@/components/print/A4PrintUtils';
import { subscribeVoiceUIActions } from '@/lib/voice/ui-bridge';

export default function ExpensesPage() {
  const [rows, setRows] = useState<Array<{ id: number; expense_no: string; expense_date: string; category_name: string; amount_paisa: number; payment_method: string; description: string }>>([]);
  const [categories, setCategories] = useState<Array<{ id: number; name: string }>>([]);
  const [cashAccounts, setCashAccounts] = useState<Array<{ id: number; name: string }>>([]);
  const [bankAccounts, setBankAccounts] = useState<Array<{ id: number; bank_name: string }>>([]);

  const [categoryId, setCategoryId] = useState<number | ''>('');
  const [amountPkr, setAmountPkr] = useState(0);
  const [date, setDate] = useState(todayISO());
  const [method, setMethod] = useState<'cash' | 'bank'>('cash');
  const [accountId, setAccountId] = useState<number | ''>(1);
  const [desc, setDesc] = useState('');
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const load = useCallback(async () => {
    const [ex, acc] = await Promise.all([
      fetch('/api/finance/expenses').then((r) => r.json()),
      fetch('/api/finance/accounts').then((r) => r.json()),
    ]);
    setRows(ex.rows || []);
    setCategories(ex.categories || []);
    if (ex.categories?.[0] && !categoryId) setCategoryId(ex.categories[0].id);
    setCashAccounts(acc.cashAccounts || []);
    setBankAccounts(acc.bankAccounts || []);
  }, [categoryId]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const onRefresh = () => load();
    window.addEventListener('erp-voice-refresh', onRefresh);
    return () => window.removeEventListener('erp-voice-refresh', onRefresh);
  }, [load]);

  useEffect(() => {
    return subscribeVoiceUIActions((action) => {
      if (action.type === 'expenses:fill_form') {
        if (action.fields.categoryId !== undefined) setCategoryId(action.fields.categoryId);
        if (action.fields.amountPkr !== undefined) setAmountPkr(action.fields.amountPkr);
        if (action.fields.method !== undefined) {
          setMethod(action.fields.method);
          setAccountId(
            action.fields.method === 'cash' ? (cashAccounts[0]?.id ?? 1) : (bankAccounts[0]?.id ?? '')
          );
        }
        if (action.fields.description !== undefined) setDesc(action.fields.description);
      } else if (action.type === 'expenses:print_report') {
        openA4TablePrintWindow({
          companyName: 'Business ERP',
          title: 'Expense Report',
          headers: ['Expense #', 'Date', 'Category', 'Method', 'Amount', 'Description'],
          rows: rows.map((r) => [r.expense_no, r.expense_date, r.category_name, r.payment_method.toUpperCase(), formatPKR(r.amount_paisa), r.description]),
        });
      }
    });
  }, [bankAccounts, cashAccounts, rows]);

  async function handleAdd() {
    if (!categoryId || !accountId || amountPkr <= 0) {
      setToast({ msg: 'Fill all required fields', type: 'error' });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/finance/expenses', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          categoryId: Number(categoryId), expenseDate: date,
          amountPaisa: toPaisa(amountPkr), paymentMethod: method,
          accountId: Number(accountId), description: desc,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Failed');
      setToast({ msg: `Expense ${d.expenseNo} recorded`, type: 'success' });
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
      <PageHeader
        title="Expenses"
        subtitle="Record operating expenses (updates Cash/Bank & Profit & Loss)"
        actions={
          <Button variant="secondary" size="sm" icon={<Printer size={14} />}
            onClick={() => openA4TablePrintWindow({
              companyName: 'Business ERP', title: 'Expense Report',
              headers: ['Expense #', 'Date', 'Category', 'Method', 'Amount', 'Description'],
              rows: rows.map((r) => [r.expense_no, r.expense_date, r.category_name, r.payment_method.toUpperCase(), formatPKR(r.amount_paisa), r.description]),
            })}
          >A4 Print</Button>
        }
      />

      <div className="p-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white rounded-xl border p-5 space-y-3 h-fit" style={{ borderColor: 'var(--border)' }}>
          <h3 className="font-semibold text-sm">Record Expense</h3>
          <div>
            <label className="text-xs font-medium block mb-1">Category *</label>
            <select value={categoryId} onChange={(e) => setCategoryId(Number(e.target.value))} className="w-full px-3 py-2 border rounded-lg text-sm bg-white">
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Input label="Amount (PKR) *" type="number" min="1" value={amountPkr || ''} onChange={(e) => setAmountPkr(parseFloat(e.target.value) || 0)} />
            <Input label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs font-medium block mb-1">Payment Method</label>
              <select value={method} onChange={(e) => {
                const m = e.target.value as 'cash' | 'bank';
                setMethod(m);
                setAccountId(m === 'cash' ? (cashAccounts[0]?.id ?? 1) : (bankAccounts[0]?.id ?? ''));
              }} className="w-full px-2 py-2 border rounded-lg text-sm bg-white">
                <option value="cash">Cash</option>
                <option value="bank">Bank</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium block mb-1">Account</label>
              <select value={accountId} onChange={(e) => setAccountId(Number(e.target.value))} className="w-full px-2 py-2 border rounded-lg text-sm bg-white">
                {(method === 'cash' ? cashAccounts : bankAccounts).map((a) => (
                  <option key={a.id} value={a.id}>{'bank_name' in a ? a.bank_name : a.name}</option>
                ))}
              </select>
            </div>
          </div>
          <Input label="Description" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="e.g. Diesel for generator" />
          <Button className="w-full" icon={<CheckCircle2 size={15} />} loading={saving} onClick={handleAdd}>Save Expense</Button>
        </div>

        <div className="lg:col-span-2 bg-white rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
          <Table headers={['Expense #', 'Date', 'Category', 'Method', 'Amount', 'Description']}>
            {rows.map((r) => (
              <Tr key={r.id}>
                <Td className="font-mono text-xs">{r.expense_no}</Td>
                <Td>{r.expense_date}</Td>
                <Td><Badge label={r.category_name} color="blue" /></Td>
                <Td className="uppercase text-xs">{r.payment_method}</Td>
                <Td align="right" className="font-mono font-semibold text-red-600">{formatPKR(r.amount_paisa)}</Td>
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
