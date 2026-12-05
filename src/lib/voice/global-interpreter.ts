/**
 * Global Voice Command Interpreter, Wake-Word Detector, Multilingual Alias Registry,
 * Sequential Command Splitter, and Multi-Step Workflow Engine.
 * Runs 100% locally offline across every ERP module.
 */

import { normalizeDigits, replaceWordNumbers, rankEntityCandidates } from './parser';
import {
  normalizeMultilingualPronunciation,
  translateUrduCommandVocabulary,
} from './multilingual-normalizer';
import type { EntityMatchOption, VoiceEntityCandidate } from './types';

export type GlobalVoiceState =
  | 'initializing'
  | 'waiting_for_wake_word'
  | 'wake_word_detected'
  | 'active_conversation'
  | 'listening_for_command'
  | 'capturing_command'
  | 'processing_command'
  | 'assistant_speaking'
  | 'waiting_for_next_command'
  | 'navigating'
  | 'filling_form'
  | 'waiting_for_confirmation'
  | 'saving_transaction'
  | 'printing'
  | 'completed'
  | 'paused'
  | 'user_stopped'
  | 'disconnected'
  | 'recovering'
  | 'error'
  | 'disabled';

export type ActiveWorkflowKind =
  | 'none'
  | 'customer_create'
  | 'customer_edit'
  | 'customer_receipt'
  | 'vendor_create'
  | 'sale'
  | 'purchase'
  | 'expense'
  | 'transfer'
  | 'item_create'
  | 'stock_adjust'
  | 'discard_confirm'
  | 'clarify_entity';

export type QueuedActionStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'waiting_for_user'
  | 'cancelled';

export interface QueuedAction {
  id: string;
  rawClause: string;
  intent: string;
  requiredPage?: string;
  status: QueuedActionStatus;
  result?: string;
}

export interface CustomerCreateDraft {
  name: string;
  phone: string;
  cnic?: string;
  address: string;
  openingBalancePkr: number;
  openingBalanceType: 'due' | 'advance' | null;
  notes?: string;
}

export interface VendorCreateDraft {
  name: string;
  phone: string;
  cnic?: string;
  address: string;
  openingBalancePkr: number;
  openingBalanceType: 'payable' | 'advance' | null;
  notes?: string;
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

  const wakeRe =
    /^(?:hey\s+|ok(?:ay)?\s+|hi\s+|hello\s+)?(?:(?:system|sys\s*tem|sestem|cistem)\b|(?:سیستم|سسٹم)(?=\s|[,.:;!?-]|$))[\s,.:;!?-]*(.*)$/i;
  const m = cleaned.match(wakeRe);
  if (m) {
    return { detected: true, commandAfterWakeWord: (m[1] || '').trim() };
  }

  const midRe =
    /(?:^|\s)(?:(?:system|sys\s*tem)\b|(?:سیستم|سسٹم)(?=\s|[,.:;!?-]|$))[\s,.:;!?-]*(.*)$/i;
  const m2 = cleaned.match(midRe);
  if (m2) {
    return { detected: true, commandAfterWakeWord: (m2[1] || '').trim() };
  }

  return { detected: false, commandAfterWakeWord: cleaned };
}

export type GlobalControlAction =
  | 'STOP_PERMANENT'
  | 'PAUSE'
  | 'RESUME'
  | 'REPEAT'
  | 'CANCEL'
  | 'CLEAR_CONVERSATION'
  | 'REOPEN_FORM'
  | 'RESET_FORM'
  | 'GO_BACK'
  | 'OPEN_DASHBOARD'
  | 'HELP';

export function detectGlobalControl(rawText: string): GlobalControlAction | null {
  const lower = normalizeRomanUrduPhonetics(rawText).toLowerCase().replace(/[.,!?۔]/g, '').trim();
  if (!lower) return null;

  if (/^(turn\s+(?:off\s+)?voice(?:\s+assistant)?(?:\s+off)?|voice\s+off|disable\s+(?:voice(?:\s+assistant)?|assistant)|stop\s+listening(?:\s+permanently)?|mic\s+off|band\s+kar\s+do\s+voice)$/.test(lower)) {
    return 'STOP_PERMANENT';
  }
  if (/^(pause|pause\s+listening|ruko|thairo)$/.test(lower)) return 'PAUSE';
  if (/^(resume|resume\s+listening|continue|dobara\s+chalu|start\s+listening)$/.test(lower)) return 'RESUME';
  if (/^(repeat|repeat\s+last|dobara\s+bolo|kya\s+kaha)$/.test(lower)) return 'REPEAT';
  if (/^(clear\s+conversation|clear\s+history|reset\s+conversation)$/.test(lower)) return 'CLEAR_CONVERSATION';
  if (/^(back\s+to\s+form|form\s+dobara\s+kholo|reopen\s+form|continue\s+editing)$/.test(lower)) return 'REOPEN_FORM';
  if (/^(reset\s+form|form\s+reset\s+karo|clear\s+form)$/.test(lower)) return 'RESET_FORM';
  if (/^(cancel\s+current\s+task|cancel\s+task)$/.test(lower)) return 'CANCEL';
  if (/^(go\s+back|back|peeche\s+jao|pichlay\s+page\s+par\s+jao|wapas\s+jao|is\s+page\s+se\s+bahar\s+jao)$/.test(lower)) return 'GO_BACK';
  if (/^(?:(?:open|go\s+to|return\s+to)\s+(?:the\s+)?dashboard|dashboard(?:\s+par\s+(?:wapas\s+)?jao|\s+kholo)?|home)$/.test(lower)) {
    return 'OPEN_DASHBOARD';
  }
  if (/^(help|commands|kya\s+kar\s+sakte\s+ho)$/.test(lower)) return 'HELP';
  return null;
}

/**
 * Normalizes common offline ASR phonetic spellings in Roman Urdu & mixed speech
 * BEFORE splitting sequential clauses or matching intents.
 * Never alters proper names unless matching known Roman Urdu connector/UI terms.
 */
export function normalizeRomanUrduPhonetics(rawText: string): string {
  const pre = translateUrduCommandVocabulary(normalizeMultilingualPronunciation(rawText));
  return pre
    .replace(/\b(?:gskonam|gskonaam|jiskanaam|jis\s+ka\s+naam|jiska\s+nam)\b/gi, 'jiska naam')
    .replace(/\b(?:of|up)\s+(?=(?:neeche|niche|doosra|dusra|confirm|save|balance)\b)/gi, 'ab ')
    .replace(/\b(?:neche|niche)\b/gi, 'neeche')
    .replace(/\b(?:dusra|doosri)\b/gi, 'doosra')
    .replace(/\b(?:ooper|upper)\s+scroll\b/gi, 'upar scroll')
    .replace(/\bper\s+(?=(?:jao|chalo|click)\b)/gi, 'par ')
    .replace(/\bpr\s+(?=(?:jao|chalo|click)\b)/gi, 'par ')
    .replace(/\bor\s+(?=(?:vendors?|customers?|sales?|purchases?|expenses?|inventory|reports?|dashboard|open|go|add|create|click|save)\b)/gi, 'aur ')
    .replace(/\s+/g, ' ')
    .trim();
}

export type FieldNavigationAction = 'skip' | 'previous_field' | 'explain_field' | 'explain_balance';

export function detectFieldNavigationCommand(rawText: string): FieldNavigationAction | null {
  const norm = normalizeRomanUrduPhonetics(rawText).toLowerCase().replace(/[.,!?۔]/g, '').trim();
  if (/^(skip|skip\s+(?:this|this\s+field|it)|next|next\s+field|agla\s+field|chhod\s+do|nahi\s+hai)$/.test(norm)) {
    return 'skip';
  }
  if (/^(previous|previous\s+field|prev|pichla\s+field|pichlay\s+field|back\s+field)$/.test(norm)) {
    return 'previous_field';
  }
  if (/\b(explain\s+(?:opening\s+)?balance|ab\s+balance\s+explain\s+karo|balance\s+samjhao|debit\s+(?:aur|and)\s+credit\s+samjhao|debit\s+credit\s+explain)\b/.test(norm)) {
    return 'explain_balance';
  }
  if (/\b(explain\s+(?:this\s+)?field|what\s+is\s+this\s+field|ye\s+field\s+kya\s+hai|is\s+field\s+ko\s+samjhao)\b/.test(norm)) {
    return 'explain_field';
  }
  return null;
}

export function detectScrollCommand(rawText: string): 'down' | 'up' | 'top' | 'bottom' | null {
  const norm = normalizeRomanUrduPhonetics(rawText).toLowerCase();
  if (/\b(scroll\s+down|neeche\s+scroll|scroll\s+neeche|scroll\s+to\s+bottom|neeche\s+jao)\b/.test(norm)) return 'down';
  if (/\b(scroll\s+up|upar\s+scroll|scroll\s+upar|upar\s+jao)\b/.test(norm)) return 'up';
  if (/\b(scroll\s+to\s+top|top\s+par\s+jao)\b/.test(norm)) return 'top';
  return null;
}

export function detectFormReviewCommand(rawText: string): boolean {
  const norm = normalizeRomanUrduPhonetics(rawText).toLowerCase();
  return /\b(form\s+(?:check|review)\s+karo|check\s+(?:the\s+)?form|review\s+(?:the\s+)?(?:complete\s+)?(?:customer|vendor|sale|purchase|expense|item|staff)?\s*(?:form|information)|form\s+dikhao)\b/.test(
    norm
  );
}

export function isExplicitConfirmation(rawText: string): boolean {
  const lower = normalizeRomanUrduPhonetics(rawText).toLowerCase().replace(/[.,!?۔]/g, '').trim();
  return /^(confirm|yes|yes\s+save|yes\s+save\s+it|yes\s+confirm|yes\s+confirm\s+and\s+save|confirm\s+and\s+save|ab\s+confirm\s+and\s+save\s+kar\s+do|confirm\s+and\s+save\s+kar\s+do|confirm\s+and\s+save\s+this\s+(?:customer|vendor|sale|purchase|expense)|save\s+it|save\s+this|save\s+kar\s+do|yes\s+discard|discard|discard\s+it|save|confirm\s+sale|confirm\s+purchase|confirm\s+saving|save\s+this\s+transaction|haan|ji\s+haan|haan\s+save|confirm\s+karo|save\s+karo|accept|keep\s+this\s+number|محفوظ\s+کریں)$/.test(
    lower
  );
}

export function isExplicitRejection(rawText: string): boolean {
  const lower = rawText.toLowerCase().replace(/[.,!?۔]/g, '').trim();
  return /^(no|no\s+cancel|no\s+keep\s+it|cancel|cancel\s+it|keep\s+it|nahi|nahin|mat\s+karo|abort)$/.test(lower);
}

/**
 * Splits a multi-step spoken instruction into sequential executable clauses
 * without breaking field lists (like "name Nasr, phone 03001234567, address Hub").
 */
const CLAUSE_START_VERBS =
  /^(?:and\s+)?(?:then\s+)?(?:now\s+)?(?:phir\s+)?(?:aur\s+)?(?:open\b|go\s+to\b|return\s+to\b|navigate\b|click\b|press\b|tap\b|create\b|add\b|make\b|start\b|enter\b|set\b|put\b|save\b|confirm\b|cancel\b|discard\b|close\b|print\b|purchase\b|sell\b|receive\b|show\b|find\b|search\b|filter\b|export\b|clear\b|repeat\b|pause\b|resume\b|prepare\b|customer\s+save\b|vendor\s+save\b|expense\s+save\b|is\s+form\b|customers?\s+(?:page|kholo)|vendors?\s+(?:page|wale|kholo)|sales?\s+(?:page|kholo)|purchases?\s+(?:page|kholo)|expenses?\s+(?:page|wale|kholo)|dashboard\b)/i;

export function splitSequentialCommands(rawText: string): string[] {
  const trimmed = normalizeRomanUrduPhonetics(rawText);
  if (!trimmed) return [];

  // Keep compound authorization phrases ("confirm and save" / "save and confirm") atomic
  const protectedText = trimmed
    .replace(/\bconfirm\s+and\s+save\b/gi, '__CONFIRM_AND_SAVE__')
    .replace(/\bsave\s+and\s+confirm\b/gi, '__SAVE_AND_CONFIRM__');

  // First split explicit strong sequence boundaries without matching inside words like "address"
  const roughParts = protectedText
    .split(/\s*(?:\band\s+then\b|\baur\s+phir\b|\bthen\b|\bphir\b|;)\s*|(?:\s*,\s*|\s+\band\b\s+|\s+\baur\b\s+)(?=(?:open\b|go\s+to\b|return\s+to\b|click\b|press\b|create\b|add\b|make\b|save\b|confirm\b|__CONFIRM_AND_SAVE__|__SAVE_AND_CONFIRM__|cancel\b|discard\b|close\b|print\b|purchase\b|sell\b|receive\b|show\b|find\b|search\b|enter\s+(?:the\s+)?(?:name|phone|address)\b|prepare\b|now\s+|ab\s+|scroll\b|neeche\s+scroll\b|upar\s+scroll\b|customer\s+save\b|vendor\s+save\b|customers?\s+page\b|vendors?\s+page\b|sales?\s+page\b|expense\s+page\b|dashboard\b))/i)
    .map((s) =>
      s
        .replace(/__CONFIRM_AND_SAVE__/g, 'confirm and save')
        .replace(/__SAVE_AND_CONFIRM__/g, 'save and confirm')
        .trim()
    )
    .filter(Boolean);

  if (roughParts.length <= 1) return [trimmed];

  // Re-attach accidental splits that don't actually start a new action
  const merged: string[] = [];
  for (const part of roughParts) {
    if (merged.length === 0) {
      merged.push(part);
    } else if (CLAUSE_START_VERBS.test(part)) {
      merged.push(part);
    } else {
      merged[merged.length - 1] = `${merged[merged.length - 1]}, ${part}`;
    }
  }
  return merged;
}

export interface PageRouteDefinition {
  path: string;
  label: string;
  permission?: string;
  availableActions: string[];
  patterns: RegExp[];
}

export const ROUTE_REGISTRY: PageRouteDefinition[] = [
  {
    path: '/dashboard',
    label: 'Dashboard',
    availableActions: ['view KPIs', 'open any module', 'print summary'],
    patterns: [
      /\b(open|go\s+to|return\s+to|show)\s+(the\s+)?dashboard\b/i,
      /\bdashboard\s+(?:par\s+(?:wapas\s+)?jao|kholo)\b/i,
    ],
  },
  {
    path: '/customers/ledgers',
    label: 'Customer Ledgers',
    permission: 'customers.view',
    availableActions: ['view customer balances', 'filter unpaid dues', 'open individual ledger'],
    patterns: [
      /\b(customer\s+ledgers?|unpaid\s+customer\s+balances?|receivables?)\b/i,
      /\bcustomer\s+khata\s+(?:kholo|page)\b/i,
    ],
  },
  {
    path: '/customers',
    label: 'Customers',
    permission: 'customers.view',
    availableActions: ['Add New Customer', 'search customers', 'open customer ledger', 'archive customer'],
    patterns: [
      /\b(open|go\s+to|show)\s+(the\s+)?customers?(\s+page)?\b/i,
      /\bcustomers?\s+(?:wala\s+|wale\s+)?(?:page\s+)?(?:par\s+jao|kholo)\b/i,
      /\bcustomers?\s+open\s+karo\b/i,
    ],
  },
  {
    path: '/vendors/ledgers',
    label: 'Vendor Ledgers',
    permission: 'vendors.view',
    availableActions: ['view vendor payables', 'open vendor ledger'],
    patterns: [/\b(vendor\s+ledgers?|supplier\s+ledgers?|payables?)\b/i],
  },
  {
    path: '/vendors',
    label: 'Vendors',
    permission: 'vendors.view',
    availableActions: ['Add New Vendor', 'search vendors', 'open vendor ledger'],
    patterns: [
      /\b(open|go\s+to|show)\s+(the\s+)?(vendors?|suppliers?)(\s+page)?\b/i,
      /\b(vendors?|suppliers?)\s+(?:wala\s+|wale\s+)?(?:page\s+)?(?:par\s+jao|kholo|open\s+karo)\b/i,
    ],
  },
  {
    path: '/voice-pos',
    label: 'Voice POS',
    permission: 'sales.create',
    availableActions: ['dictate sale', 'confirm sale', 'print thermal receipt'],
    patterns: [/\b(open|go\s+to)\s+(the\s+)?voice\s+pos\b/i],
  },
  {
    path: '/pos',
    label: 'Manual POS',
    permission: 'sales.create',
    availableActions: ['select customer', 'add items', 'split payment', 'complete sale'],
    patterns: [/\b(open|go\s+to)\s+(the\s+)?(manual\s+)?pos(\s+page)?\b/i],
  },
  {
    path: '/sales',
    label: 'Sales',
    permission: 'sales.view',
    availableActions: ['search invoices', 'open invoice', 'filter today sales', 'export sales'],
    patterns: [
      /\b(open|go\s+to|show)\s+(the\s+)?sales(\s+invoices?|\s+history|\s+page)?\b/i,
      /\bsales?\s+(?:wala\s+|wale\s+)?(?:page\s+)?(?:par\s+jao|kholo|open\s+karo)\b/i,
    ],
  },
  {
    path: '/purchases/new',
    label: 'New Purchase',
    permission: 'purchases.create',
    availableActions: ['select vendor', 'add purchase items', 'save purchase'],
    patterns: [/\b(open|go\s+to)\s+new\s+purchase\b/i],
  },
  {
    path: '/purchases',
    label: 'Purchases',
    permission: 'purchases.view',
    availableActions: ['new purchase', 'search purchases', 'open purchase invoice'],
    patterns: [
      /\b(open|go\s+to|show)\s+(the\s+)?purchases?(\s+page)?\b/i,
      /\bpurchases?\s+(?:wala\s+|wale\s+)?(?:page\s+)?(?:par\s+jao|kholo|open\s+karo)\b/i,
      /\blast\s+ten\s+purchases\b/i,
    ],
  },
  {
    path: '/finance/cash-receipts',
    label: 'Cash Receipts',
    permission: 'finance.manage',
    availableActions: ['record cash receipt', 'print receipt'],
    patterns: [/\b(open|go\s+to)\s+(the\s+)?(cash\s+receipts?|receipts?)\b/i],
  },
  {
    path: '/finance/cash-payments',
    label: 'Cash Payments',
    permission: 'finance.manage',
    availableActions: ['record cash payment'],
    patterns: [/\b(open|go\s+to)\s+(the\s+)?(cash\s+payments?|payments?)\b/i],
  },
  {
    path: '/finance/bank-receipts',
    label: 'Bank Receipts',
    permission: 'finance.manage',
    availableActions: ['record bank receipt'],
    patterns: [/\b(open|go\s+to)\s+(the\s+)?bank\s+receipts?\b/i],
  },
  {
    path: '/finance/bank-payments',
    label: 'Bank Payments',
    permission: 'finance.manage',
    availableActions: ['record bank payment'],
    patterns: [/\b(open|go\s+to)\s+(the\s+)?bank\s+payments?\b/i],
  },
  {
    path: '/finance/cash',
    label: 'Cash & Bank',
    permission: 'finance.manage',
    availableActions: ['view cash balance', 'view cash ledger', 'print cash book'],
    patterns: [
      /\b(open|go\s+to)\s+(the\s+)?(cash\s+and\s+bank|cash\s+book|cash\s+management|cash\s+ledger)\b/i,
      /\bcash\s+(?:book|page)\s+(?:par\s+jao|kholo)\b/i,
    ],
  },
  {
    path: '/finance/banks',
    label: 'Bank Management',
    permission: 'finance.manage',
    availableActions: ['view bank balances', 'add bank account'],
    patterns: [/\b(open|go\s+to)\s+(the\s+)?(bank\s+ledger|bank\s+management|banks?)\b/i],
  },
  {
    path: '/finance/transfers',
    label: 'Bank Transfers',
    permission: 'finance.manage',
    availableActions: ['transfer cash to bank', 'withdraw bank to cash'],
    patterns: [/\b(open|go\s+to)\s+(the\s+)?(bank\s+)?transfers?\b/i],
  },
  {
    path: '/finance/expenses',
    label: 'Expenses',
    permission: 'finance.manage',
    availableActions: ['record expense', 'filter expenses', 'print expense report'],
    patterns: [
      /\b(open|go\s+to|show)\s+(the\s+)?expenses?(\s+page)?\b/i,
      /\bexpenses?\s+(?:wala\s+|wale\s+)?(?:page\s+)?(?:par\s+jao|kholo|open\s+karo)\b/i,
    ],
  },
  {
    path: '/items?lowStock=1',
    label: 'Low Stock Items',
    permission: 'inventory.view',
    availableActions: ['view low stock', 'adjust stock'],
    patterns: [/\b(low[\s-]stock\s+(products?|items?)|zero\s+stock)\b/i],
  },
  {
    path: '/stock/adjustments',
    label: 'Stock Adjustments',
    permission: 'inventory.manage',
    availableActions: ['increase stock', 'decrease stock'],
    patterns: [/\b(open|go\s+to)\s+(the\s+)?stock\s+adjustments?\b/i],
  },
  {
    path: '/items/categories',
    label: 'Item Categories',
    permission: 'inventory.view',
    availableActions: ['view categories', 'add category'],
    patterns: [/\b(open|go\s+to)\s+(the\s+)?categories\b/i],
  },
  {
    path: '/items',
    label: 'Inventory & Products',
    permission: 'inventory.view',
    availableActions: ['Add Item', 'edit aliases', 'search products', 'view stock ledger'],
    patterns: [
      /\b(open|go\s+to|show)\s+(the\s+)?(inventory|items?|products?)(\s+page)?\b/i,
      /\b(inventory|items?|products?)\s+(?:wala\s+|wale\s+)?(?:page\s+)?(?:par\s+jao|kholo|open\s+karo)\b/i,
    ],
  },
  {
    path: '/stock',
    label: 'Stock Ledger',
    permission: 'inventory.view',
    availableActions: ['view stock valuation', 'view stock movements'],
    patterns: [/\b(open|go\s+to|show)\s+(the\s+)?(stock\s+ledger|stock\s+report|inventory\s+valuation|product\s+movement)\b/i],
  },
  {
    path: '/staff/attendance',
    label: 'Staff Attendance',
    permission: 'staff.manage',
    availableActions: ['mark attendance'],
    patterns: [/\b(open|go\s+to)\s+(the\s+)?attendance\b/i],
  },
  {
    path: '/staff/payroll',
    label: 'Staff Payroll',
    permission: 'staff.manage',
    availableActions: ['generate payroll', 'pay salary'],
    patterns: [/\b(open|go\s+to)\s+(the\s+)?(payroll|salary|salaries)\b/i],
  },
  {
    path: '/staff',
    label: 'Staff Management',
    permission: 'staff.manage',
    availableActions: ['add staff', 'manage staff'],
    patterns: [/\b(open|go\s+to)\s+(the\s+)?staff\b/i],
  },
  {
    path: '/reports',
    label: 'Reports',
    permission: 'reports.view',
    availableActions: ['P&L', 'Sales Report', 'Purchase Report', 'Stock Report', 'Print', 'Export Excel'],
    patterns: [
      /\b(open|go\s+to|show)\s+(the\s+)?reports?(\s+page)?\b/i,
      /\baaj\s+ki\s+report\b|\breports?\s+(?:par\s+jao|kholo)\b/i,
    ],
  },
  {
    path: '/backup',
    label: 'Backup & Restore',
    permission: 'settings.manage',
    availableActions: ['create backup', 'download backup'],
    patterns: [/\b(open|go\s+to)\s+(the\s+)?(backup\s+and\s+restore|backup|restore)\b/i],
  },
  {
    path: '/settings',
    label: 'Settings',
    permission: 'settings.manage',
    availableActions: ['update company settings', 'manage users'],
    patterns: [
      /\b(open|go\s+to)\s+(the\s+)?(settings?|user\s+management|users)\b/i,
    ],
  },
  {
    path: '/audit',
    label: 'Audit Logs',
    permission: 'settings.manage',
    availableActions: ['view audit trail'],
    patterns: [/\b(open|go\s+to|show)\s+(the\s+)?audit(\s+logs?)?\b/i],
  },
];

export interface NavigationRouteMatch {
  path: string;
  label: string;
  permission?: string;
}

export function matchDirectNavigation(rawText: string): NavigationRouteMatch | null {
  for (const r of ROUTE_REGISTRY) {
    if (r.patterns.some((p) => p.test(rawText))) {
      return { path: r.path, label: r.label, permission: r.permission };
    }
  }
  return null;
}

export function normalizeSpokenText(rawText: string): string {
  return replaceWordNumbers(normalizeDigits(rawText)).trim();
}

export interface ExtractedPhoneResult {
  phone: string;
  digitsCount: number;
  isComplete: boolean;
}

export function extractPhoneDetailed(text: string): ExtractedPhoneResult {
  // Exclude 13-digit CNIC patterns before matching phone numbers
  const withoutCnic = text.replace(/\b\d{5}[-\s]?\d{7}[-\s]?\d\b/g, ' ');
  const digitsOnly = withoutCnic.replace(/[^0-9+]/g, '');

  const fullMob = digitsOnly.match(/(?:\+?92|0)?(3\d{9})/);
  if (fullMob) {
    const p = '0' + fullMob[1];
    return { phone: p, digitsCount: p.length, isComplete: true };
  }

  // Pakistani landline e.g. 02134567890 (10-11 digits) or partial spoken mobile (7-10 digits, e.g., 031234567)
  const partialOrLandline = digitsOnly.match(/(0(?:2\d|3\d|4\d|5\d|6\d|7\d|8\d|9\d)\d{5,8})/);
  if (partialOrLandline) {
    const p = partialOrLandline[1];
    return { phone: p, digitsCount: p.length, isComplete: p.length >= 10 };
  }

  // Fallback: any 7-11 standalone digits when user explicitly answers phone prompt
  const genericDigits = digitsOnly.match(/(\d{7,12})/);
  if (genericDigits) {
    const p = genericDigits[1];
    return { phone: p, digitsCount: p.length, isComplete: p.length >= 10 };
  }

  return { phone: '', digitsCount: 0, isComplete: false };
}

export function extractPhonePK(text: string): string {
  const res = extractPhoneDetailed(text);
  return res.isComplete ? res.phone : '';
}

export function extractCnicPK(text: string): string {
  const digits = text.replace(/[^\d]/g, '');
  const m = digits.match(/\b(\d{5})(\d{7})(\d{1})\b/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return '';
}

export function extractCustomerFields(rawText: string, existing?: CustomerCreateDraft): CustomerCreateDraft {
  const norm = normalizeSpokenText(normalizeRomanUrduPhonetics(rawText));
  const lower = norm.toLowerCase();

  let name = existing?.name || '';
  let phone = existing?.phone || '';
  let cnic = existing?.cnic || '';
  let address = existing?.address || '';
  let openingBalancePkr = existing?.openingBalancePkr ?? 0;
  let openingBalanceType = existing?.openingBalanceType ?? null;
  let notes = existing?.notes || '';

  const detectedPhone = extractPhonePK(norm);
  if (detectedPhone) phone = detectedPhone;

  const detectedCnic = extractCnicPK(norm);
  if (detectedCnic) cnic = detectedCnic;

  // Handle "phone/cnic/email/address/notes nahi hai" explicitly without modifying name
  if (/\b(?:email|phone|cnic|address|notes?)\s+(?:nahi\s+hai|nahin\s+hai|not\s+available|none)\b/i.test(lower)) {
    return { name, phone, cnic, address, openingBalancePkr, openingBalanceType, notes };
  }

  // Name extraction:
  // Supports: "name Ibrahim", "Enter the customer name as Nasr", "Name mein Ibrahim likho", "Customer ka naam ابراہیم likho", "jiska naam Nasr hoga"
  const namePatterns = [
    /(?:jiska\s+naam|customer\s+named|customer\s+name\s+(?:is|as)|customer\s+name|vendor\s+named|vendor\s+name\s+(?:is|as)|vendor\s+name|ka\s+naam|name\s+mein|naam\s+mein|named|name\s+is|name\s+as|name|naam)\s+([A-Za-z\u0600-\u06FF-]+(?:\s+[A-Za-z\u0600-\u06FF-]+){0,2}?)(?=\s*(?:,|phone|contact|number|cnic|address|opening|debit|credit|balance|notes?|hoga|hai|aur|rakho|enter|likho|karo|save|$))/i,
  ];
  let matchedName = '';
  for (const re of namePatterns) {
    const m = norm.match(re);
    if (m && m[1]) {
      matchedName = m[1].trim();
      break;
    }
  }
  if (matchedName) {
    name = matchedName.replace(/\b(is|as|hai|hoga|rakho|enter|likho|karo)\b$/i, '').trim();
  } else if (!name) {
    const strippedForLead = norm
      .replace(
        /^\s*(?:ek\s+)?(?:naya\s+)?(?:create|add|new|open|make)\s+(?:a\s+|an\s+|another\s+|new\s+)?(?:customer|vendor|supplier)\b[\s,]*/i,
        ''
      )
      .trim();
    const leadMatch = strippedForLead.match(
      /^([A-Za-z\u0600-\u06FF-]+(?:\s+[A-Za-z\u0600-\u06FF-]+){0,2}?)(?=\s*(?:,|\bphone\b|\bcontact\b|\bnumber\b|\bcnic\b|\baddress\b|\bopening\b|\blikho\b|$))/i
    );
    const candidate = leadMatch?.[1]?.trim() || '';
    const ignoreWords =
      /^(create|new|another|doosra|customer|vendor|supplier|add|make|open|enter|his|her|the|a|an|yes|no|save|confirm|cancel|debit|credit|due|advance|zero|none|phone|contact|cnic|address|email|notes?|ek|naya|skip|next|previous|accept)$/i;
    if (candidate && !ignoreWords.test(candidate) && !/\b(?:customer|vendor|supplier|opening|balance|debit|credit|scroll)\b/i.test(candidate) && !/^\d+$/.test(candidate)) {
      name = candidate;
    }
  }

  // Address extraction ("address Hub", "Address Hub likho", "address Hub hai")
  const addrMatch = norm.match(
    /\baddress\s+(?:is\s+|as\s+|mein\s+)?([A-Za-z0-9\u0600-\u06FF\s#-]+?)(?=\s*(?:,|phone|contact|cnic|opening|debit|credit|balance|notes?|hai|aur|enter|likho|karo|$))/i
  );
  if (addrMatch && addrMatch[1]) {
    address = addrMatch[1].trim();
  }

  // Notes extraction (handles prefix verb style "Note mein likho ke X" AND suffix/direct style "Notes mein X likho" / "notes X")
  const notesPrefixStyle = norm.match(
    /\bnotes?\s*(?:mein|me|in)?\s*(?:ye\s+)?(?:likho|write\s+karo|write|enter\s+karo|add\s+karo|likh\s+do)?\s*(?:ke|ki|that|:|-)\s*(.+)$/i
  );
  const notesSuffixStyle = norm.match(
    /\bnotes?(?:\s*:\s*|\s+(?:(?:is|are|mein)\s+)?)(?!likho\b|write\b|enter\b|mein\b|is\b|are\b)([A-Za-z0-9\u0600-\u06FF][A-Za-z0-9\u0600-\u06FF\s.,#-]*?)(?=\s*(?:likho|enter|karo|save|$))/i
  );
  if (notesPrefixStyle?.[1]?.trim()) {
    notes = notesPrefixStyle[1].replace(/[۔.]+$/g, '').trim();
  } else if (notesSuffixStyle?.[1]?.trim()) {
    notes = notesSuffixStyle[1].trim();
  }

  // Opening balance + accounting direction
  if (/\bzero\s+(?:opening\s+)?balance\b|\bno\s+opening\s+balance\b/i.test(lower)) {
    openingBalancePkr = 0;
    openingBalanceType = 'due';
  } else {
    const balMatch = norm.match(
      /(?:opening\s+(?:debit|credit|due|advance)?\s*balance|balance|debit|credit)\s*(?:is|of|mein|:|=)?\s*(\d+(?:\.\d+)?)/i
    );
    const balMatch2 = norm.match(
      /(\d+(?:\.\d+)?)\s*(?:rs|pkr|rupees|rupay)?\s*(?:opening\s+)?(?:debit|credit|due|advance)\b/i
    );
    if (balMatch) openingBalancePkr = parseFloat(balMatch[1]);
    else if (balMatch2) openingBalancePkr = parseFloat(balMatch2[1]);
  }

  // Support "Credit ki jagah debit select karo" cleanly by evaluating explicit replacement target first
  const replaceDirM = lower.match(/\b(?:ki\s+jagah|instead\s+of|change\s+to|select)\s+(debit|credit|due|advance|payable|udhaar|jama)\b/i);
  if (replaceDirM) {
    const target = replaceDirM[1].toLowerCase();
    openingBalanceType = target === 'credit' || target === 'advance' || target === 'jama' ? 'advance' : 'due';
  } else if (/\b(debit|due|receivable|udhaar|owes\s+us|lena\s+hai)\b/i.test(lower)) {
    openingBalanceType = 'due';
  } else if (/\b(credit|advance|payable|we\s+owe|jama)\b/i.test(lower)) {
    openingBalanceType = 'advance';
  }

  return { name, phone, cnic, address, openingBalancePkr, openingBalanceType, notes };
}

export function extractVendorFields(rawText: string, existing?: VendorCreateDraft): VendorCreateDraft {
  const custLike = extractCustomerFields(
    rawText,
    existing
      ? {
          name: existing.name,
          phone: existing.phone,
          cnic: existing.cnic,
          address: existing.address,
          openingBalancePkr: existing.openingBalancePkr,
          openingBalanceType: existing.openingBalanceType === 'payable' ? 'due' : existing.openingBalanceType,
          notes: existing.notes,
        }
      : undefined
  );
  return {
    name: custLike.name,
    phone: custLike.phone,
    cnic: custLike.cnic,
    address: custLike.address,
    openingBalancePkr: custLike.openingBalancePkr,
    openingBalanceType: custLike.openingBalanceType === 'due' ? 'payable' : custLike.openingBalanceType,
    notes: custLike.notes,
  };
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
