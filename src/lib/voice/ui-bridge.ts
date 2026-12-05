/**
 * Page-scoped Semantic UI Action Bridge.
 * Connects the centralized VoiceAssistantProvider with real React page state,
 * modals, form inputs, buttons, and printing handlers across modules.
 */

export type VoiceUIAction =
  | { type: 'customers:open_add'; reset?: boolean }
  | { type: 'customers:fill_form'; fields: { name?: string; phone?: string; cnic?: string; address?: string; openingBalancePkr?: number; openingBalanceType?: 'due' | 'advance'; notes?: string } }
  | { type: 'customers:save_form' }
  | { type: 'customers:cancel_form' }
  | { type: 'customers:search'; query: string }
  | { type: 'vendors:open_add'; reset?: boolean }
  | { type: 'vendors:fill_form'; fields: { name?: string; phone?: string; cnic?: string; address?: string; openingBalancePkr?: number; openingBalanceType?: 'payable' | 'advance'; notes?: string } }
  | { type: 'vendors:save_form' }
  | { type: 'vendors:cancel_form' }
  | { type: 'vendors:search'; query: string }
  | { type: 'items:open_add' }
  | { type: 'items:fill_form'; fields: { name?: string; categoryId?: string; unitId?: string; purchasePricePkr?: number; salePricePkr?: number; openingStock?: number; minStockAlert?: number; synonyms?: string } }
  | { type: 'items:save_form' }
  | { type: 'items:filter_low_stock'; enabled: boolean }
  | { type: 'items:search'; query: string }
  | { type: 'pos:set_customer'; customerId: number }
  | { type: 'pos:add_item'; itemId: number; qty: number; ratePkr?: number }
  | { type: 'pos:remove_item'; itemId: number }
  | { type: 'pos:set_charges'; discountPkr?: number; freightPkr?: number; rentPkr?: number; dieselPkr?: number; otherPkr?: number; vehicleNo?: string; driverName?: string; notes?: string }
  | { type: 'pos:set_payment'; cashPaidPkr?: number; bankPaidPkr?: number; bankAccId?: number; credit?: boolean }
  | { type: 'pos:save_sale' }
  | { type: 'pos:clear_cart' }
  | { type: 'purchases:set_vendor'; vendorId: number }
  | { type: 'purchases:add_item'; itemId: number; qty: number; ratePkr?: number }
  | { type: 'purchases:save_purchase' }
  | { type: 'expenses:fill_form'; fields: { categoryId?: number; amountPkr?: number; method?: 'cash' | 'bank'; description?: string } }
  | { type: 'expenses:save_form' }
  | { type: 'expenses:print_report' }
  | { type: 'reports:select_tab'; tab: 'pnl' | 'sales' | 'purchases' | 'stock' | 'receivables' | 'payables' | 'cash_flow' | 'journal' }
  | { type: 'reports:print_report' }
  | { type: 'reports:export_excel' }
  | { type: 'party_ledger:print' }
  | { type: 'vouchers:fill_form'; fields: { partyId?: number; partyType?: 'customer' | 'vendor'; accountId?: number; amountPkr?: number; remarks?: string } }
  | { type: 'vouchers:save_form' }
  | { type: 'staff:open_add' }
  | { type: 'categories:open_add' }
  | { type: 'banks:open_add' }
  | { type: 'stock:fill_adjust'; fields: { itemId?: number; adjustmentType?: 'increase' | 'decrease' | 'damage'; qty?: number; reason?: string } }
  | { type: 'transfers:fill_form'; fields: { fromType?: 'cash' | 'bank'; fromAccountId?: number; toType?: 'cash' | 'bank'; toAccountId?: number; amountPkr?: number; description?: string } }
  | { type: 'cash:print_book' }
  | { type: 'print_invoice' };

const EVENT_NAME = 'erp-voice-action';
const FORM_STATE_EVENT = 'erp-voice-form-state';

export interface ActiveFormSnapshot {
  page: string;
  formName: string | null;
  isOpen: boolean;
  isDirty: boolean;
}

export function dispatchVoiceUIAction(action: VoiceUIAction): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<VoiceUIAction>(EVENT_NAME, { detail: action }));
}

export function subscribeVoiceUIActions(handler: (action: VoiceUIAction) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (ev: Event) => {
    const detail = (ev as CustomEvent<VoiceUIAction>).detail;
    if (detail) handler(detail);
  };
  window.addEventListener(EVENT_NAME, listener);
  return () => window.removeEventListener(EVENT_NAME, listener);
}

export function reportActiveFormState(snapshot: ActiveFormSnapshot): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<ActiveFormSnapshot>(FORM_STATE_EVENT, { detail: snapshot }));
}

export function subscribeActiveFormState(handler: (snapshot: ActiveFormSnapshot) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (ev: Event) => {
    const detail = (ev as CustomEvent<ActiveFormSnapshot>).detail;
    if (detail) handler(detail);
  };
  window.addEventListener(FORM_STATE_EVENT, listener);
  return () => window.removeEventListener(FORM_STATE_EVENT, listener);
}
