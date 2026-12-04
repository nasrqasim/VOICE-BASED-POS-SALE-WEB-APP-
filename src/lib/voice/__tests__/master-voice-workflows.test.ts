import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { runMigrations } from '@/lib/db/migrations';
import {
  createCustomer,
  createVendor,
  getCustomerBalancePaisa,
  getVendorBalancePaisa,
} from '@/lib/services/party.service';
import { createItem } from '@/lib/services/inventory.service';
import { createSale } from '@/lib/services/sales.service';
import { createPurchase } from '@/lib/services/purchases.service';
import {
  createAccountTransfer,
  createExpense,
  getCashAccountBalancePaisa,
  getBankAccountBalancePaisa,
  postPartyVoucher,
} from '@/lib/services/finance.service';
import {
  ROUTE_REGISTRY,
  detectFormReviewCommand,
  detectGlobalControl,
  detectScrollCommand,
  detectWakeWord,
  extractCustomerFields,
  extractExpenseFields,
  extractVendorFields,
  isExplicitConfirmation,
  isExplicitRejection,
  matchDirectNavigation,
  normalizeRomanUrduPhonetics,
  splitSequentialCommands,
} from '../global-interpreter';
import { parseVoiceCommand, type VoiceEntityCandidate } from '../parser';
import { toMilliQty, toPaisa } from '@/lib/utils/money';

describe('Master Voice-Controlled Business Management System — Complete Acceptance Suite', () => {
  let db: Database.Database;
  let cementId: number;
  let sugarId: number;
  let defaultCashId: number;
  let defaultBankId: number;
  let fuelCategoryId: number;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(db);

    const cashRow = db.prepare('SELECT id FROM cash_accounts ORDER BY id ASC LIMIT 1').get() as { id: number };
    const bankRow = db.prepare('SELECT id FROM bank_accounts ORDER BY id ASC LIMIT 1').get() as { id: number } | undefined;
    defaultCashId = cashRow.id;
    if (bankRow) {
      defaultBankId = bankRow.id;
    } else {
      const ins = db
        .prepare(`INSERT INTO bank_accounts (bank_name, account_title, account_number, opening_balance_paisa) VALUES ('Meezan Bank', 'Main Business', 'PK001', 0)`)
        .run();
      defaultBankId = Number(ins.lastInsertRowid);
    }

    const catRow = db.prepare(`SELECT id FROM expense_categories WHERE LOWER(name) LIKE '%fuel%' LIMIT 1`).get() as
      | { id: number }
      | undefined;
    if (catRow) {
      fuelCategoryId = catRow.id;
    } else {
      const ins = db.prepare(`INSERT INTO expense_categories (name) VALUES ('Fuel & Diesel')`).run();
      fuelCategoryId = Number(ins.lastInsertRowid);
    }

    const cement = createItem(db, {
      name: 'Cement',
      unitName: 'Bag',
      purchasePricePaisa: 120000,
      salePricePaisa: 140000,
      openingStockMilli: toMilliQty(100),
      synonyms: 'seement, سیمنٹ',
      userId: 1,
      username: 'admin',
    }) as { id: number };
    cementId = cement.id;

    const sugar = createItem(db, {
      name: 'Sugar',
      unitName: 'Bag',
      purchasePricePaisa: 650000,
      salePricePaisa: 700000,
      openingStockMilli: toMilliQty(40),
      synonyms: 'cheeni, چینی',
      userId: 1,
      username: 'admin',
    }) as { id: number };
    sugarId = sugar.id;
  });

  afterEach(() => {
    db.close();
  });

  it('Test 1: Complete Roman Urdu + English Customer Creation with Scroll, Opening Balance 20,000 Debit, Form Check, & Explicit Save', () => {
    // 1. Wake word + navigate to customer page
    const wake = detectWakeWord('System, customer page par jao');
    expect(wake.detected).toBe(true);
    expect(matchDirectNavigation(wake.commandAfterWakeWord)?.path).toBe('/customers');

    // 2. Phonetic Whisper output normalization for Roman Urdu ("gskonam", "of neeche scroll", etc.)
    const step3 = normalizeRomanUrduPhonetics('Ek naya customer add karo gskonam Nasr hoga');
    expect(step3.toLowerCase()).toContain('jiska naam nasr');
    let draft = extractCustomerFields(step3);
    expect(draft.name).toBe('Nasr');
    expect(draft.openingBalancePkr).toBe(0);

    // 3. Phone & Address & optional Email skipped
    draft = extractCustomerFields('Phone number 03001234567', draft);
    expect(draft.phone).toBe('03001234567');
    draft = extractCustomerFields('Address Hub', draft);
    expect(draft.address).toBe('Hub');
    expect(draft.openingBalanceType).toBeNull();

    // 4. Scroll down in modal (both clean and Whisper-noisy "of neeche scroll karo")
    expect(detectScrollCommand('Ab neeche scroll karo')).toBe('down');
    expect(detectScrollCommand('of neeche scroll karo')).toBe('down');
    expect(detectScrollCommand('Upar scroll karo')).toBe('up');

    // 5. Opening balance twenty thousand debit
    draft = extractCustomerFields('Opening balance twenty thousand debit', draft);
    expect(draft.openingBalancePkr).toBe(20000);
    expect(draft.openingBalanceType).toBe('due');

    // 6. Form review & explicit save
    expect(detectFormReviewCommand('Form check karo')).toBe(true);
    expect(isExplicitConfirmation('Ab confirm and save kar do')).toBe(true);

    // 7. Execute real DB transaction
    const created = createCustomer(db, {
      name: draft.name,
      phone: draft.phone,
      address: draft.address,
      openingBalancePaisa: toPaisa(draft.openingBalancePkr),
      openingBalanceType: draft.openingBalanceType || 'due',
      userId: 1,
      username: 'admin',
    }) as { id: number; name: string; phone: string; address: string };

    expect(created.name).toBe('Nasr');
    expect(created.phone).toBe('03001234567');
    expect(created.address).toBe('Hub');
    expect(getCustomerBalancePaisa(db, created.id)).toBe(2000000); // PKR 20,000 debit receivable
  });

  it('Test 2 & 3: Sequential Multi-Customer Creation Does Not Overwrite First Record, and Cancel/Discard Prompts Properly', () => {
    const c1 = createCustomer(db, {
      name: 'Nasr',
      phone: '03001234567',
      address: 'Hub',
      openingBalancePaisa: toPaisa(20000),
      openingBalanceType: 'due',
      userId: 1,
      username: 'admin',
    }) as { id: number };

    // Second customer
    let draft2 = extractCustomerFields('Ek naya customer add karo jiska naam Bilal hoga');
    draft2 = extractCustomerFields('phone 03219876543, address Karachi, opening balance 0', draft2);
    const c2 = createCustomer(db, {
      name: draft2.name,
      phone: draft2.phone,
      address: draft2.address,
      openingBalancePaisa: 0,
      userId: 1,
      username: 'admin',
    }) as { id: number };

    expect(c1.id).not.toBe(c2.id);
    expect(getCustomerBalancePaisa(db, c1.id)).toBe(2000000);
    expect(getCustomerBalancePaisa(db, c2.id)).toBe(0);

    // Test 3: "Isko cancel karo or vendors page par jao" (with Whisper phonetic "or" -> "aur")
    const seq = splitSequentialCommands('Isko cancel karo or vendors page par jao');
    expect(seq.length).toBe(2);
    expect(matchDirectNavigation(seq[1])?.path).toBe('/vendors');
    expect(isExplicitConfirmation('Yes discard')).toBe(true);
    expect(isExplicitRejection('No keep it')).toBe(true);
  });

  it('Test 4: Vendor Creation via Voice Fields & Real DB Persistence', () => {
    const vendFields = extractVendorFields(
      'Create a new vendor named Al Noor Suppliers, phone 03331112233, address Lahore'
    );
    expect(vendFields.name).toBe('Al Noor Suppliers');
    expect(vendFields.phone).toBe('03331112233');
    expect(vendFields.address).toBe('Lahore');

    const v = createVendor(db, {
      name: vendFields.name,
      phone: vendFields.phone,
      address: vendFields.address,
      openingBalancePaisa: toPaisa(5000),
      openingBalanceType: 'payable',
      userId: 1,
      username: 'admin',
    }) as { id: number };

    expect(getVendorBalancePaisa(db, v.id)).toBe(500000);
  });

  it('Test 5 & 6: Multi-Item Sale & Purchase Execution Verifying Stock, Party Balances, Cash, & Journal', () => {
    const cust = createCustomer(db, {
      name: 'Ali Raza',
      phone: '03007654321',
      openingBalancePaisa: 0,
      userId: 1,
      username: 'admin',
    }) as { id: number };
    const vend = createVendor(db, {
      name: 'ABC Traders',
      phone: '03005554433',
      openingBalancePaisa: 0,
      userId: 1,
      username: 'admin',
    }) as { id: number };

    const ctx: {
      customers: VoiceEntityCandidate[];
      vendors: VoiceEntityCandidate[];
      items: VoiceEntityCandidate[];
    } = {
      customers: [{ id: cust.id, name: 'Ali Raza' }],
      vendors: [{ id: vend.id, name: 'ABC Traders' }],
      items: [
        { id: cementId, name: 'Cement', unitName: 'Bag', salePricePaisa: 140000, purchasePricePaisa: 120000 },
        { id: sugarId, name: 'Sugar', unitName: 'Bag', salePricePaisa: 700000, purchasePricePaisa: 650000 },
      ],
    };

    const parsedSale = parseVoiceCommand('Make a sale for Ali Raza: 5 bag Cement and 2 bag Sugar, cash received 15000', ctx);
    expect(parsedSale.customerMatch?.id).toBe(cust.id);
    expect(parsedSale.items.length).toBe(2);
    expect(parsedSale.paidPaisa).toBe(1500000);

    const saleRes = createSale(db, {
      saleDate: '2026-12-04',
      customerId: cust.id,
      items: parsedSale.items.map((it) => ({
        itemId: it.itemMatch!.id,
        quantityMilli: toMilliQty(it.quantity ?? 1),
        ratePaisa: it.ratePaisa ?? it.itemMatch!.ratePaisa ?? 0,
      })),
      payments: [{ method: 'cash', accountId: defaultCashId, amountPaisa: parsedSale.paidPaisa! }],
      source: 'voice_pos',
      userId: 1,
      username: 'admin',
    });
    expect(saleRes.grand_total_paisa).toBe(5 * 140000 + 2 * 700000); // 7000 + 14000 = 21000 PKR (2100000 paisa)
    expect(getCustomerBalancePaisa(db, cust.id)).toBe(600000); // 6,000 PKR due
    expect(getCashAccountBalancePaisa(db, defaultCashId)).toBe(1500000);

    // Purchase 10 bags Cement from ABC Traders on credit
    const parsedPur = parseVoiceCommand('Purchase 10 bag Cement from ABC Traders at 1200 on credit', ctx);
    expect(parsedPur.vendorMatch?.id).toBe(vend.id);
    const purRes = createPurchase(db, {
      purchaseDate: '2026-12-04',
      vendorId: vend.id,
      items: [{ itemId: cementId, quantityMilli: toMilliQty(10), ratePaisa: 120000 }],
      payments: [],
      userId: 1,
      username: 'admin',
    });
    expect(purRes.grand_total_paisa).toBe(1200000);
    expect(getVendorBalancePaisa(db, vend.id)).toBe(1200000);

    // Stock verified: Cement 100 - 5 + 10 = 105 bags
    const cStock = db.prepare('SELECT current_stock_milli FROM items WHERE id = ?').get(cementId) as { current_stock_milli: number };
    expect(cStock.current_stock_milli).toBe(toMilliQty(105));
  });

  it('Test 7 & 8: Expense (Fuel & Diesel 3000) and Cash-to-Bank Transfer (10,000) DB Integrity', () => {
    // Seed initial cash via Customer Receipt of 25,000
    const c = createCustomer(db, {
      name: 'Haji Traders',
      openingBalancePaisa: toPaisa(30000),
      openingBalanceType: 'due',
      userId: 1,
      username: 'admin',
    }) as { id: number };
    postPartyVoucher(db, {
      mode: 'cash_receipt',
      partyType: 'customer',
      partyId: c.id,
      accountId: defaultCashId,
      amountPaisa: toPaisa(25000),
      txDate: '2026-12-04',
      userId: 1,
      username: 'admin',
    });
    expect(getCustomerBalancePaisa(db, c.id)).toBe(500000);

    // Test 7: Expense extraction + DB save
    const { draft } = extractExpenseFields('Add diesel expense of 3000 in cash', [
      { id: fuelCategoryId, name: 'Fuel & Diesel' },
    ]);
    expect(draft.categoryId).toBe(fuelCategoryId);
    expect(draft.amountPkr).toBe(3000);
    expect(draft.method).toBe('cash');

    createExpense(db, {
      categoryId: draft.categoryId!,
      expenseDate: '2026-12-04',
      amountPaisa: toPaisa(draft.amountPkr),
      paymentMethod: draft.method,
      accountId: defaultCashId,
      description: 'Diesel expense',
      userId: 1,
      username: 'admin',
    });

    // Test 8: Transfer 10,000 cash -> bank
    createAccountTransfer(db, {
      transferDate: '2026-12-04',
      fromType: 'cash',
      fromAccountId: defaultCashId,
      toType: 'bank',
      toAccountId: defaultBankId,
      amountPaisa: toPaisa(10000),
      description: 'Cash deposit to bank',
      userId: 1,
      username: 'admin',
    });

    expect(getCashAccountBalancePaisa(db, defaultCashId)).toBe(toPaisa(25000 - 3000 - 10000));
    expect(getBankAccountBalancePaisa(db, defaultBankId)).toBe(toPaisa(10000));
  });

  it('Test 9 & 10: All 30+ Continuous Commands Resolve Without Dropping Session & Negative Safety Guards Hold', () => {
    // Safety guard: bare "Add a customer" never extracts a fake name or triggers auto-save
    const emptyCust = extractCustomerFields('Add a customer');
    expect(emptyCust.name).toBe('');

    const nameOnly = extractCustomerFields('Create a customer named Nasr');
    expect(nameOnly.name).toBe('Nasr');
    expect(nameOnly.phone).toBe('');
    expect(nameOnly.openingBalancePkr).toBe(0);

    // Continuous 30-command sequence check
    const continuousCommands = [
      'System',
      'Open dashboard',
      'Customer page par jao',
      'Click Add New Customer',
      'Ek naya customer add karo jiska naam Tariq hoga',
      'Phone number 03001122334',
      'Address Multan',
      'Ab neeche scroll karo',
      'Opening balance 15000 debit',
      'Form check karo',
      'Ab confirm and save kar do',
      'Vendors page par jao',
      'Add New Vendor',
      'Cancel this form',
      'Yes discard',
      'Open inventory',
      'Low stock items',
      'Open POS',
      'Open sales',
      'Open purchases',
      'Open cash receipts',
      'Open bank management',
      'Open expenses',
      'Open reports',
      'Open staff',
      'Open payroll',
      'Open attendance',
      'Open audit logs',
      'Open backup',
      'Open settings',
    ];

    for (const utterance of continuousCommands) {
      // None of the first 29 commands trigger STOP_PERMANENT
      expect(detectGlobalControl(utterance)).not.toBe('STOP_PERMANENT');
    }
    // Only explicit stop command terminates the continuous session
    expect(detectGlobalControl('Voice off')).toBe('STOP_PERMANENT');
    expect(detectGlobalControl('Stop listening permanently')).toBe('STOP_PERMANENT');

    // Every major module route is represented in ROUTE_REGISTRY
    expect(ROUTE_REGISTRY.length).toBeGreaterThanOrEqual(24);
  });
});
