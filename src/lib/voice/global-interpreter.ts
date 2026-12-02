/**
 * Global Voice Command Interpreter, Wake-Word Detector & Multi-Step Workflow Engine.
 * Works 100% locally offline across every ERP module without external AI APIs.
 */

import { normalizeDigits, replaceWordNumbers, rankEntityCandidates } from './parser';
import type { EntityMatchOption, VoiceEntityCandidate } from './types';

export type GlobalVoiceState =
  | 'initializing'
  | 'waiting_for_wake_word'
  | 'wake_word_detected'
  | 'listening_for_command'
  | 'processing_command'
  | 'navigating'
  | 'filling_form'
  | 'waiting_for_confirmation'
  | 'saving_transaction'
  | 'printing'
  | 'completed'
  | 'error'
  | 'paused'
  | 'disabled';

export type ActiveWorkflowKind =
  | 'none'
  | 'customer_create'
  | 'customer_edit'
  | 'customer_receipt'
  | 'sale'
  | 'purchase'
  | 'expense'
  | 'transfer'
  | 'item_create'
  | 'stock_adjust'
  | 'clarify_entity';

export interface CustomerCreateDraft {
  name: string;
  phone: string;
  address: string;
  openingBalancePkr: number;
  openingBalanceType: 'due' | 'advance' | null;
}

export interface ReceiptDraft {
  customerId: number | null;
  customerName: string;
  amountPkr: number;
  method: 'cash' | 'bank';
  accountId: number;
  remarks: string;
}

export interface SaleDraftLine {
  itemId: number;
  name: string;
  unitName: string;
  qty: number;
  ratePaisa: number;
}

export interface SaleWorkflowDraft {
  draftId: string;
  customerId: number | null;
  customerName: string;
  items: SaleDraftLine[];
  discountPkr: number;
  freightPkr: number;
  cashPaidPkr: number;
  bankPaidPkr: number;
  creditExplicit: boolean;
  cashExplicit: boolean;
}

export interface PurchaseWorkflowDraft {
  draftId: string;
  vendorId: number | null;
  vendorName: string;
  items: SaleDraftLine[];
  cashPaidPkr: number;
  bankPaidPkr: number;
  creditExplicit: boolean;
}

export interface ExpenseWorkflowDraft {
  categoryId: number | null;
  categoryName: string;
  amountPkr: number;
  method: 'cash' | 'bank';
  accountId: number;
  description: string;
  expenseDate: string;
}

export interface TransferWorkflowDraft {
  fromType: 'cash' | 'bank';
  fromAccountId: number;
  fromName: string;
  toType: 'cash' | 'bank';
  toAccountId: number;
  toName: string;
  amountPkr: number;
  description: string;
}

export interface ItemWorkflowDraft {
  name: string;
  purchasePricePkr: number;
  salePricePkr: number;
  openingStock: number;
  unitName: string;
}

export interface StockAdjustDraft {
  itemId: number | null;
  itemName: string;
  unitName: string;
  qtyDelta: number;
  reason: string;
}

export interface WakeWordResult {
  detected: boolean;
  commandAfterWakeWord: string;
}

export function detectWakeWord(rawText: string): WakeWordResult {
  const cleaned = rawText.trim();
  if (!cleaned) return { detected: false, commandAfterWakeWord: '' };

  // Match "system", "hey system", "ok system", and close phonetic/Urdu variants at start or standalone
  const wakeRe = /^(?:hey\s+|ok(?:ay)?\s+|hi\s+|hello\s+)?(?:(?:system|sys\s*tem|sestem|cistem)\b|(?:سیستم|سسٹم)(?=\s|[,.:;!?-]|$))[\s,.:;!?-]*(.*)$/i;
  const m = cleaned.match(wakeRe);
  if (m) {
    return {
      detected: true,
      commandAfterWakeWord: (m[1] || '').trim(),
    };
  }

  // Also check if wake word appears after a brief filler word in noisy shop speech
  const midRe = /(?:^|\s)(?:(?:system|sys\s*tem)\b|(?:سیستم|سسٹم)(?=\s|[,.:;!?-]|$))[\s,.:;!?-]*(.*)$/i;
  const m2 = cleaned.match(midRe);
  if (m2) {
    return {
      detected: true,
      commandAfterWakeWord: (m2[1] || '').trim(),
    };
  }

  return { detected: false, commandAfterWakeWord: cleaned };
}

export type GlobalControlAction =
  | 'STOP'
  | 'PAUSE'
  | 'RESUME'
  | 'REPEAT'
  | 'CANCEL'
  | 'GO_BACK'
  | 'OPEN_DASHBOARD'
  | 'DISABLE_VOICE'
  | 'HELP';

export function detectGlobalControl(rawText: string): GlobalControlAction | null {
  const lower = rawText.toLowerCase().replace(/[.,!?۔]/g, '').trim();
  if (!lower) return null;

  if (/^(turn\s+voice\s+off|disable\s+voice|voice\s+off|mic\s+off)$/.test(lower)) return 'DISABLE_VOICE';
  if (/^(stop|stop\s+listening|band\s+karo|ruko\s+band\s+karo)$/.test(lower)) return 'STOP';
  if (/^(pause|pause\s+listening|ruko|thairo)$/.test(lower)) return 'PAUSE';
  if (/^(resume|resume\s+listening|dobara\s+chalu|start\s+listening)$/.test(lower)) return 'RESUME';
  if (/^(repeat|repeat\s+last|dobara\s+bolo|kya\s+kaha)$/.test(lower)) return 'REPEAT';
  if (/^(cancel\s+current\s+task|cancel\s+this|cancel\s+task|cancel\s+it|discard)$/.test(lower)) return 'CANCEL';
  if (/^(go\s+back|back|peeche\s+jao|wapas\s+jao)$/.test(lower)) return 'GO_BACK';
  if (/^(open\s+dashboard|go\s+to\s+dashboard|dashboard|home)$/.test(lower)) return 'OPEN_DASHBOARD';
  if (/^(help|commands|kya\s+kar\s+sakte\s+ho)$/.test(lower)) return 'HELP';
  return null;
}

export function isExplicitConfirmation(rawText: string): boolean {
  const lower = rawText.toLowerCase().replace(/[.,!?۔]/g, '').trim();
  // Strict: never accept empty string, silence, or ambiguous "okay" alone
  return /^(confirm|yes|yes\s+save|yes\s+save\s+it|yes\s+confirm|save|save\s+it|save\s+this|confirm\s+sale|confirm\s+purchase|confirm\s+saving|save\s+this\s+transaction|haan|ji\s+haan|haan\s+save|confirm\s+karo|save\s+karo|محفوظ\s+کریں)$/.test(
    lower
  );
}

export function isExplicitRejection(rawText: string): boolean {
  const lower = rawText.toLowerCase().replace(/[.,!?۔]/g, '').trim();
  return /^(no|no\s+cancel|cancel|nahi|nahin|mat\s+karo|discard|abort)$/.test(lower);
}

export interface NavigationRouteMatch {
  path: string;
  label: string;
  queryAction?: string;
}

const ROUTE_REGISTRY: Array<{ patterns: RegExp[]; path: string; label: string; queryAction?: string }> = [
  {
    patterns: [/\b(customer\s+ledgers?|unpaid\s+customer\s+balances?|receivables?)\b/i],
    path: '/customers/ledgers',
    label: 'Customer Ledgers',
  },
  {
    patterns: [/\b(open|go\s+to|show)\s+(the\s+)?customers?\b/i],
    path: '/customers',
    label: 'Customers',
  },
  {
    patterns: [/\b(vendor\s+ledgers?|supplier\s+ledgers?|payables?)\b/i],
    path: '/vendors/ledgers',
    label: 'Vendor Ledgers',
  },
  {
    patterns: [/\b(open|go\s+to|show)\s+(the\s+)?(vendors?|suppliers?)\b/i],
    path: '/vendors',
    label: 'Vendors',
  },
  {
    patterns: [/\b(voice\s+pos)\b/i],
    path: '/voice-pos',
    label: 'Voice POS',
  },
  {
    patterns: [/\b(open|go\s+to)\s+(manual\s+)?pos\b/i],
    path: '/pos',
    label: 'Point of Sale',
  },
  {
    patterns: [/\b(open|go\s+to|show)\s+(the\s+)?(sales\s+invoices?|sales\s+history)\b/i],
    path: '/sales',
    label: 'Sales Invoices',
  },
  {
    patterns: [/\b(open|go\s+to|show)\s+(the\s+)?purchases?\b/i, /\blast\s+ten\s+purchases\b/i],
    path: '/purchases',
    label: 'Purchases',
  },
  {
    patterns: [/\b(open|go\s+to)\s+(the\s+)?(cash\s+book|cash\s+management|cash\s+ledger)\b/i],
    path: '/finance/cash',
    label: 'Cash Management',
  },
  {
    patterns: [/\b(open|go\s+to)\s+(the\s+)?(bank\s+ledger|bank\s+management|banks?)\b/i],
    path: '/finance/banks',
    label: 'Bank Management',
  },
  {
    patterns: [/\b(open|go\s+to)\s+(the\s+)?(cash\s+receipts?)\b/i],
    path: '/finance/cash-receipts',
    label: 'Cash Receipts',
  },
  {
    patterns: [/\b(open|go\s+to)\s+(the\s+)?(cash\s+payments?)\b/i],
    path: '/finance/cash-payments',
    label: 'Cash Payments',
  },
  {
    patterns: [/\b(open|go\s+to)\s+(the\s+)?(bank\s+receipts?)\b/i],
    path: '/finance/bank-receipts',
    label: 'Bank Receipts',
  },
  {
    patterns: [/\b(open|go\s+to)\s+(the\s+)?(bank\s+payments?)\b/i],
    path: '/finance/bank-payments',
    label: 'Bank Payments',
  },
  {
    patterns: [/\b(open|go\s+to)\s+(the\s+)?transfers?\b/i],
    path: '/finance/transfers',
    label: 'Bank & Cash Transfers',
  },
  {
    patterns: [/\b(open|go\s+to)\s+(the\s+)?expenses?\b/i],
    path: '/finance/expenses',
    label: 'Expenses',
  },
  {
    patterns: [/\b(low[\s-]stock\s+(products?|items?)|zero\s+stock)\b/i],
    path: '/items?lowStock=1',
    label: 'Low Stock Items',
  },
  {
    patterns: [/\b(stock\s+adjustments?)\b/i],
    path: '/stock/adjustments',
    label: 'Stock Adjustments',
  },
  {
    patterns: [/\b(open|go\s+to|show)\s+(the\s+)?(inventory|items?|products?)\b/i],
    path: '/items',
    label: 'Items & Inventory',
  },
  {
    patterns: [/\b(open|go\s+to|show)\s+(the\s+)?(stock\s+ledger|stock\s+report|inventory\s+valuation|product\s+movement)\b/i],
    path: '/stock',
    label: 'Stock Ledger',
  },
  {
    patterns: [/\b(open|go\s+to)\s+(the\s+)?categories\b/i],
    path: '/items/categories',
    label: 'Item Categories',
  },
  {
    patterns: [/\b(open|go\s+to)\s+(the\s+)?attendance\b/i],
    path: '/staff/attendance',
    label: 'Staff Attendance',
  },
  {
    patterns: [/\b(open|go\s+to)\s+(the\s+)?(payroll|salary|salaries)\b/i],
    path: '/staff/payroll',
    label: 'Staff Payroll',
  },
  {
    patterns: [/\b(open|go\s+to)\s+(the\s+)?staff\b/i],
    path: '/staff',
    label: 'Staff Management',
  },
  {
    patterns: [/\b(open|go\s+to|show)\s+(the\s+)?reports?\b/i, /\baaj\s+ki\s+report\b/i],
    path: '/reports',
    label: 'Financial Reports',
  },
  {
    patterns: [/\b(open|go\s+to)\s+(the\s+)?(backup|restore)\b/i],
    path: '/backup',
    label: 'Backup & Restore',
  },
  {
    patterns: [/\b(open|go\s+to)\s+(the\s+)?settings?\b/i],
    path: '/settings',
    label: 'Settings',
  },
  {
    patterns: [/\b(open|go\s+to|show)\s+(the\s+)?audit(\s+logs?)?\b/i],
    path: '/audit',
    label: 'Audit Logs',
  },
];

export function matchDirectNavigation(rawText: string): NavigationRouteMatch | null {
  for (const r of ROUTE_REGISTRY) {
    if (r.patterns.some((p) => p.test(rawText))) {
      return { path: r.path, label: r.label, queryAction: r.queryAction };
    }
  }
  return null;
}

export function normalizeSpokenText(rawText: string): string {
  return replaceWordNumbers(normalizeDigits(rawText)).trim();
}

export function extractPhonePK(text: string): string {
  const digitsOnly = text.replace(/[\s-]/g, '');
  const m = digitsOnly.match(/(?:\+?92|0)?3\d{9}/);
  if (m) {
    const raw = m[0];
    if (raw.startsWith('92')) return '0' + raw.slice(2);
    if (raw.startsWith('+92')) return '0' + raw.slice(3);
    if (raw.startsWith('3')) return '0' + raw;
    return raw;
  }
  return '';
}

export function extractCustomerFields(rawText: string, existing?: CustomerCreateDraft): CustomerCreateDraft {
  const norm = normalizeSpokenText(rawText);
  const lower = norm.toLowerCase();

  let name = existing?.name || '';
  let phone = existing?.phone || '';
  let address = existing?.address || '';
  let openingBalancePkr = existing?.openingBalancePkr ?? 0;
  let openingBalanceType = existing?.openingBalanceType ?? null;

  const detectedPhone = extractPhonePK(norm);
  if (detectedPhone) phone = detectedPhone;

  // Name extraction: "name Ali Raza", "customer name Ali Raza", "Ali Raza, phone ..."
  const nameRe1 = /(?:customer\s+name|name\s+is|name|naam)\s+([A-Za-z\u0600-\u06FF]+(?:\s+[A-Za-z\u0600-\u06FF]+){0,2}?)(?=\s*(?:,|phone|number|address|opening|debit|credit|balance|$))/i;
  const nm1 = norm.match(nameRe1);
  if (nm1 && nm1[1]) {
    name = nm1[1].trim();
  } else if (!name) {
    // Check leading name before comma or phone keyword e.g. "Ali Raza, phone 03001234567"
    const leadMatch = norm.match(/^([A-Za-z\u0600-\u06FF]+(?:\s+[A-Za-z\u0600-\u06FF]+){0,2}?)(?=\s*(?:,|\bphone\b|\bnumber\b|\baddress\b|\bopening\b|$))/i);
    const candidate = leadMatch?.[1]?.trim() || '';
    const ignoreWords = /^(create|new|customer|add|make|open|yes|no|save|confirm|debit|credit|due|advance|zero|none)$/i;
    if (candidate && !ignoreWords.test(candidate) && !/^\d+$/.test(candidate)) {
      name = candidate;
    }
  }

  // Address extraction
  const addrMatch = norm.match(/\baddress\s+(?:is\s+)?([A-Za-z0-9\u0600-\u06FF\s#-]+?)(?=\s*(?:,|phone|opening|debit|credit|balance|$))/i);
  if (addrMatch && addrMatch[1]) {
    address = addrMatch[1].trim();
  }

  // Opening balance + accounting direction
  if (/\bzero\s+(?:opening\s+)?balance\b|\bno\s+opening\s+balance\b/i.test(lower)) {
    openingBalancePkr = 0;
    openingBalanceType = 'due';
  } else {
    const balMatch = norm.match(
      /(?:opening\s+(?:debit|credit|due|advance)?\s*balance|balance|debit|credit)\s*(?:is|of|:|=)?\s*(\d+(?:\.\d+)?)/i
    );
    const balMatch2 = norm.match(/(\d+(?:\.\d+)?)\s*(?:rs|pkr|rupees|rupay)?\s*(?:opening\s+)?(?:debit|credit|due|advance)\b/i);
    if (balMatch) openingBalancePkr = parseFloat(balMatch[1]);
    else if (balMatch2) openingBalancePkr = parseFloat(balMatch2[1]);
  }

  if (/\b(debit|due|receivable|owes\s+us|lena\s+hai|dena\s+hai\s+customer\s+ne)\b/i.test(lower)) {
    openingBalanceType = 'due';
  } else if (/\b(credit|advance|payable|we\s+owe|jama)\b/i.test(lower)) {
    openingBalanceType = 'advance';
  }

  return { name, phone, address, openingBalancePkr, openingBalanceType };
}

export function extractExpenseFields(
  rawText: string,
  categories: Array<{ id: number; name: string }>,
  existing?: ExpenseWorkflowDraft
): { draft: ExpenseWorkflowDraft; unmatchedCategoryName: string | null } {
  const norm = normalizeSpokenText(rawText);
  const lower = norm.toLowerCase();

  let amountPkr = existing?.amountPkr ?? 0;
  const amtMatch = norm.match(/\b(\d+(?:\.\d+)?)\b/);
  if (amtMatch) {
    const v = parseFloat(amtMatch[1]);
    if (v > 0) amountPkr = v;
  }

  let method: 'cash' | 'bank' = existing?.method ?? 'cash';
  if (/\b(bank|online|transfer|cheque)\b/i.test(lower)) method = 'bank';
  else if (/\b(cash|naqad)\b/i.test(lower)) method = 'cash';

  // Match category against existing SQLite categories (Diesel -> Fuel if Diesel isn't its own category, or exact match)
  let categoryId = existing?.categoryId ?? null;
  let categoryName = existing?.categoryName ?? '';
  let unmatchedCategoryName: string | null = null;

  const spokenCatMatch = lower.match(/\b(diesel|petrol|fuel|electricity|bill|transport|rent|salary|repair|food|office|other)\b/i);
  if (spokenCatMatch) {
    const word = spokenCatMatch[1].toLowerCase();
    const direct = categories.find((c) => c.name.toLowerCase().includes(word));
    if (direct) {
      categoryId = direct.id;
      categoryName = direct.name;
    } else if (word === 'diesel' || word === 'petrol') {
      const fuelCat = categories.find((c) => c.name.toLowerCase() === 'fuel');
      if (fuelCat) {
        categoryId = fuelCat.id;
        categoryName = fuelCat.name;
      } else {
        unmatchedCategoryName = word;
      }
    } else {
      unmatchedCategoryName = word;
    }
  } else {
    for (const c of categories) {
      if (lower.includes(c.name.toLowerCase())) {
        categoryId = c.id;
        categoryName = c.name;
        break;
      }
    }
  }

  const description = existing?.description
    ? `${existing.description}; ${rawText}`
    : rawText.replace(/^(add|record|new)\s+(an\s+)?expense\s*(of|for)?\s*/i, '').trim() || categoryName || 'Expense';

  return {
    draft: {
      categoryId,
      categoryName,
      amountPkr,
      method,
      accountId: existing?.accountId ?? 1,
      description,
      expenseDate: existing?.expenseDate ?? new Date().toISOString().slice(0, 10),
    },
    unmatchedCategoryName,
  };
}

export function findMatchesForQuery(
  query: string,
  candidates: VoiceEntityCandidate[],
  mode: 'sale' | 'purchase' = 'sale'
): EntityMatchOption[] {
  return rankEntityCandidates(normalizeSpokenText(query), candidates, mode);
}
