'use client';
import { useEffect, useState } from 'react';
import { Printer, FileDown, FileSpreadsheet } from 'lucide-react';
import { PageHeader, Button, Table, Tr, Td, Badge } from '@/components/ui';
import { formatPKR } from '@/lib/utils/money';
import { openA4TablePrintWindow } from '@/components/print/A4PrintUtils';
import { exportTableToPDF, exportTableToExcel } from '@/lib/export/exports';
import { subscribeVoiceUIActions } from '@/lib/voice/ui-bridge';

export default function CashManagementPage() {
  const [accounts, setAccounts] = useState<Array<{ id: number; name: string; opening_balance_paisa: number; total_in_paisa: number; total_out_paisa: number; balance_paisa: number }>>([]);
  const [selectedId, setSelectedId] = useState<number>(1);
  const [ledger, setLedger] = useState<Array<{ id: number; tx_no: string; tx_date: string; tx_type: string; party_name: string; reference_no: string; description: string; direction: string; amount_paisa: number; running_balance_paisa: number }>>([]);

  useEffect(() => {
    fetch(`/api/finance/accounts?cashAccountId=${selectedId}`)
      .then((r) => r.json())
      .then((d) => {
        setAccounts(d.cashAccounts || []);
        setLedger(d.cashLedger || []);
      });
  }, [selectedId]);

  const activeAcc = accounts.find((a) => a.id === selectedId);
  const headers = ['Date', 'Ref #', 'Type', 'Party', 'Description', 'Cash IN', 'Cash OUT', 'Balance'];
  const exportRows = ledger.map((l) => [
    l.tx_date, l.reference_no || l.tx_no, l.tx_type.toUpperCase(), l.party_name || '—',
    l.description, l.direction === 'in' ? formatPKR(l.amount_paisa) : '—',
    l.direction === 'out' ? formatPKR(l.amount_paisa) : '—', formatPKR(l.running_balance_paisa),
  ]);

  useEffect(() => {
    return subscribeVoiceUIActions((action) => {
      if (action.type === 'cash:print_book') {
        openA4TablePrintWindow({ companyName: 'Business ERP', title: 'Cash Ledger', headers, rows: exportRows });
      }
    });
  }, [exportRows, headers]);

  return (
    <div>
      <PageHeader
        title="Cash Management"
        subtitle="Cash accounts and complete cash ledger"
        actions={
          <>
            <Button variant="secondary" size="sm" icon={<Printer size={14} />} onClick={() => openA4TablePrintWindow({ companyName: 'Business ERP', title: 'Cash Ledger', headers, rows: exportRows })}>A4 Print</Button>
            <Button variant="secondary" size="sm" icon={<FileDown size={14} />} onClick={() => exportTableToPDF({ title: 'Cash Ledger', headers, rows: exportRows, fileName: 'cash-ledger.pdf' })}>PDF</Button>
            <Button variant="secondary" size="sm" icon={<FileSpreadsheet size={14} />} onClick={() => exportTableToExcel({ title: 'Cash Ledger', headers, rows: exportRows, fileName: 'cash-ledger.xlsx' })}>Excel</Button>
          </>
        }
      />

      <div className="px-6 pt-4 grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border p-4" style={{ borderColor: 'var(--border)' }}>
          <div className="text-xs text-gray-500">Opening Cash</div>
          <div className="text-lg font-bold mt-1">{formatPKR(activeAcc?.opening_balance_paisa || 0)}</div>
        </div>
        <div className="bg-white rounded-xl border p-4" style={{ borderColor: 'var(--border)' }}>
          <div className="text-xs text-gray-500">Total Cash IN</div>
          <div className="text-lg font-bold mt-1 text-emerald-700">{formatPKR(activeAcc?.total_in_paisa || 0)}</div>
        </div>
        <div className="bg-white rounded-xl border p-4" style={{ borderColor: 'var(--border)' }}>
          <div className="text-xs text-gray-500">Total Cash OUT</div>
          <div className="text-lg font-bold mt-1 text-red-600">{formatPKR(activeAcc?.total_out_paisa || 0)}</div>
        </div>
        <div className="bg-white rounded-xl border p-4" style={{ borderColor: 'var(--indigo)' }}>
          <div className="text-xs text-gray-500">Current Cash Balance</div>
          <div className="text-lg font-bold mt-1" style={{ color: 'var(--indigo)' }}>{formatPKR(activeAcc?.balance_paisa || 0)}</div>
        </div>
      </div>

      <div className="px-6 pt-4 flex gap-2">
        {accounts.map((a) => (
          <Button key={a.id} size="sm" variant={a.id === selectedId ? 'primary' : 'secondary'} onClick={() => setSelectedId(a.id)}>
            {a.name} ({formatPKR(a.balance_paisa)})
          </Button>
        ))}
      </div>

      <div className="bg-white mx-6 mt-4 mb-6 rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
        <Table headers={headers}>
          {ledger.map((l) => (
            <Tr key={l.id}>
              <Td>{l.tx_date}</Td>
              <Td className="font-mono text-xs">{l.reference_no || l.tx_no}</Td>
              <Td><Badge label={l.tx_type.toUpperCase()} color={l.direction === 'in' ? 'green' : 'red'} /></Td>
              <Td>{l.party_name || '—'}</Td>
              <Td className="text-xs">{l.description}</Td>
              <Td align="right" className="font-mono text-emerald-700">{l.direction === 'in' ? formatPKR(l.amount_paisa) : '—'}</Td>
              <Td align="right" className="font-mono text-red-600">{l.direction === 'out' ? formatPKR(l.amount_paisa) : '—'}</Td>
              <Td align="right" className="font-mono font-bold">{formatPKR(l.running_balance_paisa)}</Td>
            </Tr>
          ))}
        </Table>
      </div>
    </div>
  );
}
