'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { OfflineAudioVadRecorder } from '@/lib/voice/offline-recorder';
import {
  type ActiveWorkflowKind,
  type CustomerCreateDraft,
  type ExpenseWorkflowDraft,
  type GlobalVoiceState,
  type PurchaseWorkflowDraft,
  type ReceiptDraft,
  type SaleWorkflowDraft,
  type StockAdjustDraft,
  type TransferWorkflowDraft,
  type ItemWorkflowDraft,
  detectGlobalControl,
  detectWakeWord,
  extractCustomerFields,
  extractExpenseFields,
  findMatchesForQuery,
  isExplicitConfirmation,
  isExplicitRejection,
  matchDirectNavigation,
  normalizeSpokenText,
} from '@/lib/voice/global-interpreter';
import { parseVoiceCommand } from '@/lib/voice/parser';
import { SpeechSynthesisService } from '@/lib/voice/recognition';
import type { EntityMatchOption, VoiceEntityCandidate } from '@/lib/voice/types';
import { formatPKR, toMilliQty, toPaisa, todayISO } from '@/lib/utils/money';

const PREF_STORAGE_KEY = 'erp_global_voice_pref_v1';

interface VoicePrefs {
  enabled: boolean;
  ttsEnabled: boolean;
  language: 'en' | 'ur' | 'auto';
}

interface RefCatalog {
  customers: VoiceEntityCandidate[];
  vendors: VoiceEntityCandidate[];
  items: VoiceEntityCandidate[];
  expenseCategories: Array<{ id: number; name: string }>;
  cashAccounts: Array<{ id: number; name: string }>;
  bankAccounts: Array<{ id: number; bank_name: string }>;
}

export interface AssistantLogEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  time: string;
}

export interface VoiceAssistantContextValue {
  enabled: boolean;
  ttsEnabled: boolean;
  language: 'en' | 'ur' | 'auto';
  state: GlobalVoiceState;
  micRunning: boolean;
  micLevel: number;
  isSpeakingAudio: boolean;
  transcript: string;
  interpretedCommand: string;
  currentPage: string;
  currentAction: string;
  missingInfo: string;
  assistantReply: string;
  errorMessage: string | null;
  activeWorkflow: ActiveWorkflowKind;
  clarifyOptions: Array<{ label: string; onPick: () => void }>;
  pendingPreview: { title: string; lines: Array<{ label: string; value: string }> } | null;
  engineStatus: { available: boolean; modelName: string | null; modelSizeMB: number | null; serverRunning: boolean; cpuModel?: string } | null;
  history: AssistantLogEntry[];
  enableVoice: () => Promise<void>;
  disableVoice: () => void;
  pauseListening: () => void;
  resumeListening: () => Promise<void>;
  repeatLastResponse: () => void;
  clearTranscript: () => void;
  setLanguage: (lang: 'en' | 'ur' | 'auto') => void;
  setTtsEnabled: (on: boolean) => void;
  submitCommand: (text: string, bypassWakeWord?: boolean) => Promise<void>;
  confirmPending: () => Promise<void>;
  cancelPending: () => void;
}

const VoiceAssistantContext = createContext<VoiceAssistantContextValue | null>(null);

export function useVoiceAssistant() {
  const ctx = useContext(VoiceAssistantContext);
  if (!ctx) throw new Error('useVoiceAssistant must be used inside VoiceAssistantProvider');
  return ctx;
}

export function VoiceAssistantProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();

  const [prefs, setPrefs] = useState<VoicePrefs>({ enabled: true, ttsEnabled: true, language: 'en' });
  const [state, setState] = useState<GlobalVoiceState>('initializing');
  const [micRunning, setMicRunning] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [isSpeakingAudio, setIsSpeakingAudio] = useState(false);

  const [transcript, setTranscript] = useState('');
  const [interpretedCommand, setInterpretedCommand] = useState('');
  const [currentAction, setCurrentAction] = useState('Initializing local voice engine…');
  const [missingInfo, setMissingInfo] = useState('');
  const [assistantReply, setAssistantReply] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [history, setHistory] = useState<AssistantLogEntry[]>([]);
  const [engineStatus, setEngineStatus] = useState<VoiceAssistantContextValue['engineStatus']>(null);

  const [activeWorkflow, setActiveWorkflow] = useState<ActiveWorkflowKind>('none');
  const [pendingPreview, setPendingPreview] = useState<VoiceAssistantContextValue['pendingPreview']>(null);
  const [clarifyOptions, setClarifyOptions] = useState<Array<{ label: string; onPick: () => void }>>([]);

  // Workflow draft refs so async speech callbacks always read latest state
  const stateRef = useRef<GlobalVoiceState>(state);
  const workflowRef = useRef<ActiveWorkflowKind>('none');
  const catalogRef = useRef<RefCatalog>({
    customers: [],
    vendors: [],
    items: [],
    expenseCategories: [],
    cashAccounts: [{ id: 1, name: 'Main Cash Drawer' }],
    bankAccounts: [],
  });
  const customerDraftRef = useRef<CustomerCreateDraft | null>(null);
  const customerEditTargetRef = useRef<{ id: number; name: string; oldPhone: string; oldAddress: string } | null>(null);
  const receiptDraftRef = useRef<ReceiptDraft | null>(null);
  const saleDraftRef = useRef<SaleWorkflowDraft | null>(null);
  const purchaseDraftRef = useRef<PurchaseWorkflowDraft | null>(null);
  const expenseDraftRef = useRef<ExpenseWorkflowDraft | null>(null);
  const transferDraftRef = useRef<TransferWorkflowDraft | null>(null);
  const itemDraftRef = useRef<ItemWorkflowDraft | null>(null);
  const stockDraftRef = useRef<StockAdjustDraft | null>(null);
  const lastReplyRef = useRef<string>('');
  const committedKeysRef = useRef<Set<string>>(new Set());
  const inFlightSaveRef = useRef(false);
  const prefsRef = useRef<VoicePrefs>(prefs);
  const recorderRef = useRef<OfflineAudioVadRecorder | null>(null);
  const wakeActiveUntilRef = useRef<number>(0);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  useEffect(() => {
    workflowRef.current = activeWorkflow;
  }, [activeWorkflow]);
  useEffect(() => {
    prefsRef.current = prefs;
  }, [prefs]);

  const appendHistory = useCallback((role: 'user' | 'assistant', text: string) => {
    if (!text.trim()) return;
    setHistory((prev) => [
      ...prev.slice(-29),
      { id: `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, role, text, time: new Date().toLocaleTimeString() },
    ]);
  }, []);

  const speak = useCallback(
    (text: string) => {
      if (!text.trim()) return;
      lastReplyRef.current = text;
      setAssistantReply(text);
      appendHistory('assistant', text);

      if (!prefsRef.current.ttsEnabled) return;
      recorderRef.current?.setMutedForTTS(true);

      if (SpeechSynthesisService.isSupported()) {
        SpeechSynthesisService.speak(text, {
          lang: prefsRef.current.language === 'ur' ? 'ur-PK' : 'en-US',
          rate: 1.0,
          onStart: () => recorderRef.current?.setMutedForTTS(true),
          onEnd: () => {
            setTimeout(() => recorderRef.current?.setMutedForTTS(false), 300);
          },
        });
      } else {
        // Fallback to local Windows SAPI WAV synthesis
        fetch('/api/voice/speak', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text }),
        })
          .then((r) => (r.ok ? r.blob() : null))
          .then((blob) => {
            if (!blob) {
              recorderRef.current?.setMutedForTTS(false);
              return;
            }
            const url = URL.createObjectURL(blob);
            const audio = new Audio(url);
            audio.onended = () => {
              URL.revokeObjectURL(url);
              setTimeout(() => recorderRef.current?.setMutedForTTS(false), 300);
            };
            audio.onerror = () => {
              URL.revokeObjectURL(url);
              recorderRef.current?.setMutedForTTS(false);
            };
            audio.play().catch(() => recorderRef.current?.setMutedForTTS(false));
          })
          .catch(() => recorderRef.current?.setMutedForTTS(false));
      }
    },
    [appendHistory]
  );

  const loadCatalog = useCallback(async () => {
    try {
      const [cu, ve, it, ex, acc] = await Promise.all([
        fetch('/api/customers?pageSize=200').then((r) => (r.ok ? r.json() : { rows: [] })),
        fetch('/api/vendors?pageSize=200').then((r) => (r.ok ? r.json() : { rows: [] })),
        fetch('/api/items').then((r) => (r.ok ? r.json() : { rows: [] })),
        fetch('/api/finance/expenses').then((r) => (r.ok ? r.json() : { categories: [] })),
        fetch('/api/finance/accounts').then((r) => (r.ok ? r.json() : { cashAccounts: [], bankAccounts: [] })),
      ]);
      catalogRef.current = {
        customers: cu.rows || [],
        vendors: ve.rows || [],
        items: (it.rows || []).map((r: Record<string, unknown>) => ({
          id: Number(r.id),
          name: String(r.name),
          synonyms: String(r.synonyms || ''),
          unitName: String(r.unit_name || 'Piece'),
          salePricePaisa: Number(r.sale_price_paisa || 0),
          purchasePricePaisa: Number(r.purchase_price_paisa || 0),
          currentStockMilli: Number(r.current_stock_milli || 0),
        })),
        expenseCategories: ex.categories || [],
        cashAccounts: acc.cashAccounts?.length ? acc.cashAccounts : [{ id: 1, name: 'Main Cash Drawer' }],
        bankAccounts: acc.bankAccounts || [],
      };
    } catch {
      // Ignore if unauthenticated or transient
    }
  }, []);

  const resetWorkflow = useCallback((nextState: GlobalVoiceState = 'waiting_for_wake_word') => {
    customerDraftRef.current = null;
    customerEditTargetRef.current = null;
    receiptDraftRef.current = null;
    saleDraftRef.current = null;
    purchaseDraftRef.current = null;
    expenseDraftRef.current = null;
    transferDraftRef.current = null;
    itemDraftRef.current = null;
    stockDraftRef.current = null;
    setActiveWorkflow('none');
    setPendingPreview(null);
    setClarifyOptions([]);
    setMissingInfo('');
    setState(nextState);
  }, []);

  const commitActiveWorkflow = useCallback(async () => {
    if (inFlightSaveRef.current) return;
    const wf = workflowRef.current;
    if (wf === 'none') return;

    inFlightSaveRef.current = true;
    setState('saving_transaction');
    setCurrentAction('Saving to database…');

    try {
      if (wf === 'customer_create' && customerDraftRef.current) {
        const d = customerDraftRef.current;
        const res = await fetch('/api/customers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: d.name,
            phone: d.phone,
            address: d.address,
            openingBalancePaisa: toPaisa(d.openingBalancePkr),
            openingBalanceType: d.openingBalanceType || 'due',
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to save customer');
        setState('completed');
        setCurrentAction(`Customer "${d.name}" saved`);
        speak(`Customer ${d.name} has been saved.`);
        await loadCatalog();
        window.dispatchEvent(new CustomEvent('erp-voice-refresh'));
        resetWorkflow('waiting_for_wake_word');
        return;
      }

      if (wf === 'customer_receipt' && receiptDraftRef.current) {
        const d = receiptDraftRef.current;
        const res = await fetch('/api/finance/vouchers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: d.method === 'bank' ? 'bank_receipt' : 'cash_receipt',
            partyType: 'customer',
            partyId: d.customerId,
            accountId: d.accountId,
            amountPaisa: toPaisa(d.amountPkr),
            txDate: todayISO(),
            remarks: d.remarks || 'Voice Assistant Receipt',
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to save receipt');
        setState('completed');
        setCurrentAction(`Receipt ${data.txNo} saved`);
        speak(`Receipt of ${d.amountPkr} rupees from ${d.customerName} has been saved.`);
        await loadCatalog();
        window.dispatchEvent(new CustomEvent('erp-voice-refresh'));
        resetWorkflow('waiting_for_wake_word');
        return;
      }

      if (wf === 'sale' && saleDraftRef.current) {
        const d = saleDraftRef.current;
        if (committedKeysRef.current.has(d.draftId)) {
          speak('This sale was already saved.');
          resetWorkflow('waiting_for_wake_word');
          return;
        }
        const payments: Array<{ method: 'cash' | 'bank'; accountId: number; amountPaisa: number }> = [];
        if (d.cashPaidPkr > 0) {
          payments.push({ method: 'cash', accountId: catalogRef.current.cashAccounts[0]?.id ?? 1, amountPaisa: toPaisa(d.cashPaidPkr) });
        }
        if (d.bankPaidPkr > 0) {
          payments.push({ method: 'bank', accountId: catalogRef.current.bankAccounts[0]?.id ?? 1, amountPaisa: toPaisa(d.bankPaidPkr) });
        }
        const res = await fetch('/api/sales', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            saleDate: todayISO(),
            customerId: d.customerId,
            items: d.items.map((it) => ({
              itemId: it.itemId,
              quantityMilli: toMilliQty(it.qty),
              ratePaisa: it.ratePaisa,
            })),
            discountPaisa: toPaisa(d.discountPkr),
            freightPaisa: toPaisa(d.freightPkr),
            payments,
            notes: 'Global Voice Assistant Sale',
            source: 'voice_pos',
            idempotencyKey: d.draftId,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to save sale');
        committedKeysRef.current.add(d.draftId);
        setState('completed');
        setCurrentAction(`Sale ${data.sale.invoice_no} saved`);
        speak(`Sale ${data.sale.invoice_no} has been saved. Opening invoice for printing.`);
        await loadCatalog();
        router.push(`/sales/${data.sale.id}`);
        resetWorkflow('waiting_for_wake_word');
        return;
      }

      if (wf === 'purchase' && purchaseDraftRef.current) {
        const d = purchaseDraftRef.current;
        if (committedKeysRef.current.has(d.draftId)) {
          speak('This purchase was already saved.');
          resetWorkflow('waiting_for_wake_word');
          return;
        }
        const payments: Array<{ method: 'cash' | 'bank'; accountId: number; amountPaisa: number }> = [];
        if (d.cashPaidPkr > 0) {
          payments.push({ method: 'cash', accountId: catalogRef.current.cashAccounts[0]?.id ?? 1, amountPaisa: toPaisa(d.cashPaidPkr) });
        }
        if (d.bankPaidPkr > 0) {
          payments.push({ method: 'bank', accountId: catalogRef.current.bankAccounts[0]?.id ?? 1, amountPaisa: toPaisa(d.bankPaidPkr) });
        }
        const res = await fetch('/api/purchases', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            purchaseDate: todayISO(),
            vendorId: d.vendorId,
            items: d.items.map((it) => ({
              itemId: it.itemId,
              quantityMilli: toMilliQty(it.qty),
              ratePaisa: it.ratePaisa,
            })),
            payments,
            notes: 'Global Voice Assistant Purchase',
            idempotencyKey: d.draftId,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to save purchase');
        committedKeysRef.current.add(d.draftId);
        setState('completed');
        setCurrentAction(`Purchase ${data.purchase.purchase_no} saved`);
        speak(`Purchase ${data.purchase.purchase_no} saved.`);
        await loadCatalog();
        router.push(`/purchases/${data.purchase.id}`);
        resetWorkflow('waiting_for_wake_word');
        return;
      }

      if (wf === 'expense' && expenseDraftRef.current) {
        const d = expenseDraftRef.current;
        const res = await fetch('/api/finance/expenses', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            categoryId: d.categoryId,
            expenseDate: d.expenseDate,
            amountPaisa: toPaisa(d.amountPkr),
            paymentMethod: d.method,
            accountId: d.accountId,
            description: d.description,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to save expense');
        setState('completed');
        setCurrentAction(`Expense ${data.expenseNo} saved`);
        speak(`Expense of ${d.amountPkr} rupees has been recorded.`);
        window.dispatchEvent(new CustomEvent('erp-voice-refresh'));
        resetWorkflow('waiting_for_wake_word');
        return;
      }

      if (wf === 'transfer' && transferDraftRef.current) {
        const d = transferDraftRef.current;
        const res = await fetch('/api/finance/transfers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            transferDate: todayISO(),
            fromType: d.fromType,
            fromAccountId: d.fromAccountId,
            toType: d.toType,
            toAccountId: d.toAccountId,
            amountPaisa: toPaisa(d.amountPkr),
            description: d.description,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to transfer');
        setState('completed');
        setCurrentAction(`Transfer ${data.transferNo} completed`);
        speak(`Transfer of ${d.amountPkr} rupees completed.`);
        window.dispatchEvent(new CustomEvent('erp-voice-refresh'));
        resetWorkflow('waiting_for_wake_word');
        return;
      }

      if (wf === 'item_create' && itemDraftRef.current) {
        const d = itemDraftRef.current;
        const res = await fetch('/api/items', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: d.name,
            unitName: d.unitName,
            purchasePricePaisa: toPaisa(d.purchasePricePkr),
            salePricePaisa: toPaisa(d.salePricePkr),
            openingStockMilli: toMilliQty(d.openingStock),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to create item');
        setState('completed');
        setCurrentAction(`Item "${d.name}" created`);
        speak(`Product ${d.name} has been added.`);
        await loadCatalog();
        window.dispatchEvent(new CustomEvent('erp-voice-refresh'));
        resetWorkflow('waiting_for_wake_word');
        return;
      }

      if (wf === 'stock_adjust' && stockDraftRef.current) {
        const d = stockDraftRef.current;
        const res = await fetch('/api/items/adjust', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            itemId: d.itemId,
            adjustmentType: d.qtyDelta >= 0 ? 'increase' : 'decrease',
            quantityMilli: toMilliQty(Math.abs(d.qtyDelta)),
            reason: d.reason || 'Voice Stock Adjustment',
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to adjust stock');
        setState('completed');
        setCurrentAction(`Stock adjusted for ${d.itemName}`);
        speak(`Stock adjusted for ${d.itemName}.`);
        await loadCatalog();
        window.dispatchEvent(new CustomEvent('erp-voice-refresh'));
        resetWorkflow('waiting_for_wake_word');
      }
    } catch (err: unknown) {
      const msg = (err as Error).message || 'Database save failed';
      setState('error');
      setErrorMessage(msg);
      setCurrentAction('Operation failed');
      speak(`Failed to save: ${msg}`);
    } finally {
      inFlightSaveRef.current = false;
    }
  }, [loadCatalog, resetWorkflow, router, speak]);

  const updateCustomerDraftPrompt = useCallback(
    (d: CustomerCreateDraft) => {
      customerDraftRef.current = d;
      setActiveWorkflow('customer_create');
      setPendingPreview({
        title: 'Customer Profile Preview',
        lines: [
          { label: 'Name', value: d.name || '(Missing)' },
          { label: 'Phone', value: d.phone || '(Optional)' },
          { label: 'Address', value: d.address || '(Optional)' },
          {
            label: 'Opening Balance',
            value:
              d.openingBalancePkr > 0
                ? `${formatPKR(toPaisa(d.openingBalancePkr))} (${d.openingBalanceType ? d.openingBalanceType.toUpperCase() : 'SPECIFY DUE OR ADVANCE'})`
                : 'PKR 0',
          },
        ],
      });

      if (!d.name) {
        setState('filling_form');
        setMissingInfo('Customer name');
        speak('What is the customer name?');
        return;
      }
      if (d.openingBalancePkr > 0 && !d.openingBalanceType) {
        setState('filling_form');
        setMissingInfo('Opening balance direction (debit/due or credit/advance)');
        speak('Is this opening balance an amount the customer owes us, or an advance or credit belonging to the customer?');
        return;
      }
      setMissingInfo('');
      setState('waiting_for_confirmation');
      speak(
        `Customer ${d.name}${d.phone ? `, phone ${d.phone}` : ''}, opening balance ${d.openingBalancePkr} rupees ${d.openingBalanceType || ''}. Shall I save this customer?`
      );
    },
    [speak]
  );

  const updateSaleDraftPrompt = useCallback(
    (d: SaleWorkflowDraft) => {
      saleDraftRef.current = d;
      setActiveWorkflow('sale');
      const subtotalPaisa = d.items.reduce((s, it) => s + Math.round(it.qty * it.ratePaisa), 0);
      const totalPaisa = Math.max(0, subtotalPaisa - toPaisa(d.discountPkr) + toPaisa(d.freightPkr));
      const paidPaisa =
        d.cashPaidPkr > 0 || d.bankPaidPkr > 0
          ? toPaisa(d.cashPaidPkr + d.bankPaidPkr)
          : d.creditExplicit
            ? 0
            : d.cashExplicit
              ? totalPaisa
              : 0;
      const duePaisa = Math.max(0, totalPaisa - paidPaisa);

      const itemLines = d.items.map((it) => ({
        label: `${it.name} (${it.qty} ${it.unitName})`,
        value: `${formatPKR(Math.round(it.qty * it.ratePaisa))} @ ${formatPKR(it.ratePaisa)}`,
      }));

      setPendingPreview({
        title: 'Sale Invoice Preview',
        lines: [
          { label: 'Customer', value: d.customerName || '(Missing)' },
          ...itemLines,
          ...(d.discountPkr > 0 ? [{ label: 'Discount', value: formatPKR(toPaisa(d.discountPkr)) }] : []),
          { label: 'Grand Total', value: formatPKR(totalPaisa) },
          { label: 'Paid', value: formatPKR(paidPaisa) },
          { label: 'Remaining Due', value: formatPKR(duePaisa) },
        ],
      });

      if (!d.customerId) {
        setState('filling_form');
        setMissingInfo('Customer');
        speak('Which customer should I select?');
        return;
      }
      if (d.items.length === 0) {
        setState('filling_form');
        setMissingInfo('Products and quantity');
        speak(`Customer ${d.customerName} selected. Which product and quantity?`);
        return;
      }
      const zeroRate = d.items.find((it) => it.ratePaisa <= 0);
      if (zeroRate) {
        setState('filling_form');
        setMissingInfo(`Rate for ${zeroRate.name}`);
        speak(`What is the price per ${zeroRate.unitName} for ${zeroRate.name}?`);
        return;
      }
      if (!d.cashExplicit && !d.creditExplicit && d.cashPaidPkr === 0 && d.bankPaidPkr === 0) {
        setState('filling_form');
        setMissingInfo('Payment (cash, bank, or credit)');
        speak(`Total is ${Math.round(totalPaisa / 100)} rupees. Is it cash, credit, or how much received?`);
        return;
      }

      if (d.cashExplicit && d.cashPaidPkr === 0 && totalPaisa > 0) {
        d.cashPaidPkr = totalPaisa / 100;
      }

      setMissingInfo('');
      setState('waiting_for_confirmation');
      speak(
        `Total sale is ${Math.round(totalPaisa / 100)} rupees. Paid ${Math.round((d.cashPaidPkr + d.bankPaidPkr))} rupees. Remaining ${Math.round(Math.max(0, totalPaisa / 100 - d.cashPaidPkr - d.bankPaidPkr))} rupees. Confirm this sale?`
      );
    },
    [speak]
  );

  const handleCommandText = useCallback(
    async (rawInput: string, bypassWakeWord = false) => {
      const trimmed = rawInput.trim();
      if (!trimmed) return;

      setErrorMessage(null);
      setTranscript(trimmed);
      appendHistory('user', trimmed);

      // Wake-word gating unless in active conversation or manual/bypass command
      let cmd = trimmed;
      const now = Date.now();
      const inConversation =
        workflowRef.current !== 'none' ||
        stateRef.current === 'listening_for_command' ||
        stateRef.current === 'filling_form' ||
        stateRef.current === 'waiting_for_confirmation' ||
        now < wakeActiveUntilRef.current;

      if (!bypassWakeWord && !inConversation) {
        const wake = detectWakeWord(trimmed);
        if (!wake.detected) {
          // Ignore ambient chatter when waiting for wake word "System"
          return;
        }
        setState('wake_word_detected');
        setCurrentAction('Wake word "SYSTEM" detected');
        wakeActiveUntilRef.current = now + 20000;
        if (!wake.commandAfterWakeWord) {
          setState('listening_for_command');
          setInterpretedCommand('Wake word "SYSTEM"');
          speak('Yes, I am listening.');
          return;
        }
        cmd = wake.commandAfterWakeWord;
      } else {
        // Strip leading "System" if user included it mid-workflow
        const wake = detectWakeWord(trimmed);
        if (wake.detected && wake.commandAfterWakeWord) {
          cmd = wake.commandAfterWakeWord;
        }
        wakeActiveUntilRef.current = now + 20000;
      }

      setState('processing_command');
      setInterpretedCommand(cmd);

      // 1. Global Interruption & Control Commands
      const ctrl = detectGlobalControl(cmd);
      if (ctrl === 'DISABLE_VOICE') {
        recorderRef.current?.stop();
        setMicRunning(false);
        setState('disabled');
        setPrefs((p) => {
          const n = { ...p, enabled: false };
          localStorage.setItem(PREF_STORAGE_KEY, JSON.stringify(n));
          return n;
        });
        speak('Voice control turned off.');
        return;
      }
      if (ctrl === 'PAUSE') {
        recorderRef.current?.stop();
        setMicRunning(false);
        setState('paused');
        setCurrentAction('Listening paused');
        speak('Voice listening paused.');
        return;
      }
      if (ctrl === 'STOP') {
        recorderRef.current?.stop();
        setMicRunning(false);
        setState('paused');
        setCurrentAction('Stopped listening');
        return;
      }
      if (ctrl === 'REPEAT') {
        if (lastReplyRef.current) speak(lastReplyRef.current);
        return;
      }
      if (ctrl === 'CANCEL') {
        resetWorkflow('waiting_for_wake_word');
        setCurrentAction('Cancelled current task');
        speak('Cancelled current task.');
        return;
      }
      if (ctrl === 'GO_BACK') {
        setState('navigating');
        setCurrentAction('Navigating back');
        router.back();
        speak('Going back.');
        setState('waiting_for_wake_word');
        return;
      }
      if (ctrl === 'OPEN_DASHBOARD') {
        setState('navigating');
        setCurrentAction('Opening Dashboard');
        router.push('/dashboard');
        speak('Opening the dashboard.');
        setState('waiting_for_wake_word');
        return;
      }
      if (ctrl === 'HELP') {
        speak(
          'Say System, followed by commands like: create a customer, make a sale, purchase from vendor, add expense, receive cash, show today sales, or print this invoice.'
        );
        setState('waiting_for_wake_word');
        return;
      }

      // Refresh catalog lazily if empty
      if (catalogRef.current.items.length === 0 && catalogRef.current.customers.length === 0) {
        await loadCatalog();
      }

      // 2. Confirmation / Rejection when waiting_for_confirmation
      if (stateRef.current === 'waiting_for_confirmation' && workflowRef.current !== 'none') {
        if (isExplicitConfirmation(cmd)) {
          await commitActiveWorkflow();
          return;
        }
        if (isExplicitRejection(cmd)) {
          resetWorkflow('waiting_for_wake_word');
          speak('Operation cancelled.');
          return;
        }
      }

      // 3. Follow-up inside an active multi-step workflow
      if (workflowRef.current === 'customer_create' && customerDraftRef.current && !/^(system\s+)?(make a sale|create|open|show|purchase|add expense)/i.test(cmd)) {
        const updated = extractCustomerFields(cmd, customerDraftRef.current);
        setState('filling_form');
        setCurrentAction('Updating customer form');
        updateCustomerDraftPrompt(updated);
        return;
      }

      if (workflowRef.current === 'sale' && saleDraftRef.current && !/^(open|create a customer|add expense|purchase)/i.test(cmd)) {
        const d = { ...saleDraftRef.current, items: [...saleDraftRef.current.items] };
        const norm = normalizeSpokenText(cmd);
        const lower = norm.toLowerCase();

        // Check customer selection
        const custMatches = findMatchesForQuery(cmd, catalogRef.current.customers, 'sale');
        if (!d.customerId && custMatches.length > 0) {
          if (custMatches.length > 1 && custMatches[0].confidence - custMatches[1].confidence <= 0.08) {
            setClarifyOptions(
              custMatches.map((m) => ({
                label: m.name,
                onPick: () => {
                  setClarifyOptions([]);
                  updateSaleDraftPrompt({ ...d, customerId: m.id, customerName: m.name });
                },
              }))
            );
            speak(`I found multiple customers matching ${custMatches[0].name}. Please select the correct one.`);
            return;
          }
          d.customerId = custMatches[0].id;
          d.customerName = custMatches[0].name;
        }

        // Parse items / prices / payment
        const parsed = parseVoiceCommand(cmd, {
          customers: catalogRef.current.customers,
          vendors: catalogRef.current.vendors,
          items: catalogRef.current.items,
        });

        if (parsed.intent === 'REMOVE_ITEM' && parsed.itemMatch) {
          d.items = d.items.filter((it) => it.itemId !== parsed.itemMatch!.id);
        } else if (parsed.intent === 'SET_UNIT_PRICE' && parsed.ratePaisa && d.items.length > 0) {
          d.items[d.items.length - 1].ratePaisa = parsed.ratePaisa;
        } else if (parsed.intent === 'SET_QUANTITY' && parsed.quantity && d.items.length > 0) {
          d.items[d.items.length - 1].qty = parsed.quantity;
        } else if (parsed.items.length > 0 && parsed.items[0].itemMatch) {
          for (const pi of parsed.items) {
            if (!pi.itemMatch) continue;
            d.items.push({
              itemId: pi.itemMatch.id,
              name: pi.itemMatch.name,
              unitName: pi.unit || pi.itemMatch.unitName || 'Piece',
              qty: pi.quantity && pi.quantity > 0 ? pi.quantity : 1,
              ratePaisa: pi.ratePaisa ?? pi.itemMatch.ratePaisa ?? 0,
            });
          }
        } else if (d.items.some((x) => x.ratePaisa <= 0)) {
          const num = norm.match(/\b(\d+(?:\.\d+)?)\b/);
          if (num) {
            const target = d.items.find((x) => x.ratePaisa <= 0);
            if (target) target.ratePaisa = toPaisa(parseFloat(num[1]));
          }
        }

        if (parsed.discountPaisa > 0) d.discountPkr = parsed.discountPaisa / 100;
        if (parsed.freightPaisa > 0) d.freightPkr = parsed.freightPaisa / 100;
        if (/\b(credit|udhar)\b/i.test(lower)) d.creditExplicit = true;
        if (/\b(cash sale|cash mein|make it cash)\b/i.test(lower)) d.cashExplicit = true;
        if (parsed.paidPaisa !== null && parsed.paidPaisa > 0) {
          if (parsed.paymentMethod === 'bank') d.bankPaidPkr = parsed.paidPaisa / 100;
          else d.cashPaidPkr = parsed.paidPaisa / 100;
        }

        updateSaleDraftPrompt(d);
        return;
      }

      if (workflowRef.current === 'expense' && expenseDraftRef.current) {
        const { draft } = extractExpenseFields(cmd, catalogRef.current.expenseCategories, expenseDraftRef.current);
        expenseDraftRef.current = draft;
        setPendingPreview({
          title: 'Expense Preview',
          lines: [
            { label: 'Category', value: draft.categoryName || '(Select category)' },
            { label: 'Amount', value: formatPKR(toPaisa(draft.amountPkr)) },
            { label: 'Method', value: draft.method.toUpperCase() },
            { label: 'Date', value: draft.expenseDate },
          ],
        });
        if (draft.categoryId && draft.amountPkr > 0) {
          setState('waiting_for_confirmation');
          speak(`${draft.categoryName} expense of ${draft.amountPkr} rupees, paid in ${draft.method}. Confirm?`);
        }
        return;
      }

      // 4. Printing commands (Level 1 / Print action)
      if (/\bprint\b/i.test(cmd)) {
        setState('printing');
        if (pathname.startsWith('/sales/') && pathname !== '/sales') {
          setCurrentAction('Opening invoice print layout');
          window.dispatchEvent(new CustomEvent('erp-voice-action', { detail: { type: 'print_invoice' } }));
          speak('Opening the print layout for this invoice.');
        } else if (/\b(last\s+receipt|last\s+invoice)\b/i.test(cmd)) {
          const r = await fetch('/api/sales?pageSize=1').then((x) => x.json());
          const latest = r.rows?.[0];
          if (latest) {
            router.push(`/sales/${latest.id}`);
            speak(`Opening last invoice ${latest.invoice_no}. Say System, print this invoice to print it.`);
          } else {
            speak('No saved invoices found to print.');
          }
        } else if (/\b(report|cash\s+book|statement)\b/i.test(cmd)) {
          setCurrentAction('Opening print preview');
          window.print();
          speak('Print preview opened.');
        } else {
          window.print();
          speak('Print preview opened.');
        }
        setState('waiting_for_wake_word');
        return;
      }

      // 5. Find Invoice N
      const invMatch = cmd.match(/\b(?:find|open|show)\s+invoice\s+(?:number\s+)?([A-Za-z0-9-]+)\b/i);
      if (invMatch) {
        const q = invMatch[1];
        const res = await fetch(`/api/sales?search=${encodeURIComponent(q)}&pageSize=5`).then((r) => r.json());
        const found = res.rows || [];
        if (found.length === 1) {
          setState('navigating');
          router.push(`/sales/${found[0].id}`);
          speak(`Opening invoice ${found[0].invoice_no} for ${found[0].customer_name}.`);
        } else if (found.length > 1) {
          router.push('/sales');
          speak(`Found ${found.length} matching invoices. Opening Sales list.`);
        } else {
          speak(`I could not find invoice ${q}.`);
        }
        setState('waiting_for_wake_word');
        return;
      }

      // 6. Start Customer Creation
      if (/\b(create|new|add)\s+(a\s+)?customer\b|\bcustomer\s+(banao|add karo)\b|\badd\s+.+\s+as\s+(a\s+)?customer\b/i.test(cmd)) {
        setState('navigating');
        setCurrentAction('Opening Customers page');
        router.push('/customers?action=add');
        const cleanedForName = cmd.replace(/\b(as\s+a\s+customer|create\s+(?:a\s+)?(?:new\s+)?customer|add\s+(?:a\s+)?(?:new\s+)?customer)\b/gi, '').trim();
        const initial = extractCustomerFields(cleanedForName || cmd);
        updateCustomerDraftPrompt(initial);
        return;
      }

      // 7. Customer Receipt / Advance
      if (/\b(receive|jama|wasool)\b/i.test(cmd) && !/\b(sell|sale|purchase)\b/i.test(cmd)) {
        const norm = normalizeSpokenText(cmd);
        const amtM = norm.match(/\b(\d+(?:\.\d+)?)\b/);
        const amountPkr = amtM ? parseFloat(amtM[1]) : 0;
        const method: 'cash' | 'bank' = /\bbank|online|transfer\b/i.test(cmd) ? 'bank' : 'cash';
        const custMatches = findMatchesForQuery(cmd, catalogRef.current.customers, 'sale');

        if (custMatches.length > 1 && custMatches[0].confidence - custMatches[1].confidence <= 0.08) {
          setClarifyOptions(
            custMatches.map((m) => ({
              label: m.name,
              onPick: () => {
                setClarifyOptions([]);
                receiptDraftRef.current = {
                  customerId: m.id,
                  customerName: m.name,
                  amountPkr,
                  method,
                  accountId: method === 'bank' ? (catalogRef.current.bankAccounts[0]?.id ?? 1) : (catalogRef.current.cashAccounts[0]?.id ?? 1),
                  remarks: `Voice Receipt: ${cmd}`,
                };
                setActiveWorkflow('customer_receipt');
                setPendingPreview({
                  title: 'Customer Receipt Preview',
                  lines: [
                    { label: 'Customer', value: m.name },
                    { label: 'Amount', value: formatPKR(toPaisa(amountPkr)) },
                    { label: 'Method', value: method.toUpperCase() },
                  ],
                });
                setState('waiting_for_confirmation');
                speak(`Customer ${m.name}, amount ${amountPkr} rupees, ${method}. Confirm?`);
              },
            }))
          );
          speak('Multiple customers match. Please select the correct customer.');
          return;
        }

        const cust = custMatches[0] || null;
        if (!cust || amountPkr <= 0) {
          router.push(method === 'bank' ? '/finance/bank-receipts' : '/finance/cash-receipts');
          speak('Opening receipt page. Please specify customer name and amount.');
          setState('waiting_for_wake_word');
          return;
        }

        receiptDraftRef.current = {
          customerId: cust.id,
          customerName: cust.name,
          amountPkr,
          method,
          accountId: method === 'bank' ? (catalogRef.current.bankAccounts[0]?.id ?? 1) : (catalogRef.current.cashAccounts[0]?.id ?? 1),
          remarks: `Voice Receipt: ${cmd}`,
        };
        setActiveWorkflow('customer_receipt');
        setPendingPreview({
          title: 'Customer Receipt Preview',
          lines: [
            { label: 'Customer', value: cust.name },
            { label: 'Amount', value: formatPKR(toPaisa(amountPkr)) },
            { label: 'Method', value: method.toUpperCase() },
          ],
        });
        setState('waiting_for_confirmation');
        speak(`Customer ${cust.name}, amount ${amountPkr} rupees, ${method}. Confirm?`);
        return;
      }

      // 8. Customer Balance / Ledger Query
      if (/\b(balance|ledger|khata|dues?|baqaya)\b/i.test(cmd) && !/\b(cash balance|bank balance)\b/i.test(cmd)) {
        const custMatches = findMatchesForQuery(cmd, catalogRef.current.customers, 'sale');
        if (custMatches.length > 0) {
          const cust = custMatches[0];
          const lRes = await fetch(`/api/customers/${cust.id}/ledger`).then((r) => r.json());
          const bal = Number(lRes.currentBalancePaisa ?? 0);
          setState('navigating');
          router.push(`/customers/${cust.id}/ledger`);
          const label = bal > 0 ? `${Math.round(bal / 100)} rupees receivable` : bal < 0 ? `${Math.round(Math.abs(bal) / 100)} rupees advance` : 'zero settled';
          speak(`Opening ${cust.name}'s ledger. Remaining balance is ${label}.`);
          setState('waiting_for_wake_word');
          return;
        }
      }

      // 9. Cash & Bank Balance / Transfer
      if (/\bcurrent\s+cash\s+balance\b|\bshow\s+cash\s+balance\b/i.test(cmd)) {
        const acc = await fetch('/api/finance/accounts').then((r) => r.json());
        const bal = (acc.cashAccounts || []).reduce((s: number, a: { balance_paisa: number }) => s + (a.balance_paisa || 0), 0);
        router.push('/finance/cash');
        speak(`Current cash balance is ${Math.round(bal / 100)} rupees.`);
        setState('waiting_for_wake_word');
        return;
      }
      if (/\b(show\s+)?bank\s+balance\b/i.test(cmd)) {
        const acc = await fetch('/api/finance/accounts').then((r) => r.json());
        const bal = (acc.bankAccounts || []).reduce((s: number, a: { balance_paisa: number }) => s + (a.balance_paisa || 0), 0);
        router.push('/finance/banks');
        speak(`Total bank balance is ${Math.round(bal / 100)} rupees.`);
        setState('waiting_for_wake_word');
        return;
      }
      if (/\b(deposit|withdraw|transfer)\b/i.test(cmd) && /\d+/.test(normalizeSpokenText(cmd))) {
        const norm = normalizeSpokenText(cmd);
        const amtM = norm.match(/\b(\d+(?:\.\d+)?)\b/);
        const amountPkr = amtM ? parseFloat(amtM[1]) : 0;
        const cashAcc = catalogRef.current.cashAccounts[0];
        const bankAcc = catalogRef.current.bankAccounts[0];
        if (!cashAcc || !bankAcc || amountPkr <= 0) {
          router.push('/finance/transfers');
          speak('Opening Bank Transfers page. Please ensure both cash and bank accounts exist.');
          setState('waiting_for_wake_word');
          return;
        }
        const isWithdraw = /\b(withdraw|from\s+bank)\b/i.test(cmd);
        const draft: TransferWorkflowDraft = isWithdraw
          ? { fromType: 'bank', fromAccountId: bankAcc.id, fromName: bankAcc.bank_name, toType: 'cash', toAccountId: cashAcc.id, toName: cashAcc.name, amountPkr, description: cmd }
          : { fromType: 'cash', fromAccountId: cashAcc.id, fromName: cashAcc.name, toType: 'bank', toAccountId: bankAcc.id, toName: bankAcc.bank_name, amountPkr, description: cmd };
        transferDraftRef.current = draft;
        setActiveWorkflow('transfer');
        router.push('/finance/transfers');
        setPendingPreview({
          title: 'Account Transfer Preview',
          lines: [
            { label: 'From', value: `${draft.fromType.toUpperCase()} — ${draft.fromName}` },
            { label: 'To', value: `${draft.toType.toUpperCase()} — ${draft.toName}` },
            { label: 'Amount', value: formatPKR(toPaisa(amountPkr)) },
          ],
        });
        setState('waiting_for_confirmation');
        speak(`Transfer ${amountPkr} rupees from ${draft.fromName} to ${draft.toName}. Confirm?`);
        return;
      }

      // 10. Expenses
      if (/\b(add|record|new)\s+(an\s+)?expense\b|\bkharcha\b|\bexpense\s+of\b/i.test(cmd)) {
        router.push('/finance/expenses');
        const { draft, unmatchedCategoryName } = extractExpenseFields(cmd, catalogRef.current.expenseCategories);
        expenseDraftRef.current = draft;
        setActiveWorkflow('expense');
        setPendingPreview({
          title: 'Expense Preview',
          lines: [
            { label: 'Category', value: draft.categoryName || unmatchedCategoryName || '(Select category)' },
            { label: 'Amount', value: formatPKR(toPaisa(draft.amountPkr)) },
            { label: 'Method', value: draft.method.toUpperCase() },
            { label: 'Date', value: draft.expenseDate },
          ],
        });
        if (unmatchedCategoryName && !draft.categoryId) {
          setState('filling_form');
          setClarifyOptions(
            catalogRef.current.expenseCategories.map((c) => ({
              label: c.name,
              onPick: () => {
                setClarifyOptions([]);
                expenseDraftRef.current = { ...draft, categoryId: c.id, categoryName: c.name };
                setState('waiting_for_confirmation');
                speak(`Selected category ${c.name}. Confirm expense of ${draft.amountPkr} rupees?`);
              },
            }))
          );
          speak(`Category "${unmatchedCategoryName}" does not exist. Please pick an existing category below.`);
          return;
        }
        if (draft.amountPkr > 0 && draft.categoryId) {
          setState('waiting_for_confirmation');
          speak(`${draft.categoryName} expense of ${draft.amountPkr} rupees, paid in ${draft.method}. Confirm?`);
        } else {
          setState('filling_form');
          speak('Opening expenses page. Please state the expense category and amount.');
        }
        return;
      }

      // 11. Today's Sales / Profit / Reports Queries
      if (/\b(today'?s?\s+(total\s+)?sales|aaj\s+ki\s+sale)\b/i.test(cmd)) {
        const d = await fetch('/api/dashboard').then((r) => r.json());
        const todaySales = Number(d.kpis?.todaySales ?? 0);
        router.push(`/sales`);
        speak(`Today's total sales are ${Math.round(todaySales / 100)} rupees.`);
        setState('waiting_for_wake_word');
        return;
      }
      if (/\b(today'?s?\s+expenses)\b/i.test(cmd)) {
        const today = todayISO();
        const ex = await fetch(`/api/finance/expenses?startDate=${today}&endDate=${today}`).then((r) => r.json());
        const sum = (ex.rows || []).reduce((s: number, r: { amount_paisa: number }) => s + Number(r.amount_paisa || 0), 0);
        router.push('/finance/expenses');
        speak(`Today's total expenses are ${Math.round(sum / 100)} rupees across ${(ex.rows || []).length} entries.`);
        setState('waiting_for_wake_word');
        return;
      }
      if (/\b(total\s+profit|profit\s+this\s+month|net\s+profit)\b/i.test(cmd)) {
        const d = await fetch('/api/dashboard').then((r) => r.json());
        const net = Number(d.kpis?.netProfit ?? 0);
        router.push('/reports');
        speak(`Net profit for this month is ${Math.round(net / 100)} rupees.`);
        setState('waiting_for_wake_word');
        return;
      }

      // 12. Purchase Workflow
      if (/\b(purchase|khareed|buy)\b/i.test(cmd)) {
        router.push('/purchases/new');
        const parsed = parseVoiceCommand(cmd, {
          customers: catalogRef.current.customers,
          vendors: catalogRef.current.vendors,
          items: catalogRef.current.items,
        });
        const draft: PurchaseWorkflowDraft = {
          draftId: `voice-pur-${Date.now()}`,
          vendorId: parsed.vendorMatch?.id ?? null,
          vendorName: parsed.vendorMatch?.name ?? '',
          items: parsed.items
            .filter((i) => i.itemMatch)
            .map((i) => ({
              itemId: i.itemMatch!.id,
              name: i.itemMatch!.name,
              unitName: i.unit || i.itemMatch!.unitName || 'Piece',
              qty: i.quantity || 1,
              ratePaisa: i.ratePaisa ?? i.itemMatch!.ratePaisa ?? 0,
            })),
          cashPaidPkr: parsed.paidPaisa ? parsed.paidPaisa / 100 : 0,
          bankPaidPkr: 0,
          creditExplicit: parsed.paymentMethod === 'credit',
        };
        purchaseDraftRef.current = draft;
        setActiveWorkflow('purchase');
        const total = draft.items.reduce((s, it) => s + Math.round(it.qty * it.ratePaisa), 0);
        setPendingPreview({
          title: 'Purchase Preview',
          lines: [
            { label: 'Vendor', value: draft.vendorName || '(Missing)' },
            ...draft.items.map((it) => ({ label: `${it.name} (${it.qty} ${it.unitName})`, value: formatPKR(Math.round(it.qty * it.ratePaisa)) })),
            { label: 'Total', value: formatPKR(total) },
          ],
        });
        if (draft.vendorId && draft.items.length > 0 && total > 0) {
          setState('waiting_for_confirmation');
          speak(`Purchase from ${draft.vendorName}, total ${Math.round(total / 100)} rupees. Confirm purchase?`);
        } else {
          setState('filling_form');
          speak(draft.vendorId ? `Vendor ${draft.vendorName} selected. Please say product, quantity, and price.` : 'Opening New Purchase. Which vendor?');
        }
        return;
      }

      // 13. Start or Execute Sale Workflow
      if (/\b(make\s+a\s+sale|new\s+sale|sell|sale\s+karo|sale\s+banao|invoice\s+create)\b/i.test(cmd)) {
        router.push('/pos');
        const parsed = parseVoiceCommand(cmd, {
          customers: catalogRef.current.customers,
          vendors: catalogRef.current.vendors,
          items: catalogRef.current.items,
        });
        const draft: SaleWorkflowDraft = {
          draftId: `voice-sale-${Date.now()}`,
          customerId: parsed.customerMatch?.id ?? null,
          customerName: parsed.customerMatch?.name ?? '',
          items: parsed.items
            .filter((i) => i.itemMatch)
            .map((i) => ({
              itemId: i.itemMatch!.id,
              name: i.itemMatch!.name,
              unitName: i.unit || i.itemMatch!.unitName || 'Piece',
              qty: i.quantity || 1,
              ratePaisa: i.ratePaisa ?? i.itemMatch!.ratePaisa ?? 0,
            })),
          discountPkr: parsed.discountPaisa / 100,
          freightPkr: parsed.freightPaisa / 100,
          cashPaidPkr: parsed.paidPaisa && parsed.paymentMethod !== 'bank' ? parsed.paidPaisa / 100 : 0,
          bankPaidPkr: parsed.paidPaisa && parsed.paymentMethod === 'bank' ? parsed.paidPaisa / 100 : 0,
          creditExplicit: parsed.paymentMethod === 'credit',
          cashExplicit: parsed.paymentMethod === 'cash',
        };
        updateSaleDraftPrompt(draft);
        return;
      }

      // 14. Inventory Queries
      if (/\bstock\s+of\b/i.test(cmd)) {
        const matches = findMatchesForQuery(cmd, catalogRef.current.items, 'sale');
        if (matches.length > 0) {
          const it = matches[0];
          const qty = ((it.currentStockMilli ?? 0) / 1000).toFixed(2);
          router.push(`/items/${it.id}/ledger`);
          speak(`${it.name} current stock is ${qty} ${it.unitName || 'units'}.`);
          setState('waiting_for_wake_word');
          return;
        }
      }

      // 15. Direct Page Navigation
      const nav = matchDirectNavigation(cmd);
      if (nav) {
        setState('navigating');
        setCurrentAction(`Opening ${nav.label}`);
        router.push(nav.path);
        speak(`Opening ${nav.label}.`);
        setState('waiting_for_wake_word');
        return;
      }

      // 16. Fallback Search
      const searchM = cmd.match(/\b(?:search|find)\s+(.+)$/i);
      if (searchM) {
        const q = searchM[1].trim();
        router.push(`/search?q=${encodeURIComponent(q)}`);
        speak(`Searching for ${q}.`);
        setState('waiting_for_wake_word');
        return;
      }

      // Unrecognized — never pretend to understand
      setState('waiting_for_wake_word');
      setCurrentAction('Command not recognized');
      speak('I could not clearly understand that command. Please repeat clearly or say System, help.');
    },
    [appendHistory, commitActiveWorkflow, loadCatalog, pathname, resetWorkflow, router, speak, updateCustomerDraftPrompt, updateSaleDraftPrompt]
  );

  const handleCommandRef = useRef(handleCommandText);
  useEffect(() => {
    handleCommandRef.current = handleCommandText;
  }, [handleCommandText]);

  const startOfflineRecorder = useCallback(async () => {
    setErrorMessage(null);
    setState('initializing');
    setCurrentAction('Checking local Whisper engine & microphone…');

    try {
      const statusRes = await fetch('/api/voice/transcribe').then((r) => (r.ok ? r.json() : null));
      if (statusRes) setEngineStatus(statusRes);
      if (statusRes && !statusRes.available) {
        setState('error');
        setErrorMessage('Local Whisper model is not ready yet. Use manual text command input below.');
        setCurrentAction('Local STT model missing');
        return;
      }
    } catch {
      // proceed to mic check
    }

    if (!recorderRef.current) {
      recorderRef.current = new OfflineAudioVadRecorder({
        onLevel: (lvl, speaking) => {
          setMicLevel(lvl);
          setIsSpeakingAudio(speaking);
        },
        onStateChange: (active) => {
          setMicRunning(active);
          if (active && stateRef.current === 'initializing') {
            setState('waiting_for_wake_word');
            setCurrentAction('Ready — listening for wake word "SYSTEM"');
          }
        },
        onError: (_code, msg) => {
          setErrorMessage(msg);
          setState('error');
          setCurrentAction('Microphone unavailable');
        },
        onUtteranceReady: async (wavBlob) => {
          try {
            const fd = new FormData();
            fd.append('audio', wavBlob, 'utterance.wav');
            fd.append('language', prefsRef.current.language);
            const res = await fetch('/api/voice/transcribe', { method: 'POST', body: fd });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              throw new Error(err.error || 'Local transcription failed');
            }
            const data = (await res.json()) as { text?: string };
            const spoken = (data.text || '').trim();
            if (spoken) {
              await handleCommandRef.current(spoken, false);
            }
          } catch (err: unknown) {
            setErrorMessage((err as Error).message);
            setState('error');
          }
        },
      });
    }

    const started = await recorderRef.current.start();
    if (started) {
      setState('waiting_for_wake_word');
      setCurrentAction('Ready — say "SYSTEM" followed by your command');
    }
  }, []);

  // Initialize ONCE on mount & keep alive across navigation
  useEffect(() => {
    let saved: VoicePrefs = { enabled: true, ttsEnabled: true, language: 'en' };
    try {
      const raw = localStorage.getItem(PREF_STORAGE_KEY);
      if (raw) saved = { ...saved, ...JSON.parse(raw) };
    } catch {
      // ignore
    }
    setPrefs(saved);
    prefsRef.current = saved;

    loadCatalog();

    if (saved.enabled) {
      startOfflineRecorder();
    } else {
      setState('disabled');
      setCurrentAction('Voice assistant disabled');
    }

    return () => {
      recorderRef.current?.stop();
      SpeechSynthesisService.stop();
    };
  }, [loadCatalog, startOfflineRecorder]);

  const value: VoiceAssistantContextValue = {
    enabled: prefs.enabled,
    ttsEnabled: prefs.ttsEnabled,
    language: prefs.language,
    state,
    micRunning,
    micLevel,
    isSpeakingAudio,
    transcript,
    interpretedCommand,
    currentPage: pathname,
    currentAction,
    missingInfo,
    assistantReply,
    errorMessage,
    activeWorkflow,
    clarifyOptions,
    pendingPreview,
    engineStatus,
    history,
    enableVoice: async () => {
      const next = { ...prefsRef.current, enabled: true };
      setPrefs(next);
      localStorage.setItem(PREF_STORAGE_KEY, JSON.stringify(next));
      await startOfflineRecorder();
    },
    disableVoice: () => {
      recorderRef.current?.stop();
      SpeechSynthesisService.stop();
      setMicRunning(false);
      setState('disabled');
      setCurrentAction('Voice control disabled');
      const next = { ...prefsRef.current, enabled: false };
      setPrefs(next);
      localStorage.setItem(PREF_STORAGE_KEY, JSON.stringify(next));
    },
    pauseListening: () => {
      recorderRef.current?.stop();
      setMicRunning(false);
      setState('paused');
      setCurrentAction('Listening paused');
    },
    resumeListening: async () => {
      await startOfflineRecorder();
    },
    repeatLastResponse: () => {
      if (lastReplyRef.current) speak(lastReplyRef.current);
    },
    clearTranscript: () => {
      setTranscript('');
      setInterpretedCommand('');
      setErrorMessage(null);
    },
    setLanguage: (language) => {
      const next = { ...prefsRef.current, language };
      setPrefs(next);
      localStorage.setItem(PREF_STORAGE_KEY, JSON.stringify(next));
    },
    setTtsEnabled: (ttsEnabled) => {
      if (!ttsEnabled) SpeechSynthesisService.stop();
      const next = { ...prefsRef.current, ttsEnabled };
      setPrefs(next);
      localStorage.setItem(PREF_STORAGE_KEY, JSON.stringify(next));
    },
    submitCommand: async (text, bypassWakeWord = true) => {
      await handleCommandRef.current(text, bypassWakeWord);
    },
    confirmPending: async () => {
      await commitActiveWorkflow();
    },
    cancelPending: () => {
      resetWorkflow('waiting_for_wake_word');
      setCurrentAction('Cancelled');
    },
  };

  return <VoiceAssistantContext.Provider value={value}>{children}</VoiceAssistantContext.Provider>;
}
