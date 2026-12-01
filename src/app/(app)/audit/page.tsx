'use client';
import { useEffect, useState } from 'react';
import { PageHeader, Table, Tr, Td, Badge } from '@/components/ui';

export default function AuditLogsPage() {
  const [rows, setRows] = useState<Array<{
    id: number; username: string; action: string; record_type: string;
    reference_no: string; details: string; created_at: string;
  }>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/audit-logs').then((r) => r.json()).then((d) => setRows(d.rows || [])).finally(() => setLoading(false));
  }, []);

  return (
    <div>
      <PageHeader title="Audit Logs" subtitle="Immutable trail of all critical business & security operations" />
      <div className="bg-white mx-6 mt-4 rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
        <Table headers={['Time', 'User', 'Action', 'Record Type', 'Ref #', 'Details']} loading={loading}>
          {rows.map((r) => (
            <Tr key={r.id}>
              <Td className="text-xs font-mono">{r.created_at}</Td>
              <Td className="font-medium">{r.username}</Td>
              <Td><Badge label={r.action} color={r.action === 'CANCEL' ? 'red' : 'blue'} /></Td>
              <Td className="text-xs">{r.record_type}</Td>
              <Td className="font-mono text-xs">{r.reference_no || '—'}</Td>
              <Td className="text-xs text-gray-500">{r.details || '—'}</Td>
            </Tr>
          ))}
        </Table>
      </div>
    </div>
  );
}
