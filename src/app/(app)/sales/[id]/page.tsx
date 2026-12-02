'use client';
import { useEffect, useState, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Printer, FileDown, MessageCircle, Image as ImageIcon, Ban, ArrowLeft } from 'lucide-react';
import { PageHeader, Button, Badge, paymentStatusBadge, ConfirmDialog, Toast, Modal, Input } from '@/components/ui';
import { openThermalPrintWindow, type PrintableSale, type PrintCompany } from '@/components/print/ThermalReceiptModal';
import { openA4TablePrintWindow } from '@/components/print/A4PrintUtils';
import { exportTableToPDF, generateDocumentPNG } from '@/lib/export/exports';
import { formatPKR, formatQty, normalizePKPhone } from '@/lib/utils/money';

export default function SaleDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [sale, setSale] = useState<PrintableSale & { vehicle_no?: string; driver_name?: string; notes?: string; is_cancelled?: number; cancel_reason?: string } | null>(null);
  const [company, setCompany] = useState<PrintCompany>({ company_name: 'Business ERP' });
  const [custBal, setCustBal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    fetch(`/api/sales/${id}`)
      .then((r) => r.json())
      .then((d) => {
        setSale(d.sale);
        setCustBal(d.customerBalancePaisa ?? 0);
        if (d.company) setCompany(d.company);
      })
      .catch(() => setToast({ msg: 'Failed to load invoice', type: 'error' }))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const onVoiceAction = (ev: Event) => {
      const detail = (ev as CustomEvent<{ type?: string }>).detail;
      if (detail?.type === 'print_invoice' && sale && !sale.is_cancelled) {
        openThermalPrintWindow(sale, company, company.paper_size === '58mm' ? '58mm' : '80mm', custBal);
      }
    };
    window.addEventListener('erp-voice-action', onVoiceAction);
    return () => window.removeEventListener('erp-voice-action', onVoiceAction);
  }, [sale, company, custBal]);

  async function handleCancel() {
    if (!cancelReason.trim()) return;
    setCancelling(true);
    try {
      const res = await fetch(`/api/sales/${id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: cancelReason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to cancel');
      setToast({ msg: 'Invoice cancelled & reversed cleanly', type: 'success' });
      setCancelOpen(false);
      load();
    } catch (err: unknown) {
      setToast({ msg: (err as Error).message, type: 'error' });
    } finally {
      setCancelling(false);
    }
  }

  if (loading) return <div className="p-8 text-center text-sm">Loading invoice…</div>;
  if (!sale) return <div className="p-8 text-center text-sm text-red-600">Invoice not found.</div>;

  const waPhone = normalizePKPhone(sale.customer_phone);
  const waText = [
    `*${company.company_name}*`,
    `Invoice: ${sale.invoice_no}`,
    `Date: ${sale.sale_date}`,
    `Customer: ${sale.customer_name}`,
    `Total: ${formatPKR(sale.grand_total_paisa)}`,
    `Paid: ${formatPKR(sale.paid_paisa)}`,
    `Invoice Due: ${formatPKR(sale.due_paisa)}`,
    `Current Balance: ${formatPKR(Math.abs(custBal))} ${custBal > 0 ? 'DUE' : custBal < 0 ? 'ADVANCE' : 'SETTLED'}`,
    company.phone ? `Contact: ${company.phone}` : '',
  ].filter(Boolean).join('\n');

  const itemHeaders = ['Item', 'Qty', 'Unit', 'Rate', 'Total'];
  const itemRows = sale.items.map((it) => [
    it.item_name, formatQty(it.quantity_milli), it.unit_name, formatPKR(it.rate_paisa), formatPKR(it.line_total_paisa),
  ]);

  return (
    <div>
      <PageHeader
        title={`Invoice ${sale.invoice_no}`}
        subtitle={`${sale.sale_date} • ${sale.customer_name}`}
        actions={
          <>
            <Button variant="secondary" size="sm" icon={<ArrowLeft size={14} />} onClick={() => router.push('/sales')}>Back</Button>
            <Button variant="secondary" size="sm" icon={<Printer size={14} />} onClick={() => openThermalPrintWindow(sale, company, '80mm', custBal)}>80mm Thermal</Button>
            <Button variant="secondary" size="sm" icon={<Printer size={14} />} onClick={() => openThermalPrintWindow(sale, company, '58mm', custBal)}>58mm Thermal</Button>
            <Button
              variant="secondary" size="sm" icon={<Printer size={14} />}
              onClick={() => openA4TablePrintWindow({
                companyName: company.company_name, address: company.address, phone: company.phone,
                title: `Sales Invoice: ${sale.invoice_no}`, subtitle: `Customer: ${sale.customer_name} | Date: ${sale.sale_date}`,
                headers: itemHeaders, rows: itemRows,
                summaryLines: [
                  { label: 'Subtotal', value: formatPKR(sale.subtotal_paisa) },
                  { label: 'Discount', value: formatPKR(sale.discount_paisa) },
                  { label: 'Freight & Charges', value: formatPKR(sale.freight_paisa + sale.rent_paisa + sale.diesel_paisa + sale.other_charges_paisa) },
                  { label: 'Grand Total', value: formatPKR(sale.grand_total_paisa) },
                  { label: 'Paid', value: formatPKR(sale.paid_paisa) },
                  { label: 'Balance Due', value: formatPKR(sale.due_paisa) },
                ],
              })}
            >
              A4 Print
            </Button>
            <Button
              variant="secondary" size="sm" icon={<FileDown size={14} />}
              onClick={() => exportTableToPDF({
                companyName: company.company_name, title: `Invoice ${sale.invoice_no}`,
                subtitle: `Customer: ${sale.customer_name} | Date: ${sale.sale_date} | Total: ${formatPKR(sale.grand_total_paisa)}`,
                headers: itemHeaders, rows: itemRows, fileName: `${sale.invoice_no}.pdf`,
              })}
            >
              PDF
            </Button>
            <Button
              variant="secondary" size="sm" icon={<ImageIcon size={14} />}
              onClick={() => generateDocumentPNG({
                companyName: company.company_name, companyPhone: company.phone,
                title: `Sales Invoice ${sale.invoice_no}`,
                lines: [
                  { label: 'Date', value: sale.sale_date },
                  { label: 'Customer', value: sale.customer_name, bold: true },
                  { label: 'Grand Total', value: formatPKR(sale.grand_total_paisa), bold: true },
                  { label: 'Paid', value: formatPKR(sale.paid_paisa) },
                  { label: 'Due', value: formatPKR(sale.due_paisa), bold: true },
                ],
                items: sale.items.map((it) => ({
                  name: it.item_name, qty: `${formatQty(it.quantity_milli)} ${it.unit_name}`,
                  rate: formatPKR(it.rate_paisa), total: formatPKR(it.line_total_paisa),
                })),
                footer: company.receipt_footer, fileName: `${sale.invoice_no}.png`,
              })}
            >
              PNG
            </Button>
            {waPhone && (
              <a
                href={`https://wa.me/${waPhone}?text=${encodeURIComponent(waText)}`}
                target="_blank" rel="noopener noreferrer"
              >
                <Button size="sm" icon={<MessageCircle size={14} />} style={{ background: '#059669' }}>WhatsApp</Button>
              </a>
            )}
            {!sale.is_cancelled && (
              <Button variant="danger" size="sm" icon={<Ban size={14} />} onClick={() => setCancelOpen(true)}>Cancel</Button>
            )}
          </>
        }
      />

      <div className="p-6 max-w-4xl mx-auto space-y-6">
        {sale.is_cancelled ? (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
            <strong>CANCELLED:</strong> {sale.cancel_reason}
          </div>
        ) : null}

        <div className="bg-white rounded-xl border p-6 space-y-4" style={{ borderColor: 'var(--border)' }}>
          <div className="flex justify-between items-start">
            <div>
              <div className="text-xs text-gray-500">Customer</div>
              <div className="text-lg font-bold" style={{ color: 'var(--navy)' }}>{sale.customer_name}</div>
              {sale.customer_phone && <div className="text-sm text-gray-600">{sale.customer_phone}</div>}
            </div>
            <div className="text-right space-y-1">
              {paymentStatusBadge(sale.payment_status)}
              {sale.vehicle_no && <div className="text-xs text-gray-500">Vehicle: {sale.vehicle_no}</div>}
              {sale.driver_name && <div className="text-xs text-gray-500">Driver: {sale.driver_name}</div>}
            </div>
          </div>

          <table className="w-full text-sm border-t" style={{ borderColor: 'var(--border)' }}>
            <thead>
              <tr className="bg-slate-50 border-b" style={{ borderColor: 'var(--border)' }}>
                <th className="py-2.5 px-3 text-left">Item</th>
                <th className="py-2.5 px-3 text-right">Qty</th>
                <th className="py-2.5 px-3 text-right">Rate</th>
                <th className="py-2.5 px-3 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {sale.items.map((it, idx) => (
                <tr key={idx} className="border-b" style={{ borderColor: 'var(--border)' }}>
                  <td className="py-2.5 px-3 font-medium">{it.item_name}</td>
                  <td className="py-2.5 px-3 text-right">{formatQty(it.quantity_milli)} {it.unit_name}</td>
                  <td className="py-2.5 px-3 text-right font-mono">{formatPKR(it.rate_paisa)}</td>
                  <td className="py-2.5 px-3 text-right font-mono font-semibold">{formatPKR(it.line_total_paisa)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="flex justify-end">
            <div className="w-72 space-y-1.5 text-sm">
              <div className="flex justify-between"><span>Subtotal</span><span className="font-mono">{formatPKR(sale.subtotal_paisa)}</span></div>
              {sale.discount_paisa > 0 && <div className="flex justify-between text-red-600"><span>Discount</span><span>-{formatPKR(sale.discount_paisa)}</span></div>}
              {sale.freight_paisa > 0 && <div className="flex justify-between"><span>Freight</span><span>{formatPKR(sale.freight_paisa)}</span></div>}
              {sale.rent_paisa > 0 && <div className="flex justify-between"><span>Rent</span><span>{formatPKR(sale.rent_paisa)}</span></div>}
              {sale.diesel_paisa > 0 && <div className="flex justify-between"><span>Diesel</span><span>{formatPKR(sale.diesel_paisa)}</span></div>}
              {sale.other_charges_paisa > 0 && <div className="flex justify-between"><span>Other</span><span>{formatPKR(sale.other_charges_paisa)}</span></div>}
              <div className="flex justify-between font-bold text-base pt-2 border-t" style={{ borderColor: 'var(--border)' }}>
                <span>Grand Total</span><span>{formatPKR(sale.grand_total_paisa)}</span>
              </div>
              <div className="flex justify-between text-emerald-700"><span>Paid</span><span>{formatPKR(sale.paid_paisa)}</span></div>
              <div className="flex justify-between font-bold text-red-600"><span>Due</span><span>{formatPKR(sale.due_paisa)}</span></div>
            </div>
          </div>
        </div>
      </div>

      <Modal
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancel & Reverse Invoice"
        size="sm"
        actions={
          <>
            <Button variant="secondary" onClick={() => setCancelOpen(false)}>Close</Button>
            <Button variant="danger" loading={cancelling} disabled={!cancelReason.trim()} onClick={handleCancel}>Confirm Cancel</Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-gray-600">
            Cancelling will create reversing journal entries, restore inventory stock, and reverse customer/cash/bank ledger entries.
          </p>
          <Input label="Cancellation Reason *" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="e.g. Wrong entry" />
        </div>
      </Modal>

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
