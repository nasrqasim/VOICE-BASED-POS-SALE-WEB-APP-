import type {
  ConversationMessage,
  ConversationStep,
  ParsedVoiceCommand,
} from './types';

export interface VoiceDraftLineItem {
  itemId: number;
  name: string;
  unitName: string;
  quantity: number;
  ratePaisa: number;
}

export interface VoiceTransactionDraft {
  draftId: string;
  txType: 'sale' | 'purchase' | 'receipt';
  customerId: number | '';
  customerName: string;
  vendorId: number | '';
  vendorName: string;
  items: VoiceDraftLineItem[];
  discountPkr: number;
  freightPkr: number;
  rentPkr: number;
  dieselPkr: number;
  otherPkr: number;
  payMethod: 'cash' | 'credit' | 'bank' | 'partial';
  paidPkr: number;
  paidExplicitlySet: boolean;
  vehicleNo: string;
  driverName: string;
}

export interface ConversationStepResult {
  step: ConversationStep;
  draft: VoiceTransactionDraft;
  systemReply: string;
  shouldSaveNow: boolean;
  shouldReset: boolean;
  messages: ConversationMessage[];
}

export function createEmptyDraft(): VoiceTransactionDraft {
  return {
    draftId: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    txType: 'sale',
    customerId: '',
    customerName: '',
    vendorId: '',
    vendorName: '',
    items: [],
    discountPkr: 0,
    freightPkr: 0,
    rentPkr: 0,
    dieselPkr: 0,
    otherPkr: 0,
    payMethod: 'cash',
    paidPkr: 0,
    paidExplicitlySet: false,
    vehicleNo: '',
    driverName: '',
  };
}

export function computeDraftTotals(draft: VoiceTransactionDraft) {
  const subtotalPkr = draft.items.reduce(
    (sum, it) => sum + Math.round(it.quantity * (it.ratePaisa / 100)),
    0
  );
  const grandTotalPkr = Math.max(
    0,
    subtotalPkr -
      draft.discountPkr +
      draft.freightPkr +
      draft.rentPkr +
      draft.dieselPkr +
      draft.otherPkr
  );
  const receivedPkr = draft.paidExplicitlySet
    ? draft.paidPkr
    : draft.payMethod === 'credit'
      ? 0
      : grandTotalPkr;
  const duePkr = Math.max(0, grandTotalPkr - receivedPkr);
  return { subtotalPkr, grandTotalPkr, receivedPkr, duePkr };
}

function makeMsg(role: 'user' | 'system', text: string): ConversationMessage {
  return {
    id: `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    role,
    text,
    timestamp: new Date().toLocaleTimeString(),
  };
}

export function advanceConversation(
  currentStep: ConversationStep,
  currentDraft: VoiceTransactionDraft,
  parsed: ParsedVoiceCommand,
  rawText: string
): ConversationStepResult {
  const messages: ConversationMessage[] = [makeMsg('user', rawText)];
  let nextDraft: VoiceTransactionDraft = {
    ...currentDraft,
    items: currentDraft.items.map((it) => ({ ...it })),
  };
  let nextStep: ConversationStep = currentStep;
  let systemReply = '';
  let shouldSaveNow = false;
  let shouldReset = false;

  // 1. Handle cancellation / cart reset first
  if (parsed.intent === 'CANCEL_TRANSACTION' || parsed.intent === 'CLEAR_CURRENT_CART') {
    nextDraft = createEmptyDraft();
    nextStep = 'idle';
    shouldReset = true;
    systemReply = 'Transaction cancelled and cart cleared.';
    messages.push(makeMsg('system', systemReply));
    return { step: nextStep, draft: nextDraft, systemReply, shouldSaveNow, shouldReset, messages };
  }

  // 2. Handle explicit confirmation ONLY when currently at ask_confirm
  if (parsed.intent === 'CONFIRM_TRANSACTION') {
    if (currentStep === 'ask_confirm' && nextDraft.customerId && nextDraft.items.length > 0) {
      shouldSaveNow = true;
      systemReply = 'Confirmed. Saving transaction now.';
      messages.push(makeMsg('system', systemReply));
      return { step: 'completed', draft: nextDraft, systemReply, shouldSaveNow, shouldReset, messages };
    }
    systemReply = 'There is no complete sale ready to confirm yet. Please select a customer and item first.';
    messages.push(makeMsg('system', systemReply));
    return { step: currentStep, draft: nextDraft, systemReply, shouldSaveNow, shouldReset, messages };
  }

  // 3. Handle "Start a new sale"
  if (/^\s*(start\s+(a\s+)?new\s+sale|new\s+sale|nayi\s+sale|sale\s+shuru\s+karo)\s*$/i.test(rawText)) {
    nextDraft = createEmptyDraft();
    nextStep = 'ask_customer';
    systemReply = 'Started a new sale. Which customer?';
    messages.push(makeMsg('system', systemReply));
    return { step: nextStep, draft: nextDraft, systemReply, shouldSaveNow, shouldReset, messages };
  }

  // 4. Show total query
  if (parsed.intent === 'SHOW_TOTAL') {
    const { grandTotalPkr, receivedPkr, duePkr } = computeDraftTotals(nextDraft);
    systemReply = `Your total is PKR ${grandTotalPkr.toLocaleString()}, received PKR ${receivedPkr.toLocaleString()}, remaining balance PKR ${duePkr.toLocaleString()}.`;
    messages.push(makeMsg('system', systemReply));
    return { step: nextStep, draft: nextDraft, systemReply, shouldSaveNow, shouldReset, messages };
  }

  // 5. Apply any newly parsed fields to the draft
  if (parsed.transactionType === 'purchase') nextDraft.txType = 'purchase';
  if (parsed.transactionType === 'receipt') nextDraft.txType = 'receipt';

  if (parsed.customerMatch) {
    nextDraft.customerId = parsed.customerMatch.id;
    nextDraft.customerName = parsed.customerMatch.name;
  }
  if (parsed.vendorMatch) {
    nextDraft.vendorId = parsed.vendorMatch.id;
    nextDraft.vendorName = parsed.vendorMatch.name;
  }

  if (parsed.intent === 'REMOVE_ITEM' && parsed.itemMatch) {
    nextDraft.items = nextDraft.items.filter((it) => it.itemId !== parsed.itemMatch!.id);
  } else if (parsed.intent === 'SET_QUANTITY' && parsed.quantity && nextDraft.items.length > 0) {
    nextDraft.items[nextDraft.items.length - 1].quantity = parsed.quantity;
  } else if (parsed.intent === 'SET_UNIT_PRICE' && parsed.ratePaisa && nextDraft.items.length > 0) {
    nextDraft.items[nextDraft.items.length - 1].ratePaisa = parsed.ratePaisa;
  } else if (parsed.items.length > 0) {
    for (const pi of parsed.items) {
      if (pi.itemMatch) {
        const existingIdx = nextDraft.items.findIndex((x) => x.itemId === pi.itemMatch!.id);
        const ratePaisa = pi.ratePaisa ?? pi.itemMatch.ratePaisa ?? 0;
        const qty = pi.quantity ?? 1;
        if (existingIdx >= 0 && parsed.intent !== 'ADD_ITEM') {
          nextDraft.items[existingIdx] = {
            itemId: pi.itemMatch.id,
            name: pi.itemMatch.name,
            unitName: pi.unit || pi.itemMatch.unitName || 'Piece',
            quantity: qty,
            ratePaisa,
          };
        } else if (existingIdx >= 0) {
          nextDraft.items[existingIdx].quantity += qty;
          if (pi.ratePaisa) nextDraft.items[existingIdx].ratePaisa = pi.ratePaisa;
        } else {
          nextDraft.items.push({
            itemId: pi.itemMatch.id,
            name: pi.itemMatch.name,
            unitName: pi.unit || pi.itemMatch.unitName || 'Piece',
            quantity: qty,
            ratePaisa,
          });
        }
      } else if (currentStep === 'ask_rate' && pi.ratePaisa && nextDraft.items.length > 0) {
        nextDraft.items[nextDraft.items.length - 1].ratePaisa = pi.ratePaisa;
      }
    }
  }

  if (parsed.discountPaisa > 0) nextDraft.discountPkr = Math.round(parsed.discountPaisa / 100);
  if (parsed.freightPaisa > 0) nextDraft.freightPkr = Math.round(parsed.freightPaisa / 100);
  if (parsed.rentPaisa > 0) nextDraft.rentPkr = Math.round(parsed.rentPaisa / 100);
  if (parsed.dieselPaisa > 0) nextDraft.dieselPkr = Math.round(parsed.dieselPaisa / 100);
  if (parsed.otherExpensesPaisa > 0) nextDraft.otherPkr = Math.round(parsed.otherExpensesPaisa / 100);
  if (parsed.vehicleNo) nextDraft.vehicleNo = parsed.vehicleNo;
  if (parsed.driverName) nextDraft.driverName = parsed.driverName;

  if (parsed.paidPaisa !== null) {
    nextDraft.paidPkr = Math.round(parsed.paidPaisa / 100);
    nextDraft.paidExplicitlySet = true;
    nextDraft.payMethod = parsed.paymentMethod;
  } else if (parsed.paymentMethod === 'credit' || parsed.paymentMethod === 'bank') {
    nextDraft.payMethod = parsed.paymentMethod;
    if (parsed.paymentMethod === 'credit') {
      nextDraft.paidPkr = 0;
      nextDraft.paidExplicitlySet = true;
    }
  } else if (currentStep === 'ask_payment') {
    // User replied with a plain number like "50000" or "fifty thousand"
    const numMatch = parsed.normalizedText.match(/\b(\d+(?:\.\d+)?)\b/);
    if (numMatch) {
      nextDraft.paidPkr = Math.round(parseFloat(numMatch[1]));
      nextDraft.paidExplicitlySet = true;
    }
  }

  // Handle plain number reply when in ask_rate
  if (currentStep === 'ask_rate' && nextDraft.items.length > 0 && (!parsed.ratePaisa || parsed.ratePaisa === 0)) {
    const numMatch = parsed.normalizedText.match(/\b(\d+(?:\.\d+)?)\b/);
    if (numMatch) {
      nextDraft.items[nextDraft.items.length - 1].ratePaisa = Math.round(parseFloat(numMatch[1]) * 100);
    }
  }

  // 6. Determine next conversational prompt
  if (nextDraft.txType === 'sale' && !nextDraft.customerId) {
    nextStep = 'ask_customer';
    systemReply = 'Which customer?';
  } else if (nextDraft.items.length === 0) {
    nextStep = 'ask_item';
    systemReply = nextDraft.customerName
      ? `Customer ${nextDraft.customerName} selected. Which product and quantity?`
      : 'Which product and quantity?';
  } else if (nextDraft.items.some((it) => it.ratePaisa <= 0)) {
    nextStep = 'ask_rate';
    const missingRateItem = nextDraft.items.find((it) => it.ratePaisa <= 0)!;
    systemReply = `What is the rate per ${missingRateItem.unitName} for ${missingRateItem.name}?`;
  } else if (!nextDraft.paidExplicitlySet && currentStep !== 'ask_payment' && currentStep !== 'ask_confirm') {
    nextStep = 'ask_payment';
    const { grandTotalPkr } = computeDraftTotals(nextDraft);
    systemReply = `Total is PKR ${grandTotalPkr.toLocaleString()}. How much payment received (or say credit)?`;
  } else {
    nextStep = 'ask_confirm';
    const { grandTotalPkr, receivedPkr, duePkr } = computeDraftTotals(nextDraft);
    systemReply = `Sale total is PKR ${grandTotalPkr.toLocaleString()}, received PKR ${receivedPkr.toLocaleString()}, remaining balance PKR ${duePkr.toLocaleString()}. Should I save the sale?`;
  }

  messages.push(makeMsg('system', systemReply));
  return { step: nextStep, draft: nextDraft, systemReply, shouldSaveNow, shouldReset, messages };
}
