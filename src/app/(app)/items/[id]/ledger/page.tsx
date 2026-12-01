'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { PageHeader, Button, Table, Tr, Td, Badge } from '@/components/ui';
import { formatPKR, formatQty } from '@/lib/utils/money';

export default function ItemLedgerPage() {
  const { id } = useParams<{ id: string }>();
  const [item, setItem] = useState<{ name: string; sku: string; unit_name: string; current_stock_milli: number; avg_cost_paisa: number } | null>(null);
  const [movements, setMovements] = useState<Array<{
    id: number; movement_date: string; movement_type: string; quantity_milli: number;
    unit_cost_paisa: number; stock_after_milli: number; reference_no: string; party_name: string; notes: string;
  }>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`/api/items/${id}/ledger`)
      .then((r) => r.json())
      .then((d) => { setItem(d.item); setMovements(d.movements || []); })
      .finally(() => setLoading(false));
  }, [id]);

  return (
    <div>
      <PageHeader
        title={`${item?.name || 'Item'} — Stock Ledger`}
        subtitle={item ? `SKU: ${item.sku} | Current Stock: ${formatQty(item.current_stock_milli)} ${item.unit_name} | Avg Cost: ${formatPKR(item.avg_cost_paisa)}` : ''}
        actions={<a href="/items"><Button variant="secondary" size="sm" icon={<ArrowLeft size={14} />}>Back to Items</Button></a>}
      />
      <div className="bg-white mx-6 mt-4 rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
        <Table headers={['Date', 'Type', 'Ref #', 'Party', 'Qty Change', 'Unit Cost', 'Stock After', 'Notes']} loading={loading}>
          {movements.map((m) => (
            <Tr key={m.id}>
              <Td>{m.movement_date}</Td>
              <Td><Badge label={m.movement_type.toUpperCase()} color={m.quantity_milli >= 0 ? 'green' : 'red'} /></Td>
              <Td className="font-mono text-xs">{m.reference_no || '—'}</Td>
              <Td>{m.party_name || '—'}</Td>
              <Td align="right" className="font-mono font-semibold">
                <span style={{ color: m.quantity_milli >= 0 ? 'var(--emerald)' : 'var(--danger)' }}>
                  {m.quantity_milli >= 0 ? '+' : ''}{formatQty(m.quantity_milli)}
                </span>
              </Td>
              <Td align="right" className="font-mono">{formatPKR(m.unit_cost_paisa)}</Td>
              <Td align="right" className="font-mono font-bold">{formatQty(m.stock_after_milli)}</Td>
              <Td className="text-xs text-gray-500">{m.notes}</Td>
            </Tr>
          ))}
        </Table>
      </div>
    </div>
  );
}
