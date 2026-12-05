'use client';
import { useEffect, useState, useCallback } from 'react';
import {
  Search, Plus, Minus, Trash2, ShoppingCart, UserPlus,
  Printer, MessageCircle, CheckCircle2, Truck
} from 'lucide-react';
import { Button, Input, Modal, Toast, Badge } from '@/components/ui';
import { ThermalPromptModal, type PrintableSale, type PrintCompany } from '@/components/print/ThermalReceiptModal';
import { formatPKR, formatQty, toPaisa, fromPaisa, toMilliQty, fromMilliQty, calcLineTotalPaisa, todayISO, normalizePKPhone } from '@/lib/utils/money';
import { subscribeVoiceUIActions } from '@/lib/voice/ui-bridge';

interface ItemRow {
  id: number; sku: string; name: string; category_id: number | null; category_name: string | null;
  unit_name: string; sale_price_paisa: number; current_stock_milli: number;
}
interface CustomerRow {
  id: number; code: string; name: string; phone: string; balance_paisa: number;
}
interface CartLine {
  itemId: number; name: string; unitName: string;
  qty: number; ratePkr: number; discountPkr: number; maxStock: number;
}
interface AccountRow { id: number; name?: string; bank_name?: string; account_title?: string; }

export default function ManualPOSPage() {
  const [items, setItems] = useState<ItemRow[]>([]);
  const [categories, setCategories] = useState<Array<{ id: number; name: string }>>([]);
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [cashAccounts, setCashAccounts] = useState<AccountRow[]>([]);
  const [bankAccounts, setBankAccounts] = useState<AccountRow[]>([]);
  const [company, setCompany] = useState<PrintCompany>({ company_name: 'Business ERP' });

  const [itemSearch, setItemSearch] = useState('');
  const [selectedCat, setSelectedCat] = useState<string>('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | ''>('');
  const [saleDate, setSaleDate] = useState(todayISO());
  const [cart, setCart] = useState<CartLine[]>([]);

  // Charges & Discount
  const [discountPkr, setDiscountPkr] = useState(0);
  const [freightPkr, setFreightPkr] = useState(0);
  const [rentPkr, setRentPkr] = useState(0);
  const [dieselPkr, setDieselPkr] = useState(0);
  const [otherPkr, setOtherPkr] = useState(0);

  // Delivery
  const [vehicleNo, setVehicleNo] = useState('');
  const [vehicleType, setVehicleType] = useState('');
  const [driverName, setDriverName] = useState('');
  const [notes, setNotes] = useState('');

  // Split Payments
  const [cashPaidPkr, setCashPaidPkr] = useState(0);
  const [cashAccId, setCashAccId] = useState<number>(1);
  const [bankPaidPkr, setBankPaidPkr] = useState(0);
  const [bankAccId, setBankAccId] = useState<number | ''>('');
  const [bankRef, setBankRef] = useState('');
  const [advanceAppliedPkr, setAdvanceAppliedPkr] = useState(0);

  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const [savedSale, setSavedSale] = useState<PrintableSale | null>(null);
  const [savedCustBal, setSavedCustBal] = useState(0);
  const [thermalOpen, setThermalOpen] = useState(false);

  // Quick Add Customer Modal
  const [quickCustOpen, setQuickCustOpen] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');

  const loadData = useCallback(async () => {
    try {
      const [itRes, cuRes, accRes, setRes] = await Promise.all([
        fetch('/api/items').then((r) => r.json()),
        fetch('/api/customers?pageSize=200').then((r) => r.json()),
        fetch('/api/finance/accounts').then((r) => r.json()),
        fetch('/api/settings').then((r) => r.json()),
      ]);
      setItems(itRes.rows || []);
      setCategories(itRes.categories || []);
      setCustomers(cuRes.rows || []);
      setCashAccounts(accRes.cashAccounts || []);
      setBankAccounts(accRes.bankAccounts || []);
      if (accRes.cashAccounts?.[0]) setCashAccId(accRes.cashAccounts[0].id);
      if (accRes.bankAccounts?.[0]) setBankAccId(accRes.bankAccounts[0].id);
      if (setRes.settings) setCompany(setRes.settings);
    } catch {
      setToast({ msg: 'Failed to load POS data', type: 'error' });
    }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  useEffect(() => {
    return subscribeVoiceUIActions((action) => {
      if (action.type === 'pos:set_customer') {
        setSelectedCustomerId(action.customerId);
      } else if (action.type === 'pos:add_item') {
        const it = items.find((i) => i.id === action.itemId);
        if (!it) return;
        setCart((prev) => {
          const idx = prev.findIndex((c) => c.itemId === it.id);
          if (idx >= 0) {
            const next = [...prev];
            next[idx] = {
              ...next[idx],
              qty: action.qty,
              ratePkr: action.ratePkr ?? next[idx].ratePkr,
            };
            return next;
          }
          return [
            ...prev,
            {
              itemId: it.id,
              name: it.name,
              unitName: it.unit_name,
              qty: action.qty,
              ratePkr: action.ratePkr ?? fromPaisa(it.sale_price_paisa),
              discountPkr: 0,
              maxStock: fromMilliQty(it.current_stock_milli),
            },
          ];
        });
      } else if (action.type === 'pos:remove_item') {
        setCart((prev) => prev.filter((c) => c.itemId !== action.itemId));
      } else if (action.type === 'pos:set_charges') {
        if (action.discountPkr !== undefined) setDiscountPkr(action.discountPkr);
        if (action.freightPkr !== undefined) setFreightPkr(action.freightPkr);
        if (action.rentPkr !== undefined) setRentPkr(action.rentPkr);
        if (action.dieselPkr !== undefined) setDieselPkr(action.dieselPkr);
        if (action.otherPkr !== undefined) setOtherPkr(action.otherPkr);
        if (action.vehicleNo !== undefined) setVehicleNo(action.vehicleNo);
        if (action.driverName !== undefined) setDriverName(action.driverName);
        if (action.notes !== undefined) setNotes(action.notes);
      } else if (action.type === 'pos:set_payment') {
        if (action.credit) {
          setCashPaidPkr(0);
          setBankPaidPkr(0);
          setAdvanceAppliedPkr(0);
        } else {
          if (action.cashPaidPkr !== undefined) setCashPaidPkr(action.cashPaidPkr);
          if (action.bankPaidPkr !== undefined) setBankPaidPkr(action.bankPaidPkr);
          if (action.bankAccId !== undefined) setBankAccId(action.bankAccId);
        }
      } else if (action.type === 'pos:clear_cart') {
        setCart([]);
      }
    });
  }, [items]);

  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId);
  const customerAdvancePkr = selectedCustomer && selectedCustomer.balance_paisa < 0 ? fromPaisa(Math.abs(selectedCustomer.balance_paisa)) : 0;

  function addToCart(it: ItemRow) {
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.itemId === it.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
        return next;
      }
      return [
        ...prev,
        {
          itemId: it.id,
          name: it.name,
          unitName: it.unit_name,
          qty: 1,
          ratePkr: fromPaisa(it.sale_price_paisa),
          discountPkr: 0,
          maxStock: fromMilliQty(it.current_stock_milli),
        },
      ];
    });
  }

  const subtotalPaisa = cart.reduce(
    (sum, c) => sum + calcLineTotalPaisa(toMilliQty(c.qty), toPaisa(c.ratePkr), toPaisa(c.discountPkr)),
    0
  );
  const extraChargesPaisa = toPaisa(freightPkr) + toPaisa(rentPkr) + toPaisa(dieselPkr) + toPaisa(otherPkr);
  const grandTotalPaisa = Math.max(0, subtotalPaisa - toPaisa(discountPkr) + extraChargesPaisa);
  const totalPaidPaisa = toPaisa(cashPaidPkr) + toPaisa(bankPaidPkr) + toPaisa(advanceAppliedPkr);
  const duePaisa = grandTotalPaisa - totalPaidPaisa;

  function setFullCash() {
    setCashPaidPkr(fromPaisa(grandTotalPaisa));
    setBankPaidPkr(0);
    setAdvanceAppliedPkr(0);
  }
  function setFullCredit() {
    setCashPaidPkr(0);
    setBankPaidPkr(0);
    setAdvanceAppliedPkr(0);
  }

  async function handleQuickCustomer() {
    if (!newCustName.trim()) return;
    try {
      const res = await fetch('/api/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newCustName.trim(), phone: newCustPhone.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      setCustomers((prev) => [data.customer, ...prev]);
      setSelectedCustomerId(data.customer.id);
      setQuickCustOpen(false);
      setNewCustName('');
      setNewCustPhone('');
      setToast({ msg: 'Customer added & selected', type: 'success' });
    } catch (err: unknown) {
      setToast({ msg: (err as Error).message, type: 'error' });
    }
  }

  async function handleSaveSale() {
    if (!selectedCustomerId) {
      setToast({ msg: 'Please select a customer first', type: 'error' });
      return;
    }
    if (cart.length === 0) {
      setToast({ msg: 'Cart is empty', type: 'error' });
      return;
    }
    if (totalPaidPaisa > grandTotalPaisa) {
      setToast({ msg: 'Total payment cannot exceed Grand Total', type: 'error' });
      return;
    }

    const payments: Array<{ method: 'cash' | 'bank' | 'advance'; accountId?: number | null; amountPaisa: number; referenceNo?: string }> = [];
    if (cashPaidPkr > 0) payments.push({ method: 'cash', accountId: cashAccId, amountPaisa: toPaisa(cashPaidPkr) });
    if (bankPaidPkr > 0) payments.push({ method: 'bank', accountId: bankAccId || null, amountPaisa: toPaisa(bankPaidPkr), referenceNo: bankRef });
    if (advanceAppliedPkr > 0) payments.push({ method: 'advance', amountPaisa: toPaisa(advanceAppliedPkr) });

    setSaving(true);
    try {
      const res = await fetch('/api/sales', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          saleDate,
          customerId: Number(selectedCustomerId),
          items: cart.map((c) => ({
            itemId: c.itemId,
            quantityMilli: toMilliQty(c.qty),
            ratePaisa: toPaisa(c.ratePkr),
            discountPaisa: toPaisa(c.discountPkr),
          })),
          discountPaisa: toPaisa(discountPkr),
          freightPaisa: toPaisa(freightPkr),
          rentPaisa: toPaisa(rentPkr),
          dieselPaisa: toPaisa(dieselPkr),
          otherChargesPaisa: toPaisa(otherPkr),
          payments,
          vehicleNo,
          vehicleType,
          driverName,
          notes,
          source: 'manual_pos',
          idempotencyKey: `pos-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save sale');

      // Fetch updated customer balance
      const detailRes = await fetch(`/api/sales/${data.sale.id}`).then((r) => r.json());
      setSavedSale(data.sale);
      setSavedCustBal(detailRes.customerBalancePaisa ?? 0);
      setThermalOpen(true);

      // Reset cart & reload stock
      setCart([]);
      setDiscountPkr(0);
      setFreightPkr(0);
      setRentPkr(0);
      setDieselPkr(0);
      setOtherPkr(0);
      setCashPaidPkr(0);
      setBankPaidPkr(0);
      setAdvanceAppliedPkr(0);
      setVehicleNo('');
      setDriverName('');
      setNotes('');
      loadData();
    } catch (err: unknown) {
      setToast({ msg: (err as Error).message, type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  const filteredItems = items.filter((it) => {
    const matchSearch =
      !itemSearch ||
      it.name.toLowerCase().includes(itemSearch.toLowerCase()) ||
      it.sku.toLowerCase().includes(itemSearch.toLowerCase());
    const matchCat = !selectedCat || String(it.category_id) === selectedCat;
    return matchSearch && matchCat;
  });

  return (
    <div className="flex flex-col lg:flex-row h-[calc(100vh-57px)] overflow-hidden">
      {/* LEFT PANEL: Items Catalog */}
      <div className="flex-1 flex flex-col overflow-hidden border-r bg-white" style={{ borderColor: 'var(--border)' }}>
        <div className="p-4 border-b flex flex-wrap gap-3 items-center" style={{ borderColor: 'var(--border)' }}>
          <div className="relative flex-1 min-w-48">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-secondary)' }} />
            <input
              type="text"
              placeholder="Search items by name or SKU…"
              value={itemSearch}
              onChange={(e) => setItemSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2 rounded-lg border text-sm"
              style={{ borderColor: 'var(--border)', outline: 'none' }}
            />
          </div>
          <select
            value={selectedCat}
            onChange={(e) => setSelectedCat(e.target.value)}
            className="px-3 py-2 rounded-lg border text-sm bg-white"
            style={{ borderColor: 'var(--border)' }}
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>

        <div className="flex-1 overflow-y-auto p-4 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 content-start">
          {filteredItems.map((it) => {
            const outOfStock = it.current_stock_milli <= 0;
            return (
              <button
                key={it.id}
                onClick={() => addToCart(it)}
                className="text-left p-3 rounded-xl border hover:border-indigo-400 hover:shadow-sm transition-all flex flex-col justify-between bg-white"
                style={{ borderColor: 'var(--border)' }}
              >
                <div>
                  <div className="text-xs font-mono" style={{ color: 'var(--text-secondary)' }}>{it.sku}</div>
                  <div className="font-semibold text-sm mt-0.5 line-clamp-2" style={{ color: 'var(--navy)' }}>{it.name}</div>
                </div>
                <div className="mt-3 pt-2 border-t flex items-center justify-between" style={{ borderColor: 'var(--border)' }}>
                  <span className="font-bold text-sm" style={{ color: 'var(--indigo)' }}>
                    {formatPKR(it.sale_price_paisa)}
                  </span>
                  <Badge
                    label={`${formatQty(it.current_stock_milli)} ${it.unit_name}`}
                    color={outOfStock ? 'red' : 'green'}
                  />
                </div>
              </button>
            );
          })}
          {filteredItems.length === 0 && (
            <div className="col-span-full text-center py-12 text-sm" style={{ color: 'var(--text-secondary)' }}>
              No items match your search.
            </div>
          )}
        </div>
      </div>

      {/* RIGHT PANEL: Customer, Cart & Checkout */}
      <div className="w-full lg:w-[460px] xl:w-[500px] flex flex-col bg-gray-50 overflow-hidden">
        {/* Customer & Date */}
        <div className="p-4 bg-white border-b space-y-2.5" style={{ borderColor: 'var(--border)' }}>
          <div className="flex items-center gap-2">
            <select
              value={selectedCustomerId}
              onChange={(e) => setSelectedCustomerId(e.target.value ? Number(e.target.value) : '')}
              className="flex-1 px-3 py-2 rounded-lg border text-sm bg-white font-medium"
              style={{ borderColor: 'var(--border)' }}
            >
              <option value="">-- Select Customer --</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.name} ({c.phone || c.code})</option>
              ))}
            </select>
            <Button size="sm" variant="secondary" icon={<UserPlus size={14} />} onClick={() => setQuickCustOpen(true)}>
              New
            </Button>
            <input
              type="date"
              value={saleDate}
              onChange={(e) => setSaleDate(e.target.value)}
              className="px-2 py-2 rounded-lg border text-xs bg-white"
              style={{ borderColor: 'var(--border)' }}
            />
          </div>

          {selectedCustomer && (
            <div className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg bg-slate-50 border" style={{ borderColor: 'var(--border)' }}>
              <span>
                Balance:{' '}
                <strong style={{ color: selectedCustomer.balance_paisa > 0 ? 'var(--danger)' : 'var(--emerald)' }}>
                  {formatPKR(Math.abs(selectedCustomer.balance_paisa))}{' '}
                  {selectedCustomer.balance_paisa > 0 ? 'DUE' : selectedCustomer.balance_paisa < 0 ? 'ADVANCE' : 'SETTLED'}
                </strong>
              </span>
              {customerAdvancePkr > 0 && (
                <button
                  type="button"
                  onClick={() => setAdvanceAppliedPkr(Math.min(customerAdvancePkr, fromPaisa(grandTotalPaisa)))}
                  className="text-indigo-600 font-semibold hover:underline"
                >
                  Apply Advance
                </button>
              )}
            </div>
          )}
        </div>

        {/* Cart Items */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {cart.length === 0 ? (
            <div className="text-center py-10 text-sm" style={{ color: 'var(--text-secondary)' }}>
              <ShoppingCart size={28} className="mx-auto mb-2 opacity-30" />
              Click items on the left to add to cart
            </div>
          ) : (
            cart.map((c, idx) => {
              const lineTotal = calcLineTotalPaisa(toMilliQty(c.qty), toPaisa(c.ratePkr), toPaisa(c.discountPkr));
              return (
                <div key={c.itemId} className="bg-white p-2.5 rounded-lg border space-y-2" style={{ borderColor: 'var(--border)' }}>
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-sm" style={{ color: 'var(--navy)' }}>{c.name}</span>
                    <button onClick={() => setCart((p) => p.filter((_, i) => i !== idx))} className="text-red-500 hover:text-red-700">
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-2 items-center text-xs">
                    <div>
                      <span className="text-[10px] text-gray-500">Qty ({c.unitName})</span>
                      <input
                        type="number" min="0.001" step="any"
                        value={c.qty}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value) || 0;
                          setCart((p) => p.map((row, i) => (i === idx ? { ...row, qty: v } : row)));
                        }}
                        className="w-full px-2 py-1 border rounded text-xs"
                      />
                    </div>
                    <div>
                      <span className="text-[10px] text-gray-500">Rate</span>
                      <input
                        type="number" min="0" step="any"
                        value={c.ratePkr}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value) || 0;
                          setCart((p) => p.map((row, i) => (i === idx ? { ...row, ratePkr: v } : row)));
                        }}
                        className="w-full px-2 py-1 border rounded text-xs"
                      />
                    </div>
                    <div>
                      <span className="text-[10px] text-gray-500">Disc</span>
                      <input
                        type="number" min="0" step="any"
                        value={c.discountPkr || ''}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value) || 0;
                          setCart((p) => p.map((row, i) => (i === idx ? { ...row, discountPkr: v } : row)));
                        }}
                        placeholder="0"
                        className="w-full px-2 py-1 border rounded text-xs"
                      />
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] text-gray-500 block">Total</span>
                      <span className="font-bold text-xs" style={{ color: 'var(--navy)' }}>{formatPKR(lineTotal)}</span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Charges, Payment & Actions */}
        <div className="p-3 bg-white border-t space-y-2.5 overflow-y-auto max-h-[52vh]" style={{ borderColor: 'var(--border)' }}>
          <div className="grid grid-cols-5 gap-1.5 text-xs">
            {[
              { label: 'Discount', val: discountPkr, set: setDiscountPkr },
              { label: 'Freight', val: freightPkr, set: setFreightPkr },
              { label: 'Rent', val: rentPkr, set: setRentPkr },
              { label: 'Diesel', val: dieselPkr, set: setDieselPkr },
              { label: 'Other', val: otherPkr, set: setOtherPkr },
            ].map((f) => (
              <div key={f.label}>
                <label className="text-[10px] text-gray-500 block">{f.label}</label>
                <input
                  type="number" min="0"
                  value={f.val || ''}
                  onChange={(e) => f.set(parseFloat(e.target.value) || 0)}
                  placeholder="0"
                  className="w-full px-1.5 py-1 border rounded text-xs"
                />
              </div>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-xs">
            <input placeholder="Vehicle No" value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value)} className="px-2 py-1 border rounded text-xs" />
            <input placeholder="Driver Name" value={driverName} onChange={(e) => setDriverName(e.target.value)} className="px-2 py-1 border rounded text-xs" />
            <input placeholder="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} className="px-2 py-1 border rounded text-xs" />
          </div>

          {/* Totals */}
          <div className="p-2.5 rounded-lg bg-slate-900 text-white flex items-center justify-between">
            <div>
              <div className="text-[11px] text-slate-300">Grand Total</div>
              <div className="text-lg font-bold">{formatPKR(grandTotalPaisa)}</div>
            </div>
            <div className="text-right">
              <div className="text-[11px] text-slate-300">Balance Due</div>
              <div className="text-base font-bold text-amber-400">{formatPKR(duePaisa)}</div>
            </div>
          </div>

          {/* Payment Split */}
          <div className="grid grid-cols-3 gap-2 text-xs">
            <div>
              <label className="text-[10px] text-gray-500 block">Cash Paid</label>
              <input
                type="number" min="0"
                value={cashPaidPkr || ''}
                onChange={(e) => setCashPaidPkr(parseFloat(e.target.value) || 0)}
                placeholder="0"
                className="w-full px-2 py-1.5 border rounded text-xs font-semibold"
              />
            </div>
            <div>
              <label className="text-[10px] text-gray-500 block">Bank Paid</label>
              <input
                type="number" min="0"
                value={bankPaidPkr || ''}
                onChange={(e) => setBankPaidPkr(parseFloat(e.target.value) || 0)}
                placeholder="0"
                className="w-full px-2 py-1.5 border rounded text-xs font-semibold"
              />
            </div>
            <div>
              <label className="text-[10px] text-gray-500 block">Bank Account</label>
              <select
                value={bankAccId}
                onChange={(e) => setBankAccId(e.target.value ? Number(e.target.value) : '')}
                className="w-full px-1.5 py-1.5 border rounded text-xs bg-white"
              >
                <option value="">-- Bank --</option>
                {bankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>{b.bank_name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex gap-2">
            <Button size="sm" variant="secondary" className="flex-1" onClick={setFullCash}>Full Cash</Button>
            <Button size="sm" variant="secondary" className="flex-1" onClick={setFullCredit}>Full Credit (Udhar)</Button>
            <Button
              size="sm"
              className="flex-[2]"
              icon={<CheckCircle2 size={15} />}
              loading={saving}
              onClick={handleSaveSale}
            >
              Save Sale
            </Button>
          </div>

          {savedSale && (
            <div className="flex items-center justify-between text-xs pt-1 border-t" style={{ borderColor: 'var(--border)' }}>
              <span className="text-emerald-700 font-medium">Last: {savedSale.invoice_no}</span>
              <div className="flex gap-2">
                <button onClick={() => setThermalOpen(true)} className="text-indigo-600 hover:underline flex items-center gap-1">
                  <Printer size={12} /> Reprint Thermal
                </button>
                <a href={`/sales/${savedSale.id}`} className="text-indigo-600 hover:underline">A4 / Details</a>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Quick Add Customer */}
      <Modal
        open={quickCustOpen}
        onClose={() => setQuickCustOpen(false)}
        title="Quick Add Customer"
        size="sm"
        actions={
          <>
            <Button variant="secondary" onClick={() => setQuickCustOpen(false)}>Cancel</Button>
            <Button onClick={handleQuickCustomer} disabled={!newCustName.trim()}>Add & Select</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input label="Customer Name *" value={newCustName} onChange={(e) => setNewCustName(e.target.value)} />
          <Input label="Phone" value={newCustPhone} onChange={(e) => setNewCustPhone(e.target.value)} placeholder="03001234567" />
        </div>
      </Modal>

      <ThermalPromptModal
        open={thermalOpen}
        sale={savedSale}
        company={company}
        customerBalancePaisa={savedCustBal}
        onClose={() => setThermalOpen(false)}
      />

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
