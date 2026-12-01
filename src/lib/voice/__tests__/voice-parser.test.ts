import { describe, it, expect } from 'vitest';
import {
  normalizeDigits,
  replaceWordNumbers,
  parseVoiceCommand,
  type VoiceEntityCandidate,
} from '../parser';
import { advanceConversation, createEmptyDraft, computeDraftTotals } from '../conversation';

const customers: VoiceEntityCandidate[] = [
  { id: 1, name: 'Walk-in Customer' },
  { id: 2, name: 'Ahmed', synonyms: 'ahmad, احمد' },
  { id: 3, name: 'Ali Traders', synonyms: 'ali' },
  { id: 4, name: 'Bilal Khan' },
  { id: 5, name: 'Bilal Ahmed' },
];

const vendors: VoiceEntityCandidate[] = [
  { id: 10, name: 'Bestway Cement Factory', synonyms: 'bestway' },
  { id: 11, name: 'National Foods', synonyms: 'national' },
];

const items: VoiceEntityCandidate[] = [
  {
    id: 101,
    name: 'Cement',
    synonyms: 'seement, سیمنٹ',
    unitName: 'Ton',
    salePricePaisa: 2400000,
    purchasePricePaisa: 2000000,
    currentStockMilli: 50000, // 50 Ton
  },
  {
    id: 102,
    name: 'Sugar',
    synonyms: 'cheeni, چینی',
    unitName: 'Bag',
    salePricePaisa: 750000,
    purchasePricePaisa: 700000,
    currentStockMilli: 100000, // 100 Bag
  },
  {
    id: 103,
    name: 'Cooking Oil',
    synonyms: 'oil, tail, تیل',
    unitName: 'Litre',
    salePricePaisa: 55000,
    purchasePricePaisa: 50000,
    currentStockMilli: 200000, // 200 Litre
  },
  {
    id: 104,
    name: 'Basmati Rice',
    synonyms: 'rice, chawal, چاول',
    unitName: 'Bag',
    salePricePaisa: 900000,
    purchasePricePaisa: 800000,
    currentStockMilli: 2000, // 2 Bag
  },
];

const ctx = { customers, vendors, items };

describe('Voice Number & Digit Normalization', () => {
  it('converts Urdu digits and removes thousand commas', () => {
    expect(normalizeDigits('۵ ٹن ۲۵,۰۰۰ روپے')).toBe('5 ٹن 25000 روپے');
  });

  it('converts English compound word numbers', () => {
    expect(replaceWordNumbers('twenty-five thousand per ton and fifty thousand cash')).toBe(
      '25000 per ton and 50000 cash'
    );
  });

  it('converts Roman Urdu and Urdu script numbers', () => {
    expect(replaceWordNumbers('paanch ton pachees hazar')).toBe('5 ton 25000');
    expect(replaceWordNumbers('پانچ بیگ پچیس ہزار')).toBe('5 بیگ 25000');
  });
});

describe('Voice Command Parser — Primary Acceptance & Multilingual', () => {
  it('parses the primary Roman Urdu acceptance command accurately', () => {
    const cmd = 'Ahmed ko paanch ton cement 25000 rupay per ton ke hisaab se sell karo, 50000 cash receive karo.';
    const p = parseVoiceCommand(cmd, ctx);

    expect(p.intent).toBe('CREATE_SALE');
    expect(p.transactionType).toBe('sale');
    expect(p.detectedLanguage).toBe('Roman Urdu');
    expect(p.customerMatch?.id).toBe(2);
    expect(p.customerMatch?.name).toBe('Ahmed');
    expect(p.itemMatch?.id).toBe(101);
    expect(p.quantity).toBe(5);
    expect(p.unit).toBe('Ton');
    expect(p.ratePaisa).toBe(2500000); // PKR 25,000
    expect(p.paidPaisa).toBe(5000000); // PKR 50,000
    expect(p.paymentMethod).toBe('cash');
  });

  it('parses English sale commands', () => {
    const p = parseVoiceCommand('Add five bags of cement for Ali Traders, price is 1200 rupees, received 3000 cash', ctx);
    expect(p.customerMatch?.id).toBe(3);
    expect(p.itemMatch?.id).toBe(101);
    expect(p.quantity).toBe(5);
    expect(p.unit).toBe('Bag');
    expect(p.ratePaisa).toBe(120000);
    expect(p.paidPaisa).toBe(300000);
  });

  it('parses Urdu script commands', () => {
    const p = parseVoiceCommand('احمد کو پانچ بیگ سیمنٹ شامل کریں قیمت 2500 روپے نقد 5000 وصول', ctx);
    expect(p.detectedLanguage).toBe('Urdu');
    expect(p.customerMatch?.id).toBe(2);
    expect(p.itemMatch?.id).toBe(101);
    expect(p.quantity).toBe(5);
    expect(p.unit).toBe('Bag');
    expect(p.ratePaisa).toBe(250000);
    expect(p.paidPaisa).toBe(500000);
  });

  it('parses multi-item commands', () => {
    const p = parseVoiceCommand('Sell 5 ton cement and 10 bags sugar to Ahmed', ctx);
    expect(p.items.length).toBe(2);
    expect(p.items[0].itemMatch?.name).toBe('Cement');
    expect(p.items[0].quantity).toBe(5);
    expect(p.items[1].itemMatch?.name).toBe('Sugar');
    expect(p.items[1].quantity).toBe(10);
  });

  it('extracts discount, freight, and payment method without confusing them with quantity', () => {
    const p = parseVoiceCommand('Ahmed ko 4 ton cement freight 5000 discount 1000 bank transfer', ctx);
    expect(p.quantity).toBe(4);
    expect(p.freightPaisa).toBe(500000);
    expect(p.discountPaisa).toBe(100000);
    expect(p.paymentMethod).toBe('bank');
  });

  it('detects ambiguity when multiple customers match similarly', () => {
    const p = parseVoiceCommand('Sell 2 ton cement to Bilal', ctx);
    expect(p.customerAlternatives.length).toBeGreaterThanOrEqual(2);
    expect(p.ambiguities.some((a) => a.field === 'customer')).toBe(true);
  });

  it('flags insufficient stock warning when requested qty exceeds current stock', () => {
    const p = parseVoiceCommand('Sell 10 bags rice to Ahmed', ctx);
    expect(p.items[0].stockWarning).toContain('Insufficient stock');
  });
});

describe('Voice Command Parser — All 20 Intents', () => {
  it('recognizes all required command intents', () => {
    expect(parseVoiceCommand('Sell 5 ton cement to Ahmed', ctx).intent).toBe('CREATE_SALE');
    expect(parseVoiceCommand('Purchase 10 ton cement from Bestway', ctx).intent).toBe('CREATE_PURCHASE');
    expect(parseVoiceCommand('Add 3 bags sugar', ctx).intent).toBe('ADD_ITEM');
    expect(parseVoiceCommand('Remove sugar', ctx).intent).toBe('REMOVE_ITEM');
    expect(parseVoiceCommand('Set quantity 8', ctx).intent).toBe('SET_QUANTITY');
    expect(parseVoiceCommand('Set price 26000', ctx).intent).toBe('SET_UNIT_PRICE');
    expect(parseVoiceCommand('Customer Ahmed', ctx).intent).toBe('SET_CUSTOMER');
    expect(parseVoiceCommand('Vendor Bestway', ctx).intent).toBe('SET_VENDOR');
    expect(parseVoiceCommand('Discount 500', ctx).intent).toBe('SET_DISCOUNT');
    expect(parseVoiceCommand('Freight 3000', ctx).intent).toBe('ADD_FREIGHT');
    expect(parseVoiceCommand('Other charge 800', ctx).intent).toBe('ADD_OTHER_CHARGE');
    expect(parseVoiceCommand('Ahmed ne 50000 cash diya', ctx).intent).toBe('RECORD_PAYMENT');
    expect(parseVoiceCommand('Payment method bank', ctx).intent).toBe('SET_PAYMENT_METHOD');
    expect(parseVoiceCommand('Show total', ctx).intent).toBe('SHOW_TOTAL');
    expect(parseVoiceCommand('Ahmed ka balance kitna hai', ctx).intent).toBe('SHOW_BALANCE');
    expect(parseVoiceCommand('Clear cart', ctx).intent).toBe('CLEAR_CURRENT_CART');
    expect(parseVoiceCommand('Yes save it', ctx).intent).toBe('CONFIRM_TRANSACTION');
    expect(parseVoiceCommand('Cancel transaction', ctx).intent).toBe('CANCEL_TRANSACTION');
    expect(parseVoiceCommand('Search product cement', ctx).intent).toBe('SEARCH_PRODUCT');
    expect(parseVoiceCommand('Search customer Ahmed', ctx).intent).toBe('SEARCH_CUSTOMER');
    expect(parseVoiceCommand('Search vendor Bestway', ctx).intent).toBe('SEARCH_VENDOR');
  });
});

describe('Conversational Mode (Mode B)', () => {
  it('walks through multi-step sale and only saves on explicit confirmation', () => {
    let step: ReturnType<typeof advanceConversation>['step'] = 'idle';
    let draft = createEmptyDraft();

    let res = advanceConversation(step, draft, parseVoiceCommand('Start a new sale', ctx), 'Start a new sale');
    expect(res.step).toBe('ask_customer');
    expect(res.shouldSaveNow).toBe(false);
    step = res.step;
    draft = res.draft;

    res = advanceConversation(step, draft, parseVoiceCommand('Ahmed', ctx), 'Ahmed');
    expect(res.step).toBe('ask_item');
    expect(res.draft.customerId).toBe(2);
    step = res.step;
    draft = res.draft;

    res = advanceConversation(step, draft, parseVoiceCommand('Five ton cement', ctx), 'Five ton cement');
    expect(res.draft.items[0].quantity).toBe(5);
    step = res.step;
    draft = res.draft;

    res = advanceConversation(step, draft, parseVoiceCommand('50000 cash', ctx), '50000 cash');
    expect(res.step).toBe('ask_confirm');
    expect(res.shouldSaveNow).toBe(false);
    const totals = computeDraftTotals(res.draft);
    expect(totals.grandTotalPkr).toBe(120000);
    expect(totals.receivedPkr).toBe(50000);
    expect(totals.duePkr).toBe(70000);
    step = res.step;
    draft = res.draft;

    res = advanceConversation(step, draft, parseVoiceCommand('Yes, save it', ctx), 'Yes, save it');
    expect(res.shouldSaveNow).toBe(true);
    expect(res.step).toBe('completed');
  });

  it('does not allow stale confirmation when no complete draft exists', () => {
    const res = advanceConversation('idle', createEmptyDraft(), parseVoiceCommand('Yes, save it', ctx), 'Yes, save it');
    expect(res.shouldSaveNow).toBe(false);
  });
});
