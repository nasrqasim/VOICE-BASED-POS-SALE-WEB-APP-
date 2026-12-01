'use client';
import { useEffect, useState, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Ban, Printer } from 'lucide-react';
import { PageHeader, Button, paymentStatusBadge, Modal, Input, Toast } from '@/components/ui';
import { openA4TablePrintWindow } from '@/components/print/A4PrintUtils';
import { formatPKR, formatQty } from '@/lib/utils/money';

interface PurchaseDetail {
  id: number; purchase_no: string; purchase_date: string; vendor_name: string; vendor_phone?: string;
  vendor_invoice_no?: string; subtotal_paisa: number; discount_paisa: number; freight_paisa: number;
  other_charges_paisa: number; grand_total_paisa: number; paid_paisa: number; due_paisa: number;
  payment_status: string; is_cancelled: number; cancel_reason?: string;
  items: Array<{ item_name: string; unit_name: string; quantity_milli: number; rate_paisa: number; line_total_paisa: number }>;
}

export default function PurchaseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [pur, setPur] = useState<PurchaseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    fetch(`/api/purchases/${id}`)
      .then((r) => r.json())
      .then((d) => setPur(d.purchase))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => { load(); }, [load]);

  async function handleCancel() {
    try {
      const res = await fetch(`/api/purchases/${id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Failed');
      setToast({ msg: 'Purchase cancelled & reversed', type: 'success' });
      setCancelOpen(false);
      load();
    } catch (err: unknown) {
      setToast({ msg: (err as Error).message, type: 'error' });
    }
  }

  if (loading) return <div className="p-8 text-center text-sm">Loading…</div>;
  if (!pur) return <div className="p-8 text-center text-sm text-red-600">Purchase not found.</div>;

  return (
    <div>
      <PageHeader
        title={`Purchase ${pur.purchase_no}`}
        subtitle={`${pur.purchase_date} • ${pur.vendor_name}`}
        actions={
          <>
            <Button variant="secondary" size="sm" icon={<ArrowLeft size={14} />} onClick={() => router.push('/purchases')}>Back</Button>
            <Button
              variant="secondary" size="sm" icon={<Printer size={14} />}
              onClick={() => openA4TablePrintWindow({
                companyName: 'Business ERP', title: `Purchase ${pur.purchase_no}`,
                subtitle: `Vendor: ${pur.vendor_name} | Date: ${pur.purchase_date}`,
                headers: ['Item', 'Qty', 'Unit', 'Rate', 'Total'],
                rows: pur.items.map((it) => [it.item_name, formatQty(it.quantity_milli), it.unit_name, formatPKR(it.rate_paisa), formatPKR(it.line_total_paisa)]),
                summaryLines: [
                  { label: 'Grand Total', value: formatPKR(pur.grand_total_paisa) },
                  { label: 'Paid', value: formatPKR(pur.paid_paisa) },
                  { label: 'Due', value: formatPKR(pur.due_paisa) },
                ],
              })}
            >
              A4 Print
            </Button>
            {!pur.is_cancelled && (
              <Button variant="danger" size="sm" icon={<Ban size={14} />} onClick={() => setCancelOpen(true)}>Cancel</Button>
            )}
          </>
        }
      />
      <div className="p-6 max-w-4xl mx-auto">
        <div className="bg-white rounded-xl border p-6 space-y-4" style={{ borderColor: 'var(--border)' }}>
          <div className="flex justify-between">
            <div>
              <div className="text-xs text-gray-500">Vendor</div>
              <div className="font-bold text-lg">{pur.vendor_name}</div>
            </div>
            <div>{paymentStatusBadge(pur.payment_status)}</div>
          </div>
          <table className="w-full text-sm border-t" style={{ borderColor: 'var(--border)' }}>
            <thead>
              <tr className="bg-slate-50 border-b"><th className="py-2 px-3 text-left">Item</th><th className="py-2 px-3 text-right">Qty</th><th className="py-2 px-3 text-right">Rate</th><th className="py-2 px-3 text-right">Total</th></tr>
            </thead>
            <tbody>
              {pur.items.map((it, idx) => (
                <tr key={idx} className="border-b">
                  <td className="py-2 px-3">{it.item_name}</td>
                  <td className="py-2 px-3 text-right">{formatQty(it.quantity_milli)} {it.unit_name}</td>
                  <td className="py-2 px-3 text-right font-mono">{formatPKR(it.rate_paisa)}</td>
                  <td className="py-2 px-3 text-right font-mono font-semibold">{formatPKR(it.line_total_paisa)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex justify-end text-sm">
            <div className="w-64 space-y-1">
              <div className="flex justify-between font-bold"><span>Grand Total</span><span>{formatPKR(pur.grand_total_paisa)}</span></div>
              <div className="flex justify-between text-emerald-700"><span>Paid</span><span>{formatPKR(pur.paid_paisa)}</span></div>
              <div className="flex justify-between text-red-600 font-bold"><span>Due</span><span>{formatPKR(pur.due_paisa)}</span></div>
            </div>
          </div>
        </div>
      </div>

      <Modal open={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancel Purchase" size="sm"
        actions={<><Button variant="secondary" onClick={() => setCancelOpen(false)}>Close</Button><Button variant="danger" onClick={handleCancel} disabled={!reason.trim()}>Confirm Cancel</Button></>}>
        <Input label="Reason *" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Modal>
      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
