'use client';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { PageHeader, Table, Tr, Td } from '@/components/ui';

export default function GlobalSearchPage() {
  const sp = useSearchParams();
  const q = sp.get('q') || '';
  const [customers, setCustomers] = useState<Array<{ id: number; name: string; phone: string }>>([]);
  const [items, setItems] = useState<Array<{ id: number; name: string; sku: string }>>([]);
  const [sales, setSales] = useState<Array<{ id: number; invoice_no: string; customer_name: string }>>([]);

  useEffect(() => {
    if (!q) return;
    Promise.all([
      fetch(`/api/customers?search=${encodeURIComponent(q)}`).then((r) => r.json()),
      fetch(`/api/items?search=${encodeURIComponent(q)}`).then((r) => r.json()),
      fetch(`/api/sales?search=${encodeURIComponent(q)}`).then((r) => r.json()),
    ]).then(([c, i, s]) => {
      setCustomers(c.rows || []);
      setItems(i.rows || []);
      setSales(s.rows || []);
    });
  }, [q]);

  return (
    <div>
      <PageHeader title={`Search: "${q}"`} subtitle="Results across customers, items, and sales invoices" />
      <div className="p-6 grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white rounded-xl border p-4">
          <h3 className="font-semibold text-sm mb-2">Customers ({customers.length})</h3>
          <Table headers={['Name', 'Phone']}>
            {customers.map((c) => <Tr key={c.id}><Td><a href={`/customers/${c.id}/ledger`} className="text-indigo-600 hover:underline">{c.name}</a></Td><Td>{c.phone}</Td></Tr>)}
          </Table>
        </div>
        <div className="bg-white rounded-xl border p-4">
          <h3 className="font-semibold text-sm mb-2">Items ({items.length})</h3>
          <Table headers={['SKU', 'Name']}>
            {items.map((it) => <Tr key={it.id}><Td>{it.sku}</Td><Td><a href={`/items/${it.id}/ledger`} className="text-indigo-600 hover:underline">{it.name}</a></Td></Tr>)}
          </Table>
        </div>
        <div className="bg-white rounded-xl border p-4">
          <h3 className="font-semibold text-sm mb-2">Sales Invoices ({sales.length})</h3>
          <Table headers={['Invoice', 'Customer']}>
            {sales.map((s) => <Tr key={s.id}><Td><a href={`/sales/${s.id}`} className="text-indigo-600 hover:underline">{s.invoice_no}</a></Td><Td>{s.customer_name}</Td></Tr>)}
          </Table>
        </div>
      </div>
    </div>
  );
}
