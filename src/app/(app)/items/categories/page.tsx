'use client';
import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { PageHeader, Button, Input, Toast } from '@/components/ui';

export default function CategoriesUnitsPage() {
  const [categories, setCategories] = useState<Array<{ id: number; name: string }>>([]);
  const [units, setUnits] = useState<Array<{ id: number; name: string; short_name: string }>>([]);
  const [catName, setCatName] = useState('');
  const [unitName, setUnitName] = useState('');
  const [unitShort, setUnitShort] = useState('');
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  function load() {
    fetch('/api/items/meta').then((r) => r.json()).then((d) => {
      setCategories(d.categories || []);
      setUnits(d.units || []);
    });
  }
  useEffect(() => { load(); }, []);

  async function addCat() {
    if (!catName.trim()) return;
    const res = await fetch('/api/items/meta', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'category', name: catName }),
    });
    if (res.ok) { setCatName(''); load(); setToast({ msg: 'Category added', type: 'success' }); }
  }

  async function addUnit() {
    if (!unitName.trim()) return;
    const res = await fetch('/api/items/meta', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'unit', name: unitName, shortName: unitShort }),
    });
    if (res.ok) { setUnitName(''); setUnitShort(''); load(); setToast({ msg: 'Unit added', type: 'success' }); }
  }

  return (
    <div>
      <PageHeader title="Categories & Units" subtitle="Manage product categories and measurement units" />
      <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl">
        <div className="bg-white rounded-xl border p-5 space-y-4" style={{ borderColor: 'var(--border)' }}>
          <h3 className="font-semibold text-sm">Item Categories</h3>
          <div className="flex gap-2">
            <Input placeholder="New category name" value={catName} onChange={(e) => setCatName(e.target.value)} className="flex-1" />
            <Button size="sm" icon={<Plus size={14} />} onClick={addCat}>Add</Button>
          </div>
          <ul className="divide-y text-sm">
            {categories.map((c) => <li key={c.id} className="py-2">{c.name}</li>)}
          </ul>
        </div>
        <div className="bg-white rounded-xl border p-5 space-y-4" style={{ borderColor: 'var(--border)' }}>
          <h3 className="font-semibold text-sm">Measurement Units</h3>
          <div className="flex gap-2">
            <Input placeholder="Unit name" value={unitName} onChange={(e) => setUnitName(e.target.value)} className="flex-1" />
            <Input placeholder="Short" value={unitShort} onChange={(e) => setUnitShort(e.target.value)} className="w-20" />
            <Button size="sm" icon={<Plus size={14} />} onClick={addUnit}>Add</Button>
          </div>
          <ul className="divide-y text-sm">
            {units.map((u) => <li key={u.id} className="py-2 flex justify-between"><span>{u.name}</span><span className="text-gray-400">{u.short_name}</span></li>)}
          </ul>
        </div>
      </div>
      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
