'use client';
import { useEffect, useState } from 'react';
import { PageHeader, Table, Tr, Td, Badge } from '@/components/ui';
import { formatPKR, formatQty } from '@/lib/utils/money';

export default function StockLedgerPage() {
  const [rows, setRows] = useState<Array<{
    id: number; movement_date: string; item_name: string; unit_name: string;
    movement_type: string; quantity_milli: number; unit_cost_paisa: number;
    stock_after_milli: number; reference_no: string; party_name: string;
  }>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/reports?type=stock_movements&startDate=2000-01-01&endDate=2099-12-31')
      .then((r) => r.json())
      .then((d) => setRows(d.rows || []))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div>
      <PageHeader title="Stock Ledger" subtitle="Complete traceable stock movement history across all items" />
      <div className="bg-white mx-6 mt-4 rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
        <Table headers={['Date', 'Item', 'Type', 'Ref #', 'Party', 'Qty Change', 'Unit Cost', 'After']} loading={loading}>
          {rows.map((m) => (
            <Tr key={m.id}>
              <Td>{m.movement_date}</Td>
              <Td className="font-semibold">{m.item_name}</Td>
              <Td><Badge label={m.movement_type.toUpperCase()} color={m.quantity_milli >= 0 ? 'green' : 'red'} /></Td>
              <Td className="font-mono text-xs">{m.reference_no || '—'}</Td>
              <Td>{m.party_name || '—'}</Td>
              <Td align="right" className="font-mono font-semibold">
                {m.quantity_milli >= 0 ? '+' : ''}{formatQty(m.quantity_milli)} {m.unit_name}
              </Td>
              <Td align="right" className="font-mono">{formatPKR(m.unit_cost_paisa)}</Td>
              <Td align="right" className="font-mono font-bold">{formatQty(m.stock_after_milli)}</Td>
            </Tr>
          ))}
        </Table>
      </div>
    </div>
  );
}
