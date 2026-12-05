'use client';
import { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { PageHeader, Button, Input, Toast } from '@/components/ui';
import { toMilliQty, todayISO, formatQty } from '@/lib/utils/money';
import { subscribeVoiceUIActions } from '@/lib/voice/ui-bridge';

export default function StockAdjustmentsPage() {
  const [items, setItems] = useState<Array<{ id: number; name: string; unit_name: string; current_stock_milli: number }>>([]);
  const [itemId, setItemId] = useState<number | ''>('');
  const [adjustmentDate, setAdjustmentDate] = useState(todayISO());
  const [adjustmentType, setAdjustmentType] = useState<'increase' | 'decrease' | 'damage'>('damage');
  const [qty, setQty] = useState(1);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  function load() {
    fetch('/api/items').then((r) => r.json()).then((d) => setItems(d.rows || []));
  }
  useEffect(() => { load(); }, []);

  useEffect(() => {
    return subscribeVoiceUIActions((action) => {
      if (action.type === 'stock:fill_adjust') {
        if (action.fields.itemId !== undefined) setItemId(action.fields.itemId);
        if (action.fields.adjustmentType) setAdjustmentType(action.fields.adjustmentType);
        if (action.fields.qty !== undefined) setQty(action.fields.qty);
        if (action.fields.reason !== undefined) setReason(action.fields.reason);
      }
    });
  }, []);

  async function handleSubmit() {
    if (!itemId || qty <= 0 || !reason.trim()) {
      setToast({ msg: 'Fill all required fields', type: 'error' });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/items/adjust', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemId: Number(itemId),
          adjustmentDate,
          adjustmentType,
          quantityMilli: toMilliQty(qty),
          reason,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Failed');
      setToast({ msg: `Stock adjustment ${d.adjustmentNo} recorded`, type: 'success' });
      setQty(1);
      setReason('');
      load();
    } catch (err: unknown) {
      setToast({ msg: (err as Error).message, type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <PageHeader title="Stock Adjustments & Damage" subtitle="Record stock increases, decreases, or damaged goods with accounting entries" />
      <div className="p-6 max-w-xl">
        <div className="bg-white rounded-xl border p-6 space-y-4" style={{ borderColor: 'var(--border)' }}>
          <div>
            <label className="text-xs font-medium block mb-1">Item *</label>
            <select value={itemId} onChange={(e) => setItemId(e.target.value ? Number(e.target.value) : '')}
              className="w-full px-3 py-2 rounded-lg border text-sm bg-white" style={{ borderColor: 'var(--border)' }}>
              <option value="">-- Select Item --</option>
              {items.map((it) => (
                <option key={it.id} value={it.id}>{it.name} (Stock: {formatQty(it.current_stock_milli)} {it.unit_name})</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium block mb-1">Adjustment Type</label>
              <select value={adjustmentType} onChange={(e) => setAdjustmentType(e.target.value as 'increase' | 'decrease' | 'damage')}
                className="w-full px-3 py-2 rounded-lg border text-sm bg-white" style={{ borderColor: 'var(--border)' }}>
                <option value="damage">Damage / Spoilage (-)</option>
                <option value="decrease">Manual Decrease (-)</option>
                <option value="increase">Manual Increase (+)</option>
              </select>
            </div>
            <Input label="Date" type="date" value={adjustmentDate} onChange={(e) => setAdjustmentDate(e.target.value)} />
          </div>
          <Input label="Quantity *" type="number" min="0.001" step="any" value={qty} onChange={(e) => setQty(parseFloat(e.target.value) || 0)} />
          <Input label="Reason *" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Damaged bags during unloading" />
          <Button icon={<CheckCircle2 size={15} />} loading={saving} onClick={handleSubmit}>Save Adjustment</Button>
        </div>
      </div>
      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
