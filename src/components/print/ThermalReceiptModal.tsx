'use client';
import { useState } from 'react';
import { Printer } from 'lucide-react';
import { Button, Modal } from '@/components/ui';
import { formatPKR, formatQty } from '@/lib/utils/money';

export interface PrintableSale {
  id: number;
  invoice_no: string;
  sale_date: string;
  customer_name: string;
  customer_phone?: string;
  subtotal_paisa: number;
  discount_paisa: number;
  freight_paisa: number;
  rent_paisa: number;
  diesel_paisa: number;
  other_charges_paisa: number;
  grand_total_paisa: number;
  paid_paisa: number;
  due_paisa: number;
  payment_status: string;
  delivery_status: string;
  vehicle_no?: string;
  vehicle_type?: string;
  driver_name?: string;
  items: Array<{
    item_name: string;
    unit_name: string;
    quantity_milli: number;
    rate_paisa: number;
    line_total_paisa: number;
  }>;
  payments?: Array<{ method: string; amount_paisa: number }>;
}

export interface PrintCompany {
  company_name: string;
  address?: string;
  phone?: string;
  receipt_footer?: string;
  paper_size?: '58mm' | '80mm' | 'A4';
}

export function openThermalPrintWindow(
  sale: PrintableSale,
  company: PrintCompany,
  paperWidth: '58mm' | '80mm',
  customerBalancePaisa = 0
) {
  const prevBalance = customerBalancePaisa - sale.due_paisa;
  const win = window.open('', '_blank', 'width=420,height=720');
  if (!win) return;

  const widthCss = paperWidth === '58mm' ? '54mm' : '76mm';
  const fontSize = paperWidth === '58mm' ? '11px' : '12px';

  const itemsHtml = sale.items
    .map(
      (it) => `
      <tr>
        <td style="padding:3px 0;">
          <div style="font-weight:600;">${it.item_name}</div>
          <div style="font-size:10px;color:#444;">${formatQty(it.quantity_milli)} ${it.unit_name} x ${formatPKR(it.rate_paisa)}</div>
        </td>
        <td style="text-align:right;vertical-align:top;padding:3px 0;font-weight:600;">${formatPKR(it.line_total_paisa)}</td>
      </tr>`
    )
    .join('');

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${sale.invoice_no}</title>
  <style>
    @page { margin: 2mm; size: ${paperWidth} auto; }
    body {
      font-family: 'Courier New', monospace;
      width: ${widthCss};
      margin: 0 auto;
      font-size: ${fontSize};
      color: #000;
      line-height: 1.35;
    }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .hr { border-top: 1px dashed #000; margin: 6px 0; }
    table { width: 100%; border-collapse: collapse; }
    .row { display: flex; justify-content: space-between; margin: 2px 0; }
  </style>
</head>
<body>
  <div class="center">
    <div class="bold" style="font-size:15px;">${company.company_name || 'Business ERP'}</div>
    ${company.address ? `<div style="font-size:10px;">${company.address}</div>` : ''}
    ${company.phone ? `<div style="font-size:10px;">Tel: ${company.phone}</div>` : ''}
  </div>
  <div class="hr"></div>
  <div class="row"><span>Invoice:</span><span class="bold">${sale.invoice_no}</span></div>
  <div class="row"><span>Date:</span><span>${sale.sale_date}</span></div>
  <div class="row"><span>Customer:</span><span class="bold">${sale.customer_name}</span></div>
  ${sale.customer_phone ? `<div class="row"><span>Phone:</span><span>${sale.customer_phone}</span></div>` : ''}
  ${sale.vehicle_no ? `<div class="row"><span>Vehicle:</span><span>${sale.vehicle_no} ${sale.vehicle_type || ''}</span></div>` : ''}
  ${sale.driver_name ? `<div class="row"><span>Driver:</span><span>${sale.driver_name}</span></div>` : ''}
  <div class="hr"></div>
  <table>
    <thead>
      <tr style="border-bottom:1px solid #000;">
        <th style="text-align:left;padding-bottom:3px;">Item</th>
        <th style="text-align:right;padding-bottom:3px;">Amount</th>
      </tr>
    </thead>
    <tbody>${itemsHtml}</tbody>
  </table>
  <div class="hr"></div>
  <div class="row"><span>Subtotal:</span><span>${formatPKR(sale.subtotal_paisa)}</span></div>
  ${sale.discount_paisa > 0 ? `<div class="row"><span>Discount:</span><span>-${formatPKR(sale.discount_paisa)}</span></div>` : ''}
  ${sale.freight_paisa > 0 ? `<div class="row"><span>Freight:</span><span>${formatPKR(sale.freight_paisa)}</span></div>` : ''}
  ${sale.rent_paisa > 0 ? `<div class="row"><span>Rent:</span><span>${formatPKR(sale.rent_paisa)}</span></div>` : ''}
  ${sale.diesel_paisa > 0 ? `<div class="row"><span>Diesel:</span><span>${formatPKR(sale.diesel_paisa)}</span></div>` : ''}
  ${sale.other_charges_paisa > 0 ? `<div class="row"><span>Other:</span><span>${formatPKR(sale.other_charges_paisa)}</span></div>` : ''}
  <div class="hr"></div>
  <div class="row bold" style="font-size:14px;"><span>GRAND TOTAL:</span><span>${formatPKR(sale.grand_total_paisa)}</span></div>
  <div class="row"><span>Paid:</span><span>${formatPKR(sale.paid_paisa)}</span></div>
  <div class="row bold"><span>Invoice Due:</span><span>${formatPKR(sale.due_paisa)}</span></div>
  <div class="hr"></div>
  <div class="row"><span>Prev Balance:</span><span>${formatPKR(prevBalance)}</span></div>
  <div class="row bold"><span>Current Balance:</span><span>${formatPKR(Math.abs(customerBalancePaisa))} ${customerBalancePaisa > 0 ? 'DUE' : customerBalancePaisa < 0 ? 'ADV' : 'SETTLED'}</span></div>
  <div class="hr"></div>
  <div style="margin-top:16px;">Received By: ____________________</div>
  <div class="center" style="margin-top:10px;font-size:10px;">${company.receipt_footer || 'Thank you for your business!'}</div>
  <script>
    window.onload = function() { window.print(); };
  </script>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
}

export function ThermalPromptModal({
  open,
  sale,
  company,
  customerBalancePaisa = 0,
  onClose,
}: {
  open: boolean;
  sale: PrintableSale | null;
  company: PrintCompany;
  customerBalancePaisa?: number;
  onClose: () => void;
}) {
  const [paper, setPaper] = useState<'58mm' | '80mm'>(
    company.paper_size === '58mm' ? '58mm' : '80mm'
  );

  if (!sale) return null;

  return (
    <Modal open={open} onClose={onClose} title="Sale Saved Successfully" size="sm">
      <div className="space-y-4">
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-900">
          Invoice <strong>{sale.invoice_no}</strong> saved ({formatPKR(sale.grand_total_paisa)}).
        </div>
        <p className="text-sm font-medium" style={{ color: 'var(--navy)' }}>
          Do you want to print the thermal receipt?
        </p>
        <div className="flex items-center gap-2">
          <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Paper Width:</label>
          <select
            value={paper}
            onChange={(e) => setPaper(e.target.value as '58mm' | '80mm')}
            className="px-2.5 py-1.5 rounded-lg border text-xs bg-white"
            style={{ borderColor: 'var(--border)' }}
          >
            <option value="80mm">80mm Thermal</option>
            <option value="58mm">58mm Thermal</option>
          </select>
        </div>
        <div className="flex gap-3 pt-2">
          <Button
            className="flex-1"
            icon={<Printer size={15} />}
            onClick={() => {
              openThermalPrintWindow(sale, company, paper, customerBalancePaisa);
              onClose();
            }}
          >
            YES — Print Thermal
          </Button>
          <Button variant="secondary" className="flex-1" onClick={onClose}>
            NO — Continue
          </Button>
        </div>
      </div>
    </Modal>
  );
}
