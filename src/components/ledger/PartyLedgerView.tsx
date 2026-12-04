'use client';
import { useEffect, useState, useCallback } from 'react';
import { Printer, FileDown, FileSpreadsheet, Image as ImageIcon, MessageCircle, Search, ArrowLeft } from 'lucide-react';
import { PageHeader, Button, Table, Tr, Td, DateFilter, Badge, Toast } from '@/components/ui';
import { formatPKR, normalizePKPhone } from '@/lib/utils/money';
import { exportTableToPDF, exportTableToExcel, generateDocumentPNG } from '@/lib/export/exports';
import { openA4TablePrintWindow } from '@/components/print/A4PrintUtils';
import { subscribeVoiceUIActions } from '@/lib/voice/ui-bridge';

interface LedgerTx {
  id: number; tx_no: string; tx_date: string; tx_type: string;
  debit_paisa: number; credit_paisa: number; running_balance_paisa: number;
  reference_type: string; reference_id: number | null; reference_no: string | null;
  description: string;
}

export function PartyLedgerView({ partyType, partyId }: { partyType: 'customer' | 'vendor'; partyId: string }) {
  const [party, setParty] = useState<{ id: number; name: string; phone?: string; code: string; address?: string } | null>(null);
  const [txs, setTxs] = useState<LedgerTx[]>([]);
  const [summary, setSummary] = useState<Record<string, number>>({});
  const [priorBal, setPriorBal] = useState(0);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ msg: string; type: 'error' } | null>(null);

  const apiBase = partyType === 'customer' ? `/api/customers/${partyId}/ledger` : `/api/vendors/${partyId}/ledger`;
  const backHref = partyType === 'customer' ? '/customers' : '/vendors';

  const load = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams({ startDate, endDate, search });
    fetch(`${apiBase}?${params}`)
      .then((r) => r.json())
      .then((d) => {
        setParty(partyType === 'customer' ? d.customer : d.vendor);
        setTxs(d.transactions || []);
        setSummary(d.summary || {});
        setPriorBal(d.priorBalancePaisa || 0);
      })
      .catch(() => setToast({ msg: 'Failed to load ledger', type: 'error' }))
      .finally(() => setLoading(false));
  }, [apiBase, partyType, startDate, endDate, search]);

  useEffect(() => { load(); }, [load]);

  const currentBal = summary.current_balance_paisa ?? 0;
  const statusLabel =
    currentBal === 0
      ? 'SETTLED'
      : partyType === 'customer'
        ? currentBal > 0 ? 'IN DUE' : 'IN ADVANCE'
        : currentBal > 0 ? 'PAYABLE' : 'ADVANCE';

  const headers = ['Date', 'Ref #', 'Type', 'Description', 'Debit', 'Credit', 'Balance'];
  const exportRows = txs.map((t) => [
    t.tx_date,
    t.reference_no || t.tx_no,
    t.tx_type.toUpperCase(),
    t.description,
    t.debit_paisa > 0 ? formatPKR(t.debit_paisa) : '—',
    t.credit_paisa > 0 ? formatPKR(t.credit_paisa) : '—',
    formatPKR(t.running_balance_paisa),
  ]);

  const waPhone = normalizePKPhone(party?.phone);
  const waText = party
    ? `*${partyType === 'customer' ? 'Customer' : 'Vendor'} Ledger Summary*\nName: ${party.name}\nTotal Debit: ${formatPKR(summary.total_debit_paisa || 0)}\nTotal Credit: ${formatPKR(summary.total_credit_paisa || 0)}\nCurrent Balance: ${formatPKR(Math.abs(currentBal))} (${statusLabel})`
    : '';

  useEffect(() => {
    return subscribeVoiceUIActions((action) => {
      if (action.type === 'party_ledger:print') {
        openA4TablePrintWindow({
          companyName: 'Business ERP',
          title: `${partyType === 'customer' ? 'Customer' : 'Vendor'} Ledger: ${party?.name || ''}`,
          subtitle: startDate || endDate ? `${startDate || 'Start'} to ${endDate || 'Today'}` : 'Complete Statement',
          headers,
          rows: exportRows,
          summaryLines: [
            { label: 'Total Debit', value: formatPKR(summary.total_debit_paisa || 0) },
            { label: 'Total Credit', value: formatPKR(summary.total_credit_paisa || 0) },
            { label: `Current Balance (${statusLabel})`, value: formatPKR(Math.abs(currentBal)) },
          ],
        });
      }
    });
  }, [currentBal, endDate, exportRows, headers, party?.name, partyType, startDate, statusLabel, summary]);

  return (
    <div>
      <PageHeader
        title={`${party?.name || 'Party'} — Ledger`}
        subtitle={`${party?.code || ''} ${party?.phone ? `• ${party.phone}` : ''}`}
        actions={
          <>
            <a href={backHref}><Button variant="secondary" size="sm" icon={<ArrowLeft size={14} />}>Back</Button></a>
            <Button variant="secondary" size="sm" icon={<Printer size={14} />}
              onClick={() => openA4TablePrintWindow({
                companyName: 'Business ERP',
                title: `${partyType === 'customer' ? 'Customer' : 'Vendor'} Ledger: ${party?.name || ''}`,
                subtitle: startDate || endDate ? `${startDate || 'Start'} to ${endDate || 'Today'}` : 'Complete Statement',
                headers, rows: exportRows,
                summaryLines: [
                  { label: 'Total Debit', value: formatPKR(summary.total_debit_paisa || 0) },
                  { label: 'Total Credit', value: formatPKR(summary.total_credit_paisa || 0) },
                  { label: `Current Balance (${statusLabel})`, value: formatPKR(Math.abs(currentBal)) },
                ],
              })}
            >A4 Print</Button>
            <Button variant="secondary" size="sm" icon={<FileDown size={14} />}
              onClick={() => exportTableToPDF({
                title: `Ledger: ${party?.name || ''}`,
                subtitle: `Current Balance: ${formatPKR(Math.abs(currentBal))} (${statusLabel})`,
                headers, rows: exportRows, fileName: `ledger-${party?.code || partyId}.pdf`,
              })}
            >PDF</Button>
            <Button variant="secondary" size="sm" icon={<FileSpreadsheet size={14} />}
              onClick={() => exportTableToExcel({
                title: `Ledger: ${party?.name || ''}`,
                headers, rows: exportRows, fileName: `ledger-${party?.code || partyId}.xlsx`,
              })}
            >Excel</Button>
            <Button variant="secondary" size="sm" icon={<ImageIcon size={14} />}
              onClick={() => generateDocumentPNG({
                companyName: 'Business ERP',
                title: `${partyType === 'customer' ? 'Customer' : 'Vendor'} Ledger Statement`,
                lines: [
                  { label: 'Party Name', value: party?.name || '', bold: true },
                  { label: 'Total Debit', value: formatPKR(summary.total_debit_paisa || 0) },
                  { label: 'Total Credit', value: formatPKR(summary.total_credit_paisa || 0) },
                  { label: `Current Balance (${statusLabel})`, value: formatPKR(Math.abs(currentBal)), bold: true },
                ],
                fileName: `ledger-${party?.code || partyId}.png`,
              })}
            >PNG</Button>
            {waPhone && (
              <a href={`https://wa.me/${waPhone}?text=${encodeURIComponent(waText)}`} target="_blank" rel="noopener noreferrer">
                <Button size="sm" icon={<MessageCircle size={14} />} style={{ background: '#059669' }}>WhatsApp</Button>
              </a>
            )}
          </>
        }
      />

      {/* Summary Cards */}
      <div className="px-6 pt-4 grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border p-4" style={{ borderColor: 'var(--border)' }}>
          <div className="text-xs text-gray-500">Opening Balance</div>
          <div className="text-lg font-bold mt-1">{formatPKR(summary.opening_paisa || 0)}</div>
        </div>
        <div className="bg-white rounded-xl border p-4" style={{ borderColor: 'var(--border)' }}>
          <div className="text-xs text-gray-500">Total Debit</div>
          <div className="text-lg font-bold mt-1">{formatPKR(summary.total_debit_paisa || 0)}</div>
        </div>
        <div className="bg-white rounded-xl border p-4" style={{ borderColor: 'var(--border)' }}>
          <div className="text-xs text-gray-500">Total Credit</div>
          <div className="text-lg font-bold mt-1">{formatPKR(summary.total_credit_paisa || 0)}</div>
        </div>
        <div className="bg-white rounded-xl border p-4" style={{ borderColor: currentBal > 0 ? 'var(--danger)' : 'var(--emerald)' }}>
          <div className="text-xs text-gray-500 flex items-center justify-between">
            <span>Current Balance</span>
            <Badge label={statusLabel} color={currentBal === 0 ? 'gray' : currentBal > 0 ? 'red' : 'green'} />
          </div>
          <div className="text-lg font-bold mt-1" style={{ color: currentBal > 0 ? 'var(--danger)' : 'var(--emerald)' }}>
            {formatPKR(Math.abs(currentBal))}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="px-6 py-4 flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-48 max-w-xs">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text" placeholder="Search reference or description…"
            value={search} onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 rounded-lg border text-sm bg-white" style={{ borderColor: 'var(--border)' }}
          />
        </div>
        <DateFilter startDate={startDate} endDate={endDate} onStartChange={setStartDate} onEndChange={setEndDate} />
      </div>

      {/* Ledger Table */}
      <div className="bg-white mx-6 mb-6 rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
        <Table headers={headers} loading={loading} emptyMessage="No ledger transactions found.">
          {startDate && (
            <Tr>
              <Td>{startDate}</Td>
              <Td>—</Td>
              <Td>PRIOR</Td>
              <Td className="italic text-gray-500">Brought Forward Balance</Td>
              <Td align="right">—</Td>
              <Td align="right">—</Td>
              <Td align="right" className="font-mono font-semibold">{formatPKR(priorBal)}</Td>
            </Tr>
          )}
          {txs.map((t) => (
            <Tr key={t.id}>
              <Td>{t.tx_date}</Td>
              <Td>
                {t.reference_type === 'sale' && t.reference_id ? (
                  <a href={`/sales/${t.reference_id}`} className="font-mono text-indigo-600 hover:underline">{t.reference_no}</a>
                ) : t.reference_type === 'purchase' && t.reference_id ? (
                  <a href={`/purchases/${t.reference_id}`} className="font-mono text-indigo-600 hover:underline">{t.reference_no}</a>
                ) : (
                  <span className="font-mono text-xs">{t.reference_no || t.tx_no}</span>
                )}
              </Td>
              <Td><Badge label={t.tx_type.toUpperCase()} color="gray" /></Td>
              <Td>{t.description}</Td>
              <Td align="right" className="font-mono">{t.debit_paisa > 0 ? formatPKR(t.debit_paisa) : '—'}</Td>
              <Td align="right" className="font-mono text-emerald-700">{t.credit_paisa > 0 ? formatPKR(t.credit_paisa) : '—'}</Td>
              <Td align="right" className="font-mono font-semibold">{formatPKR(t.running_balance_paisa)}</Td>
            </Tr>
          ))}
        </Table>
      </div>

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
