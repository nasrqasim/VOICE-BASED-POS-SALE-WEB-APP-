'use client';
import { useEffect, useState, useCallback } from 'react';
import { Plus, Search, BookOpen, AlertTriangle, Pencil } from 'lucide-react';
import { PageHeader, Button, Input, Table, Tr, Td, Badge, Modal, Toast } from '@/components/ui';
import { formatPKR, formatQty, toPaisa, toMilliQty } from '@/lib/utils/money';
import { subscribeVoiceUIActions } from '@/lib/voice/ui-bridge';

interface ItemRow {
  id: number; sku: string; name: string; category_id: number | null; category_name: string | null;
  unit_id: number | null; unit_name: string; purchase_price_paisa: number; sale_price_paisa: number;
  avg_cost_paisa: number; current_stock_milli: number; low_stock_limit_milli: number; synonyms: string;
}

export default function ItemsPage() {
  const [rows, setRows] = useState<ItemRow[]>([]);
  const [categories, setCategories] = useState<Array<{ id: number; name: string }>>([]);
  const [units, setUnits] = useState<Array<{ id: number; name: string }>>([]);
  const [search, setSearch] = useState('');
  const [lowStock, setLowStock] = useState(false);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [editItem, setEditItem] = useState<ItemRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const [form, setForm] = useState({
    name: '', categoryId: '', unitId: '', purchasePrice: 0, salePrice: 0,
    openingStock: 0, lowStockLimit: 5, barcode: '', synonyms: '', description: '',
  });

  const load = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams({ search, lowStock: lowStock ? '1' : '0' });
    fetch(`/api/items?${params}`)
      .then((r) => r.json())
      .then((d) => {
        setRows(d.rows || []);
        setCategories(d.categories || []);
        setUnits(d.units || []);
      })
      .finally(() => setLoading(false));
  }, [search, lowStock]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get('action') === 'add') setAddOpen(true);
      if (sp.get('lowStock') === '1') setLowStock(true);
    }
  }, []);

  useEffect(() => {
    return subscribeVoiceUIActions((action) => {
      if (action.type === 'items:open_add') setAddOpen(true);
      else if (action.type === 'items:fill_form') {
        setAddOpen(true);
        setForm((prev) => ({
          ...prev,
          name: action.fields.name !== undefined ? action.fields.name : prev.name,
          categoryId: action.fields.categoryId !== undefined ? action.fields.categoryId : prev.categoryId,
          unitId: action.fields.unitId !== undefined ? action.fields.unitId : prev.unitId,
          purchasePrice: action.fields.purchasePricePkr !== undefined ? action.fields.purchasePricePkr : prev.purchasePrice,
          salePrice: action.fields.salePricePkr !== undefined ? action.fields.salePricePkr : prev.salePrice,
          openingStock: action.fields.openingStock !== undefined ? action.fields.openingStock : prev.openingStock,
          lowStockLimit: action.fields.minStockAlert !== undefined ? action.fields.minStockAlert : prev.lowStockLimit,
          synonyms: action.fields.synonyms !== undefined ? action.fields.synonyms : prev.synonyms,
        }));
      } else if (action.type === 'items:save_form') {
        if (form.name.trim()) handleAdd();
      } else if (action.type === 'items:filter_low_stock') setLowStock(action.enabled);
      else if (action.type === 'items:search') setSearch(action.query);
    });
  });

  async function handleAdd() {
    setSaving(true);
    try {
      const res = await fetch('/api/items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name,
          categoryId: form.categoryId ? Number(form.categoryId) : null,
          unitId: form.unitId ? Number(form.unitId) : null,
          purchasePricePaisa: toPaisa(form.purchasePrice),
          salePricePaisa: toPaisa(form.salePrice),
          openingStockMilli: toMilliQty(form.openingStock),
          lowStockLimitMilli: toMilliQty(form.lowStockLimit),
          barcode: form.barcode,
          synonyms: form.synonyms,
          description: form.description,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      setToast({ msg: `Item "${form.name}" created`, type: 'success' });
      setAddOpen(false);
      setForm({ name: '', categoryId: '', unitId: '', purchasePrice: 0, salePrice: 0, openingStock: 0, lowStockLimit: 5, barcode: '', synonyms: '', description: '' });
      load();
    } catch (err: unknown) {
      setToast({ msg: (err as Error).message, type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEdit() {
    if (!editItem) return;
    setSaving(true);
    try {
      const res = await fetch('/api/items', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editItem.id,
          name: editItem.name,
          purchasePricePaisa: editItem.purchase_price_paisa,
          salePricePaisa: editItem.sale_price_paisa,
          synonyms: editItem.synonyms || '',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update item');
      setToast({ msg: `Updated "${editItem.name}"`, type: 'success' });
      setEditItem(null);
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
        title="Items & Products"
        subtitle={`${rows.length} active item${rows.length !== 1 ? 's' : ''}`}
        actions={<Button size="sm" icon={<Plus size={14} />} onClick={() => setAddOpen(true)}>Add Item</Button>}
      />

      <div className="px-6 py-4 bg-white border-b flex flex-wrap gap-3 items-center" style={{ borderColor: 'var(--border)' }}>
        <div className="relative flex-1 min-w-48 max-w-xs">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text" placeholder="Search item, SKU, synonyms…" value={search} onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 rounded-lg border text-sm" style={{ borderColor: 'var(--border)' }}
          />
        </div>
        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <input type="checkbox" checked={lowStock} onChange={(e) => setLowStock(e.target.checked)} />
          <span>Low Stock Only</span>
        </label>
      </div>

      <div className="bg-white mx-6 mt-4 rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
        <Table headers={['SKU', 'Item Name', 'Category', 'Purchase', 'Sale Price', 'Stock', 'Value', 'Ledger']} loading={loading}>
          {rows.map((it) => {
            const isLow = it.current_stock_milli <= it.low_stock_limit_milli;
            const stockVal = Math.round((Math.max(0, it.current_stock_milli) * it.avg_cost_paisa) / 1000);
            async function handleSaveEdit() {
    if (!editItem) return;
    setSaving(true);
    try {
      const res = await fetch('/api/items', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editItem.id,
          name: editItem.name,
          purchasePricePaisa: editItem.purchase_price_paisa,
          salePricePaisa: editItem.sale_price_paisa,
          synonyms: editItem.synonyms || '',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update item');
      setToast({ msg: `Updated "${editItem.name}"`, type: 'success' });
      setEditItem(null);
      load();
    } catch (err: unknown) {
      setToast({ msg: (err as Error).message, type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  return (
              <Tr key={it.id}>
                <Td className="font-mono text-xs">{it.sku}</Td>
                <Td>
                  <div className="font-semibold" style={{ color: 'var(--navy)' }}>{it.name}</div>
                  {it.synonyms && <div className="text-[11px] text-gray-400">Voice: {it.synonyms}</div>}
                </Td>
                <Td>{it.category_name || 'General'}</Td>
                <Td align="right" className="font-mono">{formatPKR(it.purchase_price_paisa)}</Td>
                <Td align="right" className="font-mono font-semibold">{formatPKR(it.sale_price_paisa)}</Td>
                <Td align="right">
                  <div className="inline-flex items-center gap-1">
                    {isLow && <AlertTriangle size={13} className="text-amber-600" />}
                    <Badge label={`${formatQty(it.current_stock_milli)} ${it.unit_name}`} color={isLow ? 'red' : 'green'} />
                  </div>
                </Td>
                <Td align="right" className="font-mono">{formatPKR(stockVal)}</Td>
                <Td>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => setEditItem(it)}
                      className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-indigo-600"
                      title="Edit item & voice aliases"
                    >
                      <Pencil size={13} /> Edit
                    </button>
                    <a href={`/items/${it.id}/ledger`} className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:underline">
                      <BookOpen size={14} /> Ledger
                    </a>
                  </div>
                </Td>
              </Tr>
            );
          })}
        </Table>
      </div>

      <Modal
        open={addOpen} onClose={() => setAddOpen(false)} title="Add Item"
        actions={<><Button variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button><Button onClick={handleAdd} loading={saving} disabled={!form.name.trim()}>Save Item</Button></>}
      >
        <div className="space-y-3">
          <Input label="Item Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. DG Cement 50kg" />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium block mb-1">Category</label>
              <select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm bg-white">
                <option value="">-- Select --</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium block mb-1">Unit</label>
              <select value={form.unitId} onChange={(e) => setForm({ ...form, unitId: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm bg-white">
                <option value="">-- Select --</option>
                {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Purchase Price (PKR)" type="number" min="0" value={form.purchasePrice || ''} onChange={(e) => setForm({ ...form, purchasePrice: parseFloat(e.target.value) || 0 })} />
            <Input label="Sale Price (PKR)" type="number" min="0" value={form.salePrice || ''} onChange={(e) => setForm({ ...form, salePrice: parseFloat(e.target.value) || 0 })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Opening Stock" type="number" min="0" step="any" value={form.openingStock || ''} onChange={(e) => setForm({ ...form, openingStock: parseFloat(e.target.value) || 0 })} />
            <Input label="Low Stock Limit" type="number" min="0" step="any" value={form.lowStockLimit} onChange={(e) => setForm({ ...form, lowStockLimit: parseFloat(e.target.value) || 0 })} />
          </div>
          <Input label="Voice Synonyms (comma-separated)" value={form.synonyms} onChange={(e) => setForm({ ...form, synonyms: e.target.value })} placeholder="e.g. cement, سیمنٹ, bori" />
        </div>
      </Modal>

      <Modal
        open={Boolean(editItem)} onClose={() => setEditItem(null)} title="Edit Item & Voice Aliases"
        actions={<><Button variant="secondary" onClick={() => setEditItem(null)}>Cancel</Button><Button onClick={handleSaveEdit} loading={saving}>Save Changes</Button></>}
      >
        {editItem && (
          <div className="space-y-3">
            <Input label="Item Name *" value={editItem.name} onChange={(e) => setEditItem({ ...editItem, name: e.target.value })} />
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Purchase Price (PKR)"
                type="number"
                min="0"
                value={editItem.purchase_price_paisa / 100}
                onChange={(e) => setEditItem({ ...editItem, purchase_price_paisa: toPaisa(parseFloat(e.target.value) || 0) })}
              />
              <Input
                label="Sale Price (PKR)"
                type="number"
                min="0"
                value={editItem.sale_price_paisa / 100}
                onChange={(e) => setEditItem({ ...editItem, sale_price_paisa: toPaisa(parseFloat(e.target.value) || 0) })}
              />
            </div>
            <Input
              label="Voice Aliases / Synonyms (comma-separated)"
              value={editItem.synonyms || ''}
              onChange={(e) => setEditItem({ ...editItem, synonyms: e.target.value })}
              placeholder="e.g. cement, seement, سیمنٹ"
            />
          </div>
        )}
      </Modal>

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
