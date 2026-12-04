'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Trash2, CheckCircle2 } from 'lucide-react';
import { PageHeader, Button, Input, Toast } from '@/components/ui';
import { formatPKR, toPaisa, fromPaisa, toMilliQty, calcLineTotalPaisa, todayISO } from '@/lib/utils/money';
import { subscribeVoiceUIActions } from '@/lib/voice/ui-bridge';

export default function NewPurchasePage() {
  const router = useRouter();
  const [vendors, setVendors] = useState<Array<{ id: number; name: string }>>([]);
  const [items, setItems] = useState<Array<{ id: number; name: string; unit_name: string; purchase_price_paisa: number }>>([]);
  const [bankAccounts, setBankAccounts] = useState<Array<{ id: number; bank_name: string }>>([]);

  const [vendorId, setVendorId] = useState<number | ''>('');
  const [purchaseDate, setPurchaseDate] = useState(todayISO());
  const [vendorInvoiceNo, setVendorInvoiceNo] = useState('');
  const [lines, setLines] = useState<Array<{ itemId: number | ''; qty: number; ratePkr: number; discountPkr: number }>>([
    { itemId: '', qty: 1, ratePkr: 0, discountPkr: 0 },
  ]);
  const [freightPkr, setFreightPkr] = useState(0);
  const [otherPkr, setOtherPkr] = useState(0);
  const [discountPkr, setDiscountPkr] = useState(0);
  const [cashPaidPkr, setCashPaidPkr] = useState(0);
  const [bankPaidPkr, setBankPaidPkr] = useState(0);
  const [bankAccId, setBankAccId] = useState<number | ''>('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => {
    Promise.all([
      fetch('/api/vendors?pageSize=200').then((r) => r.json()),
      fetch('/api/items').then((r) => r.json()),
      fetch('/api/finance/accounts').then((r) => r.json()),
    ]).then(([v, i, a]) => {
      setVendors(v.rows || []);
      setItems(i.rows || []);
      setBankAccounts(a.bankAccounts || []);
      if (a.bankAccounts?.[0]) setBankAccId(a.bankAccounts[0].id);
    });
  }, []);

  useEffect(() => {
    return subscribeVoiceUIActions((action) => {
      if (action.type === 'purchases:set_vendor') {
        setVendorId(action.vendorId);
      } else if (action.type === 'purchases:add_item') {
        const found = items.find((i) => i.id === action.itemId);
        setLines((prev) => {
          const withoutEmpty = prev.filter((r) => r.itemId !== '');
          const idx = withoutEmpty.findIndex((r) => r.itemId === action.itemId);
          if (idx >= 0) {
            const next = [...withoutEmpty];
            next[idx] = { ...next[idx], qty: action.qty, ratePkr: action.ratePkr ?? next[idx].ratePkr };
            return next;
          }
          return [
            ...withoutEmpty,
            {
              itemId: action.itemId,
              qty: action.qty,
              ratePkr: action.ratePkr ?? (found ? fromPaisa(found.purchase_price_paisa) : 0),
              discountPkr: 0,
            },
          ];
        });
      }
    });
  }, [items]);

  const subtotalPaisa = lines.reduce((sum, l) => {
    if (!l.itemId) return sum;
    return sum + calcLineTotalPaisa(toMilliQty(l.qty), toPaisa(l.ratePkr), toPaisa(l.discountPkr));
  }, 0);
  const grandTotalPaisa = Math.max(0, subtotalPaisa - toPaisa(discountPkr) + toPaisa(freightPkr) + toPaisa(otherPkr));
  const totalPaidPaisa = toPaisa(cashPaidPkr) + toPaisa(bankPaidPkr);

  async function handleSave() {
    if (!vendorId) { setToast({ msg: 'Select a vendor', type: 'error' }); return; }
    const validLines = lines.filter((l) => l.itemId && l.qty > 0);
    if (validLines.length === 0) { setToast({ msg: 'Add at least one item', type: 'error' }); return; }

    const payments: Array<{ method: 'cash' | 'bank'; accountId?: number | null; amountPaisa: number }> = [];
    if (cashPaidPkr > 0) payments.push({ method: 'cash', accountId: 1, amountPaisa: toPaisa(cashPaidPkr) });
    if (bankPaidPkr > 0) payments.push({ method: 'bank', accountId: bankAccId || null, amountPaisa: toPaisa(bankPaidPkr) });

    setSaving(true);
    try {
      const res = await fetch('/api/purchases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          purchaseDate,
          vendorId: Number(vendorId),
          vendorInvoiceNo,
          items: validLines.map((l) => ({
            itemId: Number(l.itemId),
            quantityMilli: toMilliQty(l.qty),
            ratePaisa: toPaisa(l.ratePkr),
            discountPaisa: toPaisa(l.discountPkr),
          })),
          discountPaisa: toPaisa(discountPkr),
          freightPaisa: toPaisa(freightPkr),
          otherChargesPaisa: toPaisa(otherPkr),
          payments,
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save purchase');
      router.push(`/purchases/${data.purchase.id}`);
    } catch (err: unknown) {
      setToast({ msg: (err as Error).message, type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <PageHeader title="New Purchase" subtitle="Record supplier purchase and update inventory & weighted average cost" />

      <div className="p-6 max-w-5xl mx-auto space-y-6">
        <div className="bg-white rounded-xl border p-6 space-y-4" style={{ borderColor: 'var(--border)' }}>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="text-xs font-medium block mb-1">Vendor *</label>
              <select
                value={vendorId} onChange={(e) => setVendorId(e.target.value ? Number(e.target.value) : '')}
                className="w-full px-3 py-2 rounded-lg border text-sm bg-white" style={{ borderColor: 'var(--border)' }}
              >
                <option value="">-- Select Vendor --</option>
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </div>
            <Input label="Purchase Date" type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
            <Input label="Vendor Invoice #" value={vendorInvoiceNo} onChange={(e) => setVendorInvoiceNo(e.target.value)} placeholder="Optional" />
          </div>

          <div className="space-y-2 pt-2">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold" style={{ color: 'var(--navy)' }}>Purchase Items</h3>
              <Button size="sm" variant="secondary" icon={<Plus size={14} />} onClick={() => setLines([...lines, { itemId: '', qty: 1, ratePkr: 0, discountPkr: 0 }])}>
                Add Row
              </Button>
            </div>
            {lines.map((l, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-end bg-slate-50 p-2.5 rounded-lg">
                <div className="col-span-5">
                  <label className="text-[10px] text-gray-500 block">Item</label>
                  <select
                    value={l.itemId}
                    onChange={(e) => {
                      const id = e.target.value ? Number(e.target.value) : '';
                      const found = items.find((i) => i.id === id);
                      setLines((p) => p.map((r, i) => (i === idx ? { ...r, itemId: id, ratePkr: found ? fromPaisa(found.purchase_price_paisa) : 0 } : r)));
                    }}
                    className="w-full px-2 py-1.5 rounded border text-sm bg-white"
                  >
                    <option value="">-- Select Item --</option>
                    {items.map((it) => <option key={it.id} value={it.id}>{it.name} ({it.unit_name})</option>)}
                  </select>
                </div>
                <div className="col-span-2">
                  <Input label="Qty" type="number" min="0.001" step="any" value={l.qty} onChange={(e) => setLines((p) => p.map((r, i) => (i === idx ? { ...r, qty: parseFloat(e.target.value) || 0 } : r)))} />
                </div>
                <div className="col-span-2">
                  <Input label="Rate" type="number" min="0" value={l.ratePkr} onChange={(e) => setLines((p) => p.map((r, i) => (i === idx ? { ...r, ratePkr: parseFloat(e.target.value) || 0 } : r)))} />
                </div>
                <div className="col-span-2 text-right pb-2 font-mono text-sm font-semibold">
                  {l.itemId ? formatPKR(calcLineTotalPaisa(toMilliQty(l.qty), toPaisa(l.ratePkr), toPaisa(l.discountPkr))) : 'PKR 0'}
                </div>
                <div className="col-span-1 text-right pb-1.5">
                  <button onClick={() => setLines((p) => p.filter((_, i) => i !== idx))} className="text-red-500"><Trash2 size={16} /></button>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 md:grid-cols-6 gap-3 pt-2">
            <Input label="Discount" type="number" min="0" value={discountPkr || ''} onChange={(e) => setDiscountPkr(parseFloat(e.target.value) || 0)} />
            <Input label="Freight" type="number" min="0" value={freightPkr || ''} onChange={(e) => setFreightPkr(parseFloat(e.target.value) || 0)} />
            <Input label="Other Charges" type="number" min="0" value={otherPkr || ''} onChange={(e) => setOtherPkr(parseFloat(e.target.value) || 0)} />
            <Input label="Cash Paid" type="number" min="0" value={cashPaidPkr || ''} onChange={(e) => setCashPaidPkr(parseFloat(e.target.value) || 0)} />
            <Input label="Bank Paid" type="number" min="0" value={bankPaidPkr || ''} onChange={(e) => setBankPaidPkr(parseFloat(e.target.value) || 0)} />
            <div>
              <label className="text-xs font-medium block mb-1">Bank</label>
              <select value={bankAccId} onChange={(e) => setBankAccId(e.target.value ? Number(e.target.value) : '')} className="w-full px-2 py-2 rounded-lg border text-sm bg-white">
                <option value="">-- Bank --</option>
                {bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.bank_name}</option>)}
              </select>
            </div>
          </div>

          <Input label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />

          <div className="p-4 rounded-xl bg-slate-900 text-white flex items-center justify-between">
            <span>Grand Total: <strong>{formatPKR(grandTotalPaisa)}</strong></span>
            <span>Paid: <strong>{formatPKR(totalPaidPaisa)}</strong></span>
            <span className="text-amber-400">Payable Due: <strong>{formatPKR(grandTotalPaisa - totalPaidPaisa)}</strong></span>
          </div>

          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => router.push('/purchases')}>Cancel</Button>
            <Button icon={<CheckCircle2 size={16} />} loading={saving} onClick={handleSave}>Save Purchase</Button>
          </div>
        </div>
      </div>

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
