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
  type QueuedAction,
  type ReceiptDraft,
  type SaleWorkflowDraft,
  type StockAdjustDraft,
  type TransferWorkflowDraft,
  type VendorCreateDraft,
  type ItemWorkflowDraft,
  detectFieldNavigationCommand,
  detectFormReviewCommand,
  detectGlobalControl,
  detectScrollCommand,
  detectWakeWord,
  extractCustomerFields,
  extractExpenseFields,
  extractPhoneDetailed,
  extractVendorFields,
  findMatchesForQuery,
  isExplicitConfirmation,
  isExplicitRejection,
  matchDirectNavigation,
  normalizeRomanUrduPhonetics,
  normalizeSpokenText,
  splitSequentialCommands,
} from '@/lib/voice/global-interpreter';
import { getApplicableFields, getFormSchemaById } from '@/lib/voice/form-schemas';
import { highlightDomField } from '@/lib/voice/dom-form-inspector';
import {
  type VoiceOutputMode,
  formatOutputByMode,
  resolveNameConfidence,
} from '@/lib/voice/multilingual-normalizer';
import { performVoiceScroll, scrollToNamedField } from '@/lib/voice/scroll-controller';
import { parseVoiceCommand } from '@/lib/voice/parser';
import { SpeechSynthesisService } from '@/lib/voice/recognition';
import {
  type ActiveFormSnapshot,
  dispatchVoiceUIAction,
  subscribeActiveFormState,
} from '@/lib/voice/ui-bridge';
import type { VoiceEntityCandidate } from '@/lib/voice/types';
import { formatPKR, toMilliQty, toPaisa, todayISO } from '@/lib/utils/money';

const PREF_STORAGE_KEY = 'erp_global_voice_pref_v3';

export type FieldCompletionState =
  | 'NOT_VISITED'
  | 'ASKED'
  | 'LISTENING'
  | 'VALUE_RECEIVED'
  | 'VALUE_VALIDATED'
  | 'VALUE_ENTERED'
  | 'CONFIRMED'
  | 'SKIPPED'
  | 'NEEDS_CLARIFICATION'
  | 'FAILED';

interface VoicePrefs {
  enabled: boolean;
  ttsEnabled: boolean;
  language: 'en' | 'ur' | 'auto';
  outputMode: VoiceOutputMode;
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

export interface ErrorLogEntry {
  time: string;
  message: string;
}

export interface VoiceAssistantContextValue {
  enabled: boolean;
  ttsEnabled: boolean;
  language: 'en' | 'ur' | 'auto';
  outputMode: VoiceOutputMode;
  fieldStates: Record<string, FieldCompletionState>;
  conversationActive: boolean;
  state: GlobalVoiceState;
  micRunning: boolean;
  micLevel: number;
  isSpeakingAudio: boolean;
  isAssistantSpeaking: boolean;
  transcript: string;
  finalTranscript: string;
  interpretedCommand: string;
  currentPage: string;
  currentForm: string | null;
  currentTask: string;
  currentAction: string;
  missingInfo: string;
  assistantReply: string;
  errorMessage: string | null;
  errorLog: ErrorLogEntry[];
  restartCount: number;
  lastSuccessOp: string | null;
  activeWorkflow: ActiveWorkflowKind;
  actionQueue: QueuedAction[];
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
  clearConversation: () => void;
  setLanguage: (lang: 'en' | 'ur' | 'auto') => void;
  setOutputMode: (mode: VoiceOutputMode) => void;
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

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function VoiceAssistantProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  const [prefs, setPrefs] = useState<VoicePrefs>({ enabled: true, ttsEnabled: true, language: 'auto', outputMode: 'preserve' });
  const [fieldStates, setFieldStates] = useState<Record<string, FieldCompletionState>>({});
  const [conversationActive, setConversationActive] = useState(false);
  const [state, setState] = useState<GlobalVoiceState>('initializing');
  const [micRunning, setMicRunning] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [isSpeakingAudio, setIsSpeakingAudio] = useState(false);
  const [isAssistantSpeaking, setIsAssistantSpeaking] = useState(false);

  const [transcript, setTranscript] = useState('');
  const [finalTranscript, setFinalTranscript] = useState('');
  const [interpretedCommand, setInterpretedCommand] = useState('');
  const [currentForm, setCurrentForm] = useState<string | null>(null);
  const [currentTask, setCurrentTask] = useState<string>('Standby');
  const [currentAction, setCurrentAction] = useState('Initializing local voice engine…');
  const [missingInfo, setMissingInfo] = useState('');
  const [assistantReply, setAssistantReply] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorLog, setErrorLog] = useState<ErrorLogEntry[]>([]);
  const [restartCount, setRestartCount] = useState(0);
  const [lastSuccessOp, setLastSuccessOp] = useState<string | null>(null);
  const [history, setHistory] = useState<AssistantLogEntry[]>([]);
  const [engineStatus, setEngineStatus] = useState<VoiceAssistantContextValue['engineStatus']>(null);

  const [activeWorkflow, setActiveWorkflow] = useState<ActiveWorkflowKind>('none');
  const [actionQueue, setActionQueue] = useState<QueuedAction[]>([]);
  const [pendingPreview, setPendingPreview] = useState<VoiceAssistantContextValue['pendingPreview']>(null);
  const [clarifyOptions, setClarifyOptions] = useState<Array<{ label: string; onPick: () => void }>>([]);

  // Stable refs
  const stateRef = useRef<GlobalVoiceState>(state);
  const conversationActiveRef = useRef(false);
  const workflowRef = useRef<ActiveWorkflowKind>('none');
  const activeFormRef = useRef<ActiveFormSnapshot>({ page: '/', formName: null, isOpen: false, isDirty: false });
  const pendingAfterDiscardRef = useRef<string[]>([]);

  const catalogRef = useRef<RefCatalog>({
    customers: [],
    vendors: [],
    items: [],
    expenseCategories: [],
    cashAccounts: [{ id: 1, name: 'Main Cash Drawer' }],
    bankAccounts: [],
  });
  const customerDraftRef = useRef<CustomerCreateDraft | null>(null);
  const vendorDraftRef = useRef<VendorCreateDraft | null>(null);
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
  const ttsWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const utteranceChainRef = useRef<Promise<void>>(Promise.resolve());
  const recoveryAttemptsRef = useRef(0);
  const activeFieldKeyRef = useRef<string | null>(null);
  const skippedFieldsRef = useRef<Set<string>>(new Set());
  const fieldStatesRef = useRef<Record<string, FieldCompletionState>>({});
  const lastFormKindRef = useRef<'customer_create' | 'vendor_create' | 'sale' | null>(null);
  const pendingPhoneClarifyRef = useRef<{ workflow: 'customer_create' | 'vendor_create'; candidatePhone: string } | null>(null);
  const pendingNameClarifyRef = useRef<{
    workflow: 'customer_create' | 'vendor_create';
    candidates: string[];
  } | null>(null);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  useEffect(() => {
    workflowRef.current = activeWorkflow;
  }, [activeWorkflow]);
  useEffect(() => {
    prefsRef.current = prefs;
  }, [prefs]);
  useEffect(() => {
    return subscribeActiveFormState((snap) => {
      activeFormRef.current = snap;
      setCurrentForm(snap.isOpen ? snap.formName : null);
    });
  }, []);

  const recordError = useCallback((msg: string) => {
    setErrorMessage(msg);
    setErrorLog((prev) => [...prev.slice(-19), { time: new Date().toLocaleTimeString(), message: msg }]);
  }, []);

  const appendHistory = useCallback((role: 'user' | 'assistant', text: string) => {
    if (!text.trim()) return;
    setHistory((prev) => [
      ...prev.slice(-39),
      { id: `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, role, text, time: new Date().toLocaleTimeString() },
    ]);
  }, []);

  const idleReadyState = useCallback((): GlobalVoiceState => {
    return conversationActiveRef.current ? 'waiting_for_next_command' : 'waiting_for_wake_word';
  }, []);

  const releaseTtsMute = useCallback(() => {
    if (ttsWatchdogRef.current) {
      clearTimeout(ttsWatchdogRef.current);
      ttsWatchdogRef.current = null;
    }
    setIsAssistantSpeaking(false);
    recorderRef.current?.setMutedForTTS(false);
    if (
      stateRef.current === 'assistant_speaking' ||
      stateRef.current === 'completed' ||
      stateRef.current === 'processing_command'
    ) {
      setState(idleReadyState());
    }
  }, [idleReadyState]);

  const speak = useCallback(
    (text: string) => {
      if (!text.trim()) return;
      lastReplyRef.current = text;
      setAssistantReply(text);
      appendHistory('assistant', text);

      if (!prefsRef.current.ttsEnabled) return;

      setIsAssistantSpeaking(true);
      recorderRef.current?.setMutedForTTS(true);

      // Guaranteed safety watchdog so Chrome dropping onend NEVER leaves mic muted forever
      if (ttsWatchdogRef.current) clearTimeout(ttsWatchdogRef.current);
      const safeMs = Math.min(12000, Math.max(2200, text.length * 85 + 1200));
      ttsWatchdogRef.current = setTimeout(() => {
        releaseTtsMute();
      }, safeMs);

      if (SpeechSynthesisService.isSupported()) {
        SpeechSynthesisService.speak(text, {
          lang: prefsRef.current.language === 'ur' ? 'ur-PK' : 'en-US',
          rate: 1.0,
          onStart: () => {
            setIsAssistantSpeaking(true);
            recorderRef.current?.setMutedForTTS(true);
          },
          onEnd: () => {
            setTimeout(releaseTtsMute, 250);
          },
        });
      } else {
        fetch('/api/voice/speak', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text }),
        })
          .then((r) => (r.ok ? r.blob() : null))
          .then((blob) => {
            if (!blob) {
              releaseTtsMute();
              return;
            }
            const url = URL.createObjectURL(blob);
            const audio = new Audio(url);
            audio.onended = () => {
              URL.revokeObjectURL(url);
              setTimeout(releaseTtsMute, 250);
            };
            audio.onerror = () => {
              URL.revokeObjectURL(url);
              releaseTtsMute();
            };
            audio.play().catch(releaseTtsMute);
          })
          .catch(releaseTtsMute);
      }
    },
    [appendHistory, releaseTtsMute]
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
      // Ignore when unauthenticated
    }
  }, []);

  const resetWorkflow = useCallback(
    (nextState?: GlobalVoiceState) => {
      customerDraftRef.current = null;
      vendorDraftRef.current = null;
      receiptDraftRef.current = null;
      saleDraftRef.current = null;
      purchaseDraftRef.current = null;
      expenseDraftRef.current = null;
      transferDraftRef.current = null;
      itemDraftRef.current = null;
      stockDraftRef.current = null;
      pendingAfterDiscardRef.current = [];
      activeFieldKeyRef.current = null;
      skippedFieldsRef.current.clear();
      fieldStatesRef.current = {};
      setFieldStates({});
      pendingPhoneClarifyRef.current = null;
      pendingNameClarifyRef.current = null;
      setActiveWorkflow('none');
      setPendingPreview(null);
      setClarifyOptions([]);
      setMissingInfo('');
      setCurrentTask(conversationActiveRef.current ? 'Continuous Conversation' : 'Standby');
      setState(nextState ?? idleReadyState());
    },
    [idleReadyState]
  );

  const navigateAndWait = useCallback(
    async (targetPath: string, label: string) => {
      const baseTarget = targetPath.split('?')[0];
      if (pathnameRef.current === baseTarget && !targetPath.includes('?')) {
        return;
      }
      setState('navigating');
      setCurrentAction(`Opening ${label}`);
      router.push(targetPath);
      await delay(320);
    },
    [router]
  );

  const commitActiveWorkflow = useCallback(async () => {
    if (inFlightSaveRef.current) return false;
    const wf = workflowRef.current;
    if (wf === 'none') return false;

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
            cnic: d.cnic || '',
            address: d.address,
            openingBalancePaisa: toPaisa(d.openingBalancePkr),
            openingBalanceType: d.openingBalanceType || 'due',
            notes: d.notes || '',
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to save customer');
        dispatchVoiceUIAction({ type: 'customers:cancel_form' });
        window.dispatchEvent(new CustomEvent('erp-voice-refresh'));
        setLastSuccessOp(`Customer "${d.name}" saved`);
        setCurrentAction(`Customer "${d.name}" saved`);
        speak(`Customer ${d.name} saved successfully.`);
        await loadCatalog();
        resetWorkflow(idleReadyState());
        return true;
      }

      if (wf === 'vendor_create' && vendorDraftRef.current) {
        const d = vendorDraftRef.current;
        const res = await fetch('/api/vendors', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: d.name,
            phone: d.phone,
            cnic: d.cnic || '',
            address: d.address,
            openingBalancePaisa: toPaisa(d.openingBalancePkr),
            openingBalanceType: d.openingBalanceType || 'payable',
            notes: d.notes || '',
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to save vendor');
        dispatchVoiceUIAction({ type: 'vendors:cancel_form' });
        window.dispatchEvent(new CustomEvent('erp-voice-refresh'));
        setLastSuccessOp(`Vendor "${d.name}" saved`);
        setCurrentAction(`Vendor "${d.name}" saved`);
        speak(`Vendor ${d.name} saved successfully.`);
        await loadCatalog();
        resetWorkflow(idleReadyState());
        return true;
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
        setLastSuccessOp(`Receipt ${data.txNo} saved`);
        setCurrentAction(`Receipt ${data.txNo} saved`);
        speak(`Receipt of ${d.amountPkr} rupees from ${d.customerName} saved successfully.`);
        await loadCatalog();
        window.dispatchEvent(new CustomEvent('erp-voice-refresh'));
        resetWorkflow(idleReadyState());
        return true;
      }

      if (wf === 'sale' && saleDraftRef.current) {
        const d = saleDraftRef.current;
        if (committedKeysRef.current.has(d.draftId)) {
          speak('This sale was already saved.');
          resetWorkflow(idleReadyState());
          return true;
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
        setLastSuccessOp(`Sale ${data.sale.invoice_no} saved`);
        setCurrentAction(`Sale ${data.sale.invoice_no} saved`);
        speak(`Sale ${data.sale.invoice_no} saved successfully.`);
        await loadCatalog();
        router.push(`/sales/${data.sale.id}`);
        resetWorkflow(idleReadyState());
        return true;
      }

      if (wf === 'purchase' && purchaseDraftRef.current) {
        const d = purchaseDraftRef.current;
        if (committedKeysRef.current.has(d.draftId)) {
          speak('This purchase was already saved.');
          resetWorkflow(idleReadyState());
          return true;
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
        setLastSuccessOp(`Purchase ${data.purchase.purchase_no} saved`);
        setCurrentAction(`Purchase ${data.purchase.purchase_no} saved`);
        speak(`Purchase ${data.purchase.purchase_no} saved successfully.`);
        await loadCatalog();
        router.push(`/purchases/${data.purchase.id}`);
        resetWorkflow(idleReadyState());
        return true;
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
        setLastSuccessOp(`Expense ${data.expenseNo} saved`);
        setCurrentAction(`Expense ${data.expenseNo} saved`);
        speak(`Expense of ${d.amountPkr} rupees saved.`);
        window.dispatchEvent(new CustomEvent('erp-voice-refresh'));
        resetWorkflow(idleReadyState());
        return true;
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
        setLastSuccessOp(`Transfer ${data.transferNo} completed`);
        setCurrentAction(`Transfer ${data.transferNo} completed`);
        speak(`Transfer of ${d.amountPkr} rupees completed.`);
        window.dispatchEvent(new CustomEvent('erp-voice-refresh'));
        resetWorkflow(idleReadyState());
        return true;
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
        setLastSuccessOp(`Item "${d.name}" created`);
        setCurrentAction(`Item "${d.name}" created`);
        speak(`Product ${d.name} added.`);
        await loadCatalog();
        window.dispatchEvent(new CustomEvent('erp-voice-refresh'));
        resetWorkflow(idleReadyState());
        return true;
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
        setLastSuccessOp(`Stock adjusted for ${d.itemName}`);
        setCurrentAction(`Stock adjusted for ${d.itemName}`);
        speak(`Stock adjusted for ${d.itemName}.`);
        await loadCatalog();
        window.dispatchEvent(new CustomEvent('erp-voice-refresh'));
        resetWorkflow(idleReadyState());
        return true;
      }
      return false;
    } catch (err: unknown) {
      const msg = (err as Error).message || 'Database save failed';
      recordError(msg);
      setState(idleReadyState());
      setCurrentAction('Save failed');
      speak(`Failed to save: ${msg}`);
      return false;
    } finally {
      inFlightSaveRef.current = false;
    }
  }, [idleReadyState, loadCatalog, recordError, resetWorkflow, router, speak]);

  const syncCustomerDraftAndPrompt = useCallback(
    (d: CustomerCreateDraft, speakMissing = true) => {
      const outMode = prefsRef.current.outputMode;
      const formattedDraft: CustomerCreateDraft = {
        ...d,
        name: d.name ? formatOutputByMode(d.name, 'name', outMode) : '',
        address: d.address ? formatOutputByMode(d.address, 'address', outMode) : '',
        notes: d.notes ? formatOutputByMode(d.notes, 'notes', outMode) : '',
      };
      customerDraftRef.current = formattedDraft;
      lastFormKindRef.current = 'customer_create';
      setActiveWorkflow('customer_create');
      setCurrentTask('Create Customer');

      // Always reflect live fields inside the real Customers modal
      dispatchVoiceUIAction({
        type: 'customers:fill_form',
        fields: {
          name: formattedDraft.name,
          phone: formattedDraft.phone,
          cnic: formattedDraft.cnic || '',
          address: formattedDraft.address,
          openingBalancePkr: formattedDraft.openingBalancePkr,
          openingBalanceType: formattedDraft.openingBalanceType ?? 'due',
          notes: formattedDraft.notes || '',
        },
      });
      if (formattedDraft.openingBalancePkr > 0 || formattedDraft.openingBalanceType) {
        scrollToNamedField('Opening Balance');
      }

      setPendingPreview({
        title: 'Customer Form Preview',
        lines: [
          { label: 'Name', value: formattedDraft.name || '(Missing)' },
          { label: 'Phone', value: formattedDraft.phone || (skippedFieldsRef.current.has('phone') ? '(Skipped)' : '(Not set)') },
          { label: 'CNIC', value: formattedDraft.cnic || (skippedFieldsRef.current.has('cnic') ? '(Skipped)' : '(Not set)') },
          { label: 'Address', value: formattedDraft.address || (skippedFieldsRef.current.has('address') ? '(Skipped)' : '(Not set)') },
          {
            label: 'Opening Balance',
            value:
              formattedDraft.openingBalancePkr > 0
                ? `${formatPKR(toPaisa(formattedDraft.openingBalancePkr))} (${formattedDraft.openingBalanceType ? formattedDraft.openingBalanceType.toUpperCase() : 'SPECIFY DEBIT/CREDIT'})`
                : skippedFieldsRef.current.has('openingBalancePkr')
                  ? 'PKR 0 (Skipped)'
                  : 'PKR 0',
          },
          { label: 'Notes', value: formattedDraft.notes || (skippedFieldsRef.current.has('notes') ? '(Skipped)' : '(Not set)') },
        ],
      });

      const draftMap: Record<string, unknown> = {
        name: formattedDraft.name,
        phone: formattedDraft.phone,
        cnic: formattedDraft.cnic || '',
        address: formattedDraft.address,
        openingBalancePkr: formattedDraft.openingBalancePkr,
        openingBalanceType: formattedDraft.openingBalanceType || '',
        notes: formattedDraft.notes || '',
      };

      const applicable = getApplicableFields('customer_form', draftMap);
      const nextStates: Record<string, FieldCompletionState> = {};
      for (const f of applicable) {
        if (skippedFieldsRef.current.has(f.key)) {
          nextStates[f.key] = 'SKIPPED';
        } else if (f.key === 'openingBalancePkr' ? Boolean(draftMap[f.key] || formattedDraft.openingBalanceType) : Boolean(draftMap[f.key])) {
          nextStates[f.key] = 'VALUE_ENTERED';
        } else {
          nextStates[f.key] = 'NOT_VISITED';
        }
      }

      const nextMissing = applicable.find((f) => nextStates[f.key] === 'NOT_VISITED');

      if (nextMissing) {
        nextStates[nextMissing.key] = 'ASKED';
        fieldStatesRef.current = nextStates;
        setFieldStates(nextStates);
        activeFieldKeyRef.current = nextMissing.key;
        setState('filling_form');
        setMissingInfo(`${nextMissing.label}${nextMissing.required ? ' (required)' : ' (optional)'}`);
        highlightDomField(nextMissing.domHints);
        if (speakMissing) {
          speak(nextMissing.promptEn);
        }
        return;
      }

      fieldStatesRef.current = nextStates;
      setFieldStates(nextStates);
      activeFieldKeyRef.current = null;
      setMissingInfo('');
      setState('waiting_for_confirmation');
      if (speakMissing) {
        const balDesc =
          formattedDraft.openingBalancePkr > 0
            ? formattedDraft.openingBalanceType === 'advance'
              ? `opening balance ${formattedDraft.openingBalancePkr} rupees Credit, meaning Customer Advance`
              : `opening balance ${formattedDraft.openingBalancePkr} rupees Debit, meaning Customer Owes business (IN DUE)`
            : 'zero opening balance';
        speak(
          `All applicable fields have been completed. Review: Customer Name ${formattedDraft.name}, Phone ${formattedDraft.phone || 'skipped'}, CNIC ${formattedDraft.cnic || 'skipped'}, Address ${formattedDraft.address || 'skipped'}, ${balDesc}, Notes ${formattedDraft.notes || 'skipped'}. Say Confirm and Save to create this customer.`
        );
      }
    },
    [speak]
  );

  const syncVendorDraftAndPrompt = useCallback(
    (d: VendorCreateDraft, speakMissing = true) => {
      vendorDraftRef.current = d;
      setActiveWorkflow('vendor_create');
      setCurrentTask('Create Vendor');

      dispatchVoiceUIAction({
        type: 'vendors:fill_form',
        fields: {
          name: d.name,
          phone: d.phone,
          cnic: d.cnic || '',
          address: d.address,
          openingBalancePkr: d.openingBalancePkr,
          openingBalanceType: d.openingBalanceType ?? 'payable',
          notes: d.notes || '',
        },
      });
      if (d.openingBalancePkr > 0 || d.openingBalanceType) {
        scrollToNamedField('Opening Balance');
      }

      setPendingPreview({
        title: 'Vendor Form Preview',
        lines: [
          { label: 'Name', value: d.name || '(Missing)' },
          { label: 'Phone', value: d.phone || (skippedFieldsRef.current.has('phone') ? '(Skipped)' : '(Not set)') },
          { label: 'CNIC', value: d.cnic || (skippedFieldsRef.current.has('cnic') ? '(Skipped)' : '(Not set)') },
          { label: 'Address', value: d.address || (skippedFieldsRef.current.has('address') ? '(Skipped)' : '(Not set)') },
          {
            label: 'Opening Balance',
            value:
              d.openingBalancePkr > 0
                ? `${formatPKR(toPaisa(d.openingBalancePkr))} (${(d.openingBalanceType || 'payable').toUpperCase()})`
                : 'PKR 0',
          },
          { label: 'Notes', value: d.notes || (skippedFieldsRef.current.has('notes') ? '(Skipped)' : '(Not set)') },
        ],
      });

      const vDraftMap: Record<string, unknown> = {
        name: d.name,
        phone: d.phone,
        cnic: d.cnic || '',
        address: d.address,
        openingBalancePkr: d.openingBalancePkr,
        openingBalanceType: d.openingBalanceType || '',
        notes: d.notes || '',
      };

      const vNext = getApplicableFields('vendor_form', vDraftMap).find((f) => {
        if (skippedFieldsRef.current.has(f.key)) return false;
        const val = vDraftMap[f.key];
        if (f.key === 'openingBalancePkr') return !val && !d.openingBalanceType;
        return !val;
      });

      if (vNext) {
        activeFieldKeyRef.current = vNext.key;
        setState('filling_form');
        setMissingInfo(`${vNext.label}${vNext.required ? ' (required)' : ' (optional)'}`);
        highlightDomField(vNext.domHints);
        if (speakMissing) speak(vNext.promptEn);
        return;
      }

      activeFieldKeyRef.current = null;
      setMissingInfo('');
      setState('waiting_for_confirmation');
      if (speakMissing) {
        speak(
          d.openingBalancePkr > 0
            ? `Vendor ${d.name}, opening balance ${d.openingBalancePkr} rupees ${d.openingBalanceType || 'payable'}. Say Confirm and Save.`
            : `Vendor ${d.name} fields complete. Say Confirm and Save.`
        );
      }
    },
    [speak]
  );

  const updateSaleDraftPrompt = useCallback(
    (d: SaleWorkflowDraft) => {
      saleDraftRef.current = d;
      setActiveWorkflow('sale');
      setCurrentTask('Create Sale');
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

      setPendingPreview({
        title: 'Sale Invoice Preview',
        lines: [
          { label: 'Customer', value: d.customerName || '(Missing)' },
          ...d.items.map((it) => ({
            label: `${it.name} (${it.qty} ${it.unitName})`,
            value: `${formatPKR(Math.round(it.qty * it.ratePaisa))} @ ${formatPKR(it.ratePaisa)}`,
          })),
          ...(d.discountPkr > 0 ? [{ label: 'Discount', value: formatPKR(toPaisa(d.discountPkr)) }] : []),
          { label: 'Grand Total', value: formatPKR(totalPaisa) },
          { label: 'Paid', value: formatPKR(paidPaisa) },
          { label: 'Due', value: formatPKR(duePaisa) },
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
      speak(`Total sale is ${Math.round(totalPaisa / 100)} rupees. Confirm this sale?`);
    },
    [speak]
  );

  // Execute a single atomic step; returns 'continue' | 'stop_queue' | 'wait_discard'
  const executeSingleClause = useCallback(
    async (rawCmd: string, hasMoreClauses: boolean): Promise<'continue' | 'stop_queue' | 'wait_discard'> => {
      const cmd = normalizeRomanUrduPhonetics(rawCmd);
      setInterpretedCommand(cmd);

      // 1. Global controls
      const ctrl = detectGlobalControl(cmd);
      if (ctrl === 'STOP_PERMANENT') {
        conversationActiveRef.current = false;
        setConversationActive(false);
        recorderRef.current?.stop();
        setMicRunning(false);
        setState('disabled');
        setCurrentAction('Voice assistant disabled');
        const next = { ...prefsRef.current, enabled: false };
        setPrefs(next);
        localStorage.setItem(PREF_STORAGE_KEY, JSON.stringify(next));
        speak('Voice assistant turned off.');
        return 'stop_queue';
      }
      if (ctrl === 'PAUSE') {
        recorderRef.current?.stop();
        setMicRunning(false);
        setState('paused');
        setCurrentAction('Listening paused');
        speak('Listening paused.');
        return 'stop_queue';
      }
      if (ctrl === 'REPEAT') {
        if (lastReplyRef.current) speak(lastReplyRef.current);
        return 'stop_queue';
      }
      if (ctrl === 'CLEAR_CONVERSATION') {
        setHistory([]);
        setTranscript('');
        setFinalTranscript('');
        resetWorkflow(idleReadyState());
        speak('Conversation cleared.');
        return 'stop_queue';
      }
      if (ctrl === 'CANCEL') {
        dispatchVoiceUIAction({ type: 'customers:cancel_form' });
        dispatchVoiceUIAction({ type: 'vendors:cancel_form' });
        resetWorkflow(idleReadyState());
        setCurrentAction('Cancelled current task');
        speak('Current task cancelled.');
        return 'continue';
      }
      if (ctrl === 'GO_BACK') {
        setState('navigating');
        setCurrentAction('Going back');
        router.back();
        await delay(250);
        speak('Going back.');
        setState(idleReadyState());
        return 'continue';
      }
      if (ctrl === 'OPEN_DASHBOARD') {
        await navigateAndWait('/dashboard', 'Dashboard');
        setLastSuccessOp('Opened Dashboard');
        speak('Dashboard opened.');
        setState(idleReadyState());
        return 'continue';
      }
      if (ctrl === 'REOPEN_FORM') {
        const last = lastFormKindRef.current;
        if (last === 'vendor_create') {
          await navigateAndWait('/vendors', 'Vendors');
          dispatchVoiceUIAction({ type: 'vendors:open_add', reset: false });
          speak('Reopened the Vendor form.');
        } else {
          await navigateAndWait('/customers', 'Customers');
          dispatchVoiceUIAction({ type: 'customers:open_add', reset: false });
          speak('Reopened the Customer form.');
        }
        return 'continue';
      }
      if (ctrl === 'RESET_FORM') {
        skippedFieldsRef.current.clear();
        fieldStatesRef.current = {};
        setFieldStates({});
        if (workflowRef.current === 'vendor_create' || pathnameRef.current === '/vendors') {
          dispatchVoiceUIAction({ type: 'vendors:open_add', reset: true });
          const blank: VendorCreateDraft = { name: '', phone: '', cnic: '', address: '', openingBalancePkr: 0, openingBalanceType: null, notes: '' };
          syncVendorDraftAndPrompt(blank, true);
        } else {
          dispatchVoiceUIAction({ type: 'customers:open_add', reset: true });
          const blank: CustomerCreateDraft = { name: '', phone: '', cnic: '', address: '', openingBalancePkr: 0, openingBalanceType: null, notes: '' };
          syncCustomerDraftAndPrompt(blank, true);
        }
        return 'stop_queue';
      }
      if (ctrl === 'HELP') {
        speak('I am listening continuously. Say Open customers, Click Add New Customer, Create customer Nasr, Scroll down, Form check karo, Save customer, Open vendors, Add diesel expense, or Voice off.');
        setState(idleReadyState());
        return 'stop_queue';
      }

      // 1a. Pending partial phone number clarification (never loop repeatedly on Contact Number!)
      if (pendingPhoneClarifyRef.current) {
        const pendingPh = pendingPhoneClarifyRef.current;
        const lowerPh = cmd.toLowerCase();
        if (/\b(accept|yes|keep|haan|ji|ok|okay|thik)\b/i.test(lowerPh)) {
          pendingPhoneClarifyRef.current = null;
          setClarifyOptions([]);
          if (pendingPh.workflow === 'customer_create') {
            const cur = customerDraftRef.current || { name: '', phone: '', cnic: '', address: '', openingBalancePkr: 0, openingBalanceType: null, notes: '' };
            syncCustomerDraftAndPrompt({ ...cur, phone: pendingPh.candidatePhone }, !hasMoreClauses);
          } else {
            const cur = vendorDraftRef.current || { name: '', phone: '', cnic: '', address: '', openingBalancePkr: 0, openingBalanceType: null, notes: '' };
            syncVendorDraftAndPrompt({ ...cur, phone: pendingPh.candidatePhone }, !hasMoreClauses);
          }
          return 'continue';
        }
        if (/\b(skip|chhod|nahi)\b/i.test(lowerPh)) {
          pendingPhoneClarifyRef.current = null;
          setClarifyOptions([]);
          skippedFieldsRef.current.add('phone');
          if (pendingPh.workflow === 'customer_create' && customerDraftRef.current) {
            syncCustomerDraftAndPrompt({ ...customerDraftRef.current, phone: '' }, true);
          } else if (pendingPh.workflow === 'vendor_create' && vendorDraftRef.current) {
            syncVendorDraftAndPrompt({ ...vendorDraftRef.current, phone: '' }, true);
          }
          return 'stop_queue';
        }
        // User dictated a corrected phone number -> clear pending prompt and process normally below
        pendingPhoneClarifyRef.current = null;
        setClarifyOptions([]);
      }

      // 1b. Pending phonetic name clarification resolution ("Did you say Ibrahim or Prime?")
      if (pendingNameClarifyRef.current) {
        const pending = pendingNameClarifyRef.current;
        const cleanAns = cmd.replace(/[.,!?۔]+$/g, '').trim();
        const lowerAns = cleanAns.toLowerCase();
        const picked = pending.candidates.find((c) => lowerAns.includes(c.toLowerCase()));
        const chosen = picked || (lowerAns.length >= 2 && !/\b(repeat|what|cancel)\b/i.test(lowerAns) ? cleanAns : '');
        if (chosen) {
          pendingNameClarifyRef.current = null;
          setClarifyOptions([]);
          if (pending.workflow === 'customer_create') {
            const cur = customerDraftRef.current || { name: '', phone: '', cnic: '', address: '', openingBalancePkr: 0, openingBalanceType: null, notes: '' };
            syncCustomerDraftAndPrompt({ ...cur, name: chosen }, true);
          } else {
            const cur = vendorDraftRef.current || { name: '', phone: '', cnic: '', address: '', openingBalancePkr: 0, openingBalanceType: null, notes: '' };
            syncVendorDraftAndPrompt({ ...cur, name: chosen }, true);
          }
          return 'stop_queue';
        }
      }

      // 1c. Field-by-field guide controls: Skip, Previous Field, Explain Field, Explain Balance
      const fieldNav = detectFieldNavigationCommand(cmd);
      if (fieldNav && (workflowRef.current === 'customer_create' || workflowRef.current === 'vendor_create' || workflowRef.current === 'sale' || workflowRef.current === 'expense')) {
        const formId =
          workflowRef.current === 'customer_create'
            ? 'customer_form'
            : workflowRef.current === 'vendor_create'
              ? 'vendor_form'
              : workflowRef.current === 'sale'
                ? 'sale_form'
                : 'expense_form';
        const schema = getFormSchemaById(formId);

        if (fieldNav === 'explain_balance') {
          const balField = schema?.fields.find((f) => f.key === 'openingBalancePkr' || f.key === 'openingBalanceType' || f.key === 'payment');
          if (balField) {
            highlightDomField(balField.domHints);
            speak(balField.financialExplanation || balField.explanationEn);
            return 'stop_queue';
          }
        }
        if (fieldNav === 'explain_field') {
          const curF = schema?.fields.find((f) => f.key === activeFieldKeyRef.current) || schema?.fields[0];
          if (curF) {
            highlightDomField(curF.domHints);
            speak(`${curF.label}: ${curF.financialExplanation || curF.explanationEn} ${curF.promptEn}`);
            return 'stop_queue';
          }
        }
        if (fieldNav === 'skip' && activeFieldKeyRef.current) {
          const fMeta = schema?.fields.find((f) => f.key === activeFieldKeyRef.current);
          if (fMeta?.required) {
            speak(`${fMeta.label} is a required field and cannot be skipped. ${fMeta.promptEn}`);
            return 'stop_queue';
          }
          skippedFieldsRef.current.add(activeFieldKeyRef.current);
          setCurrentAction(`Skipped ${fMeta?.label || activeFieldKeyRef.current}`);
          if (workflowRef.current === 'customer_create' && customerDraftRef.current) {
            syncCustomerDraftAndPrompt(customerDraftRef.current, true);
          } else if (workflowRef.current === 'vendor_create' && vendorDraftRef.current) {
            syncVendorDraftAndPrompt(vendorDraftRef.current, true);
          }
          return 'stop_queue';
        }
        if (fieldNav === 'previous_field' && schema) {
          const idx = schema.fields.findIndex((f) => f.key === activeFieldKeyRef.current);
          const prevIdx = idx > 0 ? idx - 1 : Math.max(0, schema.fields.length - 1);
          const prevField = schema.fields[prevIdx];
          if (prevField) {
            skippedFieldsRef.current.delete(prevField.key);
            activeFieldKeyRef.current = prevField.key;
            highlightDomField(prevField.domHints);
            setState('filling_form');
            setMissingInfo(prevField.label);
            speak(`Going back to ${prevField.label}. ${prevField.promptEn}`);
            return 'stop_queue';
          }
        }
      }

      // 1d. Scroll command (modal-first, then main workspace container)
      const scrollDir = detectScrollCommand(cmd);
      if (scrollDir) {
        const res = performVoiceScroll(scrollDir);
        setCurrentAction(`Scrolled ${scrollDir} (${res.target})`);
        setLastSuccessOp(`Scrolled ${scrollDir}`);
        if (!hasMoreClauses) speak(`Scrolled ${scrollDir}.`);
        return 'continue';
      }

      // 1c. Form review & complete verification command ("Form check karo" / "Review customer form")
      if (detectFormReviewCommand(cmd)) {
        scrollToNamedField('Opening Balance');
        if (workflowRef.current === 'customer_create' && customerDraftRef.current) {
          const d = customerDraftRef.current;
          if (d.name && (!d.openingBalancePkr || d.openingBalanceType)) {
            setState('waiting_for_confirmation');
          }
          speak(
            `Customer form review: Name ${d.name || 'missing'}, Phone ${d.phone || 'skipped'}, CNIC ${d.cnic || 'skipped'}, Address ${d.address || 'skipped'}, Opening balance ${d.openingBalancePkr} rupees ${d.openingBalanceType || 'not set'}, Notes ${d.notes || 'skipped'}. ${hasMoreClauses ? 'Proceeding.' : 'Shall I confirm and save?'}`
          );
          return hasMoreClauses ? 'continue' : 'stop_queue';
        }
        if (workflowRef.current === 'vendor_create' && vendorDraftRef.current) {
          const d = vendorDraftRef.current;
          if (d.name) setState('waiting_for_confirmation');
          speak(
            `Vendor form review: Name ${d.name || 'missing'}, Phone ${d.phone || 'skipped'}, Address ${d.address || 'skipped'}, Opening balance ${d.openingBalancePkr} rupees ${d.openingBalanceType || 'payable'}. ${hasMoreClauses ? 'Proceeding.' : 'Say confirm and save to proceed.'}`
          );
          return hasMoreClauses ? 'continue' : 'stop_queue';
        }
        if (workflowRef.current === 'sale' && saleDraftRef.current) {
          const d = saleDraftRef.current;
          speak(
            `Sale preview: Customer ${d.customerName || 'missing'}, ${d.items.length} item(s). ${d.items.map((i) => `${i.qty} ${i.name}`).join(', ')}.`
          );
          return 'stop_queue';
        }
        if (workflowRef.current === 'expense' && expenseDraftRef.current) {
          const d = expenseDraftRef.current;
          speak(`Expense preview: ${d.categoryName || 'Uncategorized'}, ${d.amountPkr} rupees via ${d.method}.`);
          return 'stop_queue';
        }
        speak('There is no active form to review right now.');
        return 'stop_queue';
      }

      // 2. Discard-form confirmation handling
      if (workflowRef.current === 'discard_confirm') {
        if (isExplicitConfirmation(cmd)) {
          dispatchVoiceUIAction({ type: 'customers:cancel_form' });
          dispatchVoiceUIAction({ type: 'vendors:cancel_form' });
          const remaining = [...pendingAfterDiscardRef.current];
          resetWorkflow(idleReadyState());
          speak('Form discarded.');
          for (const nextClause of remaining) {
            await executeSingleClause(nextClause, false);
          }
          return 'stop_queue';
        }
        if (isExplicitRejection(cmd)) {
          pendingAfterDiscardRef.current = [];
          setActiveWorkflow(activeFormRef.current.page === '/vendors' ? 'vendor_create' : 'customer_create');
          setState(idleReadyState());
          speak('Keeping the current form open.');
          return 'stop_queue';
        }
      }

      // 3. Cancel active form ("Cancel this", "Cancel this form", "Is form ko band kar do")
      if (/\b(cancel\s+(?:this(?:\s+form)?|form|it)|close\s+(?:this\s+)?form|is\s+form\s+ko\s+band\s+kar(?:\s*do)?)\b/i.test(cmd)) {
        const hasUnsaved =
          activeFormRef.current.isDirty ||
          Boolean(
            (customerDraftRef.current && (customerDraftRef.current.name || customerDraftRef.current.phone || customerDraftRef.current.address)) ||
              (vendorDraftRef.current && (vendorDraftRef.current.name || vendorDraftRef.current.phone)) ||
              (saleDraftRef.current && saleDraftRef.current.items.length > 0)
          );

        if (hasUnsaved) {
          setActiveWorkflow('discard_confirm');
          setState('waiting_for_confirmation');
          setMissingInfo('Discard unsaved form?');
          setPendingPreview({
            title: 'Unsaved Form Changes',
            lines: [{ label: 'Action', value: 'Discard unsaved form data?' }],
          });
          speak('The form contains unsaved data. Should I discard it?');
          return 'wait_discard';
        }
        dispatchVoiceUIAction({ type: 'customers:cancel_form' });
        dispatchVoiceUIAction({ type: 'vendors:cancel_form' });
        resetWorkflow(idleReadyState());
        speak('Form closed.');
        return 'continue';
      }

      // 4. Explicit Save Customer / Save Vendor / Confirm Transaction
      if (/\b(save\s+(?:this\s+)?customer|customer\s+save\s+kar(?:\s*do)?)\b/i.test(cmd)) {
        const d = customerDraftRef.current;
        if (!d || !d.name) {
          speak('Please tell me the customer name first before saving.');
          return 'stop_queue';
        }
        if (d.openingBalancePkr > 0 && !d.openingBalanceType) {
          setState('filling_form');
          speak('Is this opening balance an amount the customer owes us, or an advance or credit belonging to the customer?');
          return 'stop_queue';
        }
        if (d.openingBalancePkr > 0 && stateRef.current !== 'waiting_for_confirmation') {
          setState('waiting_for_confirmation');
          speak(`Opening balance is ${d.openingBalancePkr} rupees ${d.openingBalanceType}. Confirm saving?`);
          return 'stop_queue';
        }
        workflowRef.current = 'customer_create';
        await commitActiveWorkflow();
        return 'continue';
      }

      if (/\b(save\s+(?:this\s+)?vendor|vendor\s+save\s+kar(?:\s*do)?)\b/i.test(cmd)) {
        if (!vendorDraftRef.current?.name) {
          speak('Please tell me the vendor name first.');
          return 'stop_queue';
        }
        workflowRef.current = 'vendor_create';
        await commitActiveWorkflow();
        return 'continue';
      }

      if (stateRef.current === 'waiting_for_confirmation' && workflowRef.current !== 'none') {
        if (isExplicitConfirmation(cmd)) {
          await commitActiveWorkflow();
          return 'continue';
        }
        if (isExplicitRejection(cmd)) {
          dispatchVoiceUIAction({ type: 'customers:cancel_form' });
          dispatchVoiceUIAction({ type: 'vendors:cancel_form' });
          resetWorkflow(idleReadyState());
          speak('Cancelled.');
          return 'stop_queue';
        }
      } else if (
        /\b(confirm\s+and\s+save|save\s+and\s+confirm|ab\s+confirm\s+and\s+save)\b/i.test(cmd) &&
        workflowRef.current !== 'none'
      ) {
        if (workflowRef.current === 'customer_create' && customerDraftRef.current) {
          const d = customerDraftRef.current;
          if (!d.name) {
            speak('Customer name is still required before saving.');
            return 'stop_queue';
          }
          if (d.openingBalancePkr > 0 && !d.openingBalanceType) {
            speak('Please specify whether the opening balance is debit or credit before saving.');
            return 'stop_queue';
          }
          await commitActiveWorkflow();
          return 'continue';
        }
        if (workflowRef.current === 'vendor_create' && vendorDraftRef.current?.name) {
          await commitActiveWorkflow();
          return 'continue';
        }
      }

      // 5. Button: "Click Add New Customer" / "Add New Customer button par click karo" / "Create another customer"
      if (/\b(click\s+(?:add\s+new\s+customer|add\s+customer)|add\s+new\s+customer\s+(?:button|kholo)|create\s+another\s+customer)\b/i.test(cmd)) {
        skippedFieldsRef.current.clear();
        await navigateAndWait('/customers', 'Customers');
        const blank: CustomerCreateDraft = { name: '', phone: '', cnic: '', address: '', openingBalancePkr: 0, openingBalanceType: null, notes: '' };
        const maybeNamed = /\bnamed\b|\bname\b|\bnaam\b/i.test(cmd) ? extractCustomerFields(cmd, blank) : blank;
        dispatchVoiceUIAction({ type: 'customers:open_add', reset: true });
        await delay(120);
        if (maybeNamed.name) {
          syncCustomerDraftAndPrompt(maybeNamed, !hasMoreClauses);
        } else {
          customerDraftRef.current = blank;
          activeFieldKeyRef.current = 'name';
          setActiveWorkflow('customer_create');
          setCurrentTask('Create Customer');
          setCurrentForm('Add Customer');
          setState('filling_form');
          setMissingInfo('Customer Name (required)');
          setLastSuccessOp('Opened Add New Customer form');
          highlightDomField(['Customer Name']);
          if (!hasMoreClauses) {
            speak(
              getFormSchemaById('customer_form')?.introPrompt ||
                'Add New Customer form is open. First field: Customer Name. Please tell me the customer full name.'
            );
          }
        }
        return 'continue';
      }

      // 6. Button: "Click Add New Vendor" / "Create a new vendor" / "Create another vendor"
      if (/\b(click\s+(?:add\s+new\s+vendor|add\s+vendor)|(?:create|add)\s+(?:a\s+new|another)\s+vendor)\b/i.test(cmd)) {
        skippedFieldsRef.current.clear();
        await navigateAndWait('/vendors', 'Vendors');
        const blank: VendorCreateDraft = { name: '', phone: '', cnic: '', address: '', openingBalancePkr: 0, openingBalanceType: null, notes: '' };
        const maybeNamed = /\bnamed\b|\bname\b|\bnaam\b/i.test(cmd) ? extractVendorFields(cmd, blank) : blank;
        dispatchVoiceUIAction({ type: 'vendors:open_add', reset: true });
        await delay(120);
        if (maybeNamed.name) {
          syncVendorDraftAndPrompt(maybeNamed, !hasMoreClauses);
        } else {
          vendorDraftRef.current = blank;
          activeFieldKeyRef.current = 'name';
          setActiveWorkflow('vendor_create');
          setCurrentTask('Create Vendor');
          setCurrentForm('Add Vendor');
          setState('filling_form');
          setMissingInfo('Vendor Name (required)');
          highlightDomField(['Vendor Name']);
          if (!hasMoreClauses) {
            speak(
              getFormSchemaById('vendor_form')?.introPrompt ||
                'Add New Vendor form is open. First field: Vendor Name.'
            );
          }
        }
        return 'continue';
      }

      // 7. Create a new customer (with or without inline fields)
      if (/\b(create|new|add)\s+(a\s+)?(?:new\s+)?customer\b|\bnaya\s+customer\s+(?:add\s+karo|banao)\b|\bcustomer\s+banao\b|\badd\s+.+\s+as\s+(a\s+)?customer\b/i.test(cmd)) {
        skippedFieldsRef.current.clear();
        await navigateAndWait('/customers', 'Customers');
        dispatchVoiceUIAction({ type: 'customers:open_add', reset: true });
        await delay(120);
        const cleaned = cmd.replace(/\b(as\s+a\s+customer|create\s+(?:a\s+)?(?:new\s+)?customer|add\s+(?:a\s+)?(?:new\s+)?customer|naya\s+customer\s+(?:add\s+karo|banao))\b/gi, '').trim();
        const extracted = extractCustomerFields(cleaned);
        if (!extracted.name) {
          customerDraftRef.current = { name: '', phone: '', cnic: '', address: '', openingBalancePkr: 0, openingBalanceType: null, notes: '' };
          activeFieldKeyRef.current = 'name';
          setActiveWorkflow('customer_create');
          setCurrentTask('Create Customer');
          setCurrentForm('Add Customer');
          setState('filling_form');
          setMissingInfo('Customer Name (required)');
          highlightDomField(['Customer Name']);
          if (!hasMoreClauses) {
            speak(
              getFormSchemaById('customer_form')?.introPrompt ||
                'Add New Customer form is open. First field: Customer Name.'
            );
          }
        } else {
          syncCustomerDraftAndPrompt(extracted, !hasMoreClauses);
        }
        return 'continue';
      }

      // 8. Customer Form Field Entry when customer_create or on /customers modal open
      if (
        (workflowRef.current === 'customer_create' || (activeFormRef.current.isOpen && activeFormRef.current.page === '/customers')) &&
        !/\b(vendor|sale|purchase|expense|open\s+|go\s+to\s+|scroll\s+|confirm\s+and\s+save|save\s+(?:this\s+)?customer|cancel\s+)\b/i.test(cmd)
      ) {
        const current = customerDraftRef.current || {
          name: '',
          phone: '',
          cnic: '',
          address: '',
          openingBalancePkr: 0,
          openingBalanceType: null,
          notes: '',
        };
        const activeKey = activeFieldKeyRef.current;

        // Check if user answered directly for the currently prompted field OR used explicit field prefixes
        const hasExplicitKeyword =
          /\b(name|named|naam|phone|number|cnic|address|email|opening|balance|debit|credit|due|advance|notes?|udhaar|jama|nahi\s+hai|skip)\b|^\s*03\d{9}\s*$/i.test(
            cmd
          );

        if (activeKey === 'name' && (!hasExplicitKeyword || /\b(name|named|naam)\b/i.test(cmd))) {
          const tempExtracted = extractCustomerFields(cmd, { ...current, name: '' });
          const candidateName = tempExtracted.name || cmd.replace(/[.,!?۔]+$/g, '').trim();
          const check = resolveNameConfidence(candidateName, true);
          if (check.status === 'ambiguous' && check.candidates) {
            pendingNameClarifyRef.current = { workflow: 'customer_create', candidates: check.candidates };
            setClarifyOptions(
              check.candidates.map((cand) => ({
                label: cand,
                onPick: () => {
                  pendingNameClarifyRef.current = null;
                  setClarifyOptions([]);
                  syncCustomerDraftAndPrompt({ ...current, name: cand }, true);
                },
              }))
            );
            setState('filling_form');
            speak(check.clarificationPrompt || `Did you mean ${check.candidates.join(' or ')}? Please repeat the name.`);
            return 'stop_queue';
          }
          if (check.value) {
            syncCustomerDraftAndPrompt({ ...current, name: check.value }, !hasMoreClauses);
            return 'continue';
          }
        }

        if (activeKey === 'address' && !hasExplicitKeyword && cmd.trim().length > 1) {
          syncCustomerDraftAndPrompt({ ...current, address: cmd.replace(/[.,!?۔]+$/g, '').trim() }, !hasMoreClauses);
          return 'continue';
        }

        if (activeKey === 'notes' && !hasExplicitKeyword && cmd.trim().length > 1) {
          syncCustomerDraftAndPrompt({ ...current, notes: cmd.trim() }, !hasMoreClauses);
          return 'continue';
        }

        if (hasExplicitKeyword || activeKey === 'phone' || activeKey === 'cnic' || activeKey === 'openingBalancePkr' || activeKey === 'openingBalanceType') {
          if (/\bemail\b.*\b(nahi|no|skip|none)\b/i.test(cmd)) {
            setCurrentAction('Skipped optional email');
            if (!hasMoreClauses) speak('Email skipped. Continuing form.');
            return 'continue';
          }
          // Explicitly handle "Ab iska CNIC number likho" (focus CNIC without forcing a dummy value)
          if (/^\s*(?:ab\s+)?(?:iska\s+)?cnic(?:\s+number)?\s*(?:likho|enter\s*(?:karo)?)\s*$/i.test(cmd)) {
            activeFieldKeyRef.current = 'cnic';
            highlightDomField(['CNIC']);
            speak('CNIC Number. Please say the 13-digit CNIC number, or say Skip.');
            return 'stop_queue';
          }

          const updated = extractCustomerFields(cmd, current);

          // Prevent "loop on contact number" by checking partial digits explicitly
          if ((activeKey === 'phone' || /\b(phone|contact|number|mobile)\b/i.test(cmd)) && !updated.phone) {
            const phCheck = extractPhoneDetailed(normalizeSpokenText(normalizeRomanUrduPhonetics(cmd)));
            if (phCheck.phone && !phCheck.isComplete) {
              pendingPhoneClarifyRef.current = { workflow: 'customer_create', candidatePhone: phCheck.phone };
              fieldStatesRef.current = { ...fieldStatesRef.current, phone: 'NEEDS_CLARIFICATION' };
              setFieldStates({ ...fieldStatesRef.current });
              const curWithPartial = { ...current, phone: phCheck.phone };
              dispatchVoiceUIAction({
                type: 'customers:fill_form',
                fields: { phone: phCheck.phone },
              });
              customerDraftRef.current = curWithPartial;
              setClarifyOptions([
                {
                  label: `Accept ${phCheck.phone}`,
                  onPick: () => {
                    pendingPhoneClarifyRef.current = null;
                    setClarifyOptions([]);
                    syncCustomerDraftAndPrompt(curWithPartial, true);
                  },
                },
                {
                  label: 'Skip Phone',
                  onPick: () => {
                    pendingPhoneClarifyRef.current = null;
                    setClarifyOptions([]);
                    skippedFieldsRef.current.add('phone');
                    syncCustomerDraftAndPrompt({ ...current, phone: '' }, true);
                  },
                },
              ]);
              speak(`I heard ${phCheck.phone} (${phCheck.digitsCount} digits). Pakistani mobile numbers have 11 digits. Say Accept to keep ${phCheck.phone}, repeat the full number, or say Skip.`);
              return 'stop_queue';
            }
          }

          if (updated.openingBalancePkr > 0 || updated.openingBalanceType) {
            skippedFieldsRef.current.delete('openingBalancePkr');
          }
          if (updated.name) {
            const conf = resolveNameConfidence(updated.name, true);
            if (conf.status === 'ambiguous' && conf.candidates) {
              pendingNameClarifyRef.current = { workflow: 'customer_create', candidates: conf.candidates };
              speak(conf.clarificationPrompt || `Did you say ${conf.candidates.join(' or ')}? Please repeat the name.`);
              return 'stop_queue';
            }
            updated.name = conf.value;
          }
          syncCustomerDraftAndPrompt(updated, !hasMoreClauses);
          return 'continue';
        }
      }

      // 9. Vendor Form Field Entry when vendor_create
      if (
        (workflowRef.current === 'vendor_create' || (activeFormRef.current.isOpen && activeFormRef.current.page === '/vendors')) &&
        !/\b(customer|sale|purchase|expense|open\s+|go\s+to\s+|scroll\s+|confirm\s+and\s+save|save\s+(?:this\s+)?vendor|cancel\s+)\b/i.test(cmd)
      ) {
        const current = vendorDraftRef.current || {
          name: '',
          phone: '',
          cnic: '',
          address: '',
          openingBalancePkr: 0,
          openingBalanceType: null,
          notes: '',
        };
        const activeKey = activeFieldKeyRef.current;
        const hasExplicitKeyword =
          /\b(name|named|naam|phone|number|cnic|address|email|opening|balance|debit|credit|payable|advance|notes?|udhaar|jama|nahi\s+hai|skip)\b|^\s*03\d{9}\s*$/i.test(
            cmd
          );
        if (activeKey === 'name' && !hasExplicitKeyword && cmd.trim().length > 1) {
          const check = resolveNameConfidence(cmd, true);
          if (check.status === 'ambiguous' && check.candidates) {
            pendingNameClarifyRef.current = { workflow: 'vendor_create', candidates: check.candidates };
            speak(check.clarificationPrompt || `Did you say ${check.candidates.join(' or ')}?`);
            return 'stop_queue';
          }
          syncVendorDraftAndPrompt({ ...current, name: check.value }, !hasMoreClauses);
          return 'continue';
        }
        if (activeKey === 'address' && !hasExplicitKeyword && cmd.trim().length > 1) {
          syncVendorDraftAndPrompt({ ...current, address: cmd.replace(/[.,!?۔]+$/g, '').trim() }, !hasMoreClauses);
          return 'continue';
        }
        if (activeKey === 'notes' && !hasExplicitKeyword && cmd.trim().length > 1) {
          syncVendorDraftAndPrompt({ ...current, notes: cmd.trim() }, !hasMoreClauses);
          return 'continue';
        }
        if (hasExplicitKeyword || activeKey === 'phone' || activeKey === 'cnic' || activeKey === 'openingBalancePkr' || activeKey === 'openingBalanceType') {
          if (/\bemail\b.*\b(nahi|no|skip|none)\b/i.test(cmd)) {
            setCurrentAction('Skipped optional email');
            if (!hasMoreClauses) speak('Email skipped.');
            return 'continue';
          }
          const updated = extractVendorFields(cmd, current);
          syncVendorDraftAndPrompt(updated, !hasMoreClauses);
          return 'continue';
        }
      }

      // 10. Printing ("Print this invoice", "Print today's report", "Print cash book")
      if (/\bprint\b/i.test(cmd)) {
        setState('printing');
        if (pathnameRef.current.startsWith('/sales/') && pathnameRef.current !== '/sales') {
          setCurrentAction('Printing invoice');
          dispatchVoiceUIAction({ type: 'print_invoice' });
          setLastSuccessOp('Initiated invoice print');
          speak('Opening print layout for this invoice.');
        } else if (pathnameRef.current === '/finance/expenses') {
          dispatchVoiceUIAction({ type: 'expenses:print_report' });
          setLastSuccessOp('Initiated expense report print');
          speak('Opening expense report print view.');
        } else if (pathnameRef.current === '/reports') {
          dispatchVoiceUIAction({ type: 'reports:print_report' });
          setLastSuccessOp('Initiated report print');
          speak('Opening report print view.');
        } else if (/^\/(customers|vendors)\/\d+\/ledger$/.test(pathnameRef.current)) {
          dispatchVoiceUIAction({ type: 'party_ledger:print' });
          setLastSuccessOp('Initiated statement print');
          speak('Opening ledger statement print view.');
        } else if (pathnameRef.current === '/finance/cash') {
          dispatchVoiceUIAction({ type: 'cash:print_book' });
          setLastSuccessOp('Initiated cash book print');
          speak('Opening cash book print view.');
        } else if (/\b(today'?s?\s+report|sales\s+report|report)\b/i.test(cmd)) {
          await navigateAndWait('/reports', 'Reports');
          dispatchVoiceUIAction({ type: 'reports:select_tab', tab: 'sales' });
          await delay(300);
          dispatchVoiceUIAction({ type: 'reports:print_report' });
          setLastSuccessOp('Initiated sales report print');
          speak('Opening today report print view.');
        } else {
          window.print();
          speak('Print preview opened.');
        }
        setState(idleReadyState());
        return 'continue';
      }

      // 11. Today's Sales / Profit / Cash / Bank Balance queries
      if (/\b(today'?s?\s+(total\s+)?sales|aaj\s+ki\s+sale)\b/i.test(cmd)) {
        const d = await fetch('/api/dashboard').then((r) => r.json());
        const todaySales = Number(d.kpis?.todaySales ?? 0);
        await navigateAndWait('/sales', 'Sales');
        speak(`Today's total sales are ${Math.round(todaySales / 100)} rupees.`);
        setState(idleReadyState());
        return 'continue';
      }
      if (/\b(today'?s?\s+expenses)\b/i.test(cmd)) {
        const today = todayISO();
        const ex = await fetch(`/api/finance/expenses?startDate=${today}&endDate=${today}`).then((r) => r.json());
        const sum = (ex.rows || []).reduce((s: number, r: { amount_paisa: number }) => s + Number(r.amount_paisa || 0), 0);
        await navigateAndWait('/finance/expenses', 'Expenses');
        speak(`Today's total expenses are ${Math.round(sum / 100)} rupees.`);
        setState(idleReadyState());
        return 'continue';
      }
      if (/\b(total\s+profit|profit\s+this\s+month|net\s+profit)\b/i.test(cmd)) {
        const d = await fetch('/api/dashboard').then((r) => r.json());
        const net = Number(d.kpis?.netProfit ?? 0);
        await navigateAndWait('/reports', 'Reports');
        speak(`Net profit this month is ${Math.round(net / 100)} rupees.`);
        setState(idleReadyState());
        return 'continue';
      }

      // 12. Expenses ("Add diesel expense of 3000 in cash")
      if (/\b(add|record|new)\s+(an\s+)?expense\b|\bkharcha\b|\bexpense\s+(?:of|for)\b|\badd\s+diesel\s+expense\b/i.test(cmd)) {
        await navigateAndWait('/finance/expenses', 'Expenses');
        const { draft, unmatchedCategoryName } = extractExpenseFields(cmd, catalogRef.current.expenseCategories);
        expenseDraftRef.current = draft;
        setActiveWorkflow('expense');
        setCurrentTask('Record Expense');
        dispatchVoiceUIAction({
          type: 'expenses:fill_form',
          fields: {
            categoryId: draft.categoryId ?? undefined,
            amountPkr: draft.amountPkr,
            method: draft.method,
            description: draft.description,
          },
        });
        setPendingPreview({
          title: 'Expense Preview',
          lines: [
            { label: 'Category', value: draft.categoryName || unmatchedCategoryName || '(Select)' },
            { label: 'Amount', value: formatPKR(toPaisa(draft.amountPkr)) },
            { label: 'Method', value: draft.method.toUpperCase() },
          ],
        });
        if (draft.categoryId && draft.amountPkr > 0) {
          setState('waiting_for_confirmation');
          speak(`${draft.categoryName} expense of ${draft.amountPkr} rupees in ${draft.method}. Confirm?`);
          return 'stop_queue';
        }
        setState('filling_form');
        speak('Expenses page opened. Please state the expense amount and payment method.');
        return 'continue';
      }

      // 13. Customer Receipt / Advance
      if (/\b(receive|jama|wasool)\b/i.test(cmd) && !/\b(sell|sale|purchase)\b/i.test(cmd)) {
        const norm = normalizeSpokenText(cmd);
        const amtM = norm.match(/\b(\d+(?:\.\d+)?)\b/);
        const amountPkr = amtM ? parseFloat(amtM[1]) : 0;
        const method: 'cash' | 'bank' = /\bbank|online|transfer\b/i.test(cmd) ? 'bank' : 'cash';
        const custMatches = findMatchesForQuery(cmd, catalogRef.current.customers, 'sale');
        const cust = custMatches[0] || null;

        if (!cust || amountPkr <= 0) {
          await navigateAndWait(method === 'bank' ? '/finance/bank-receipts' : '/finance/cash-receipts', 'Receipts');
          speak('Opening receipts. Please say the customer name and amount.');
          setState(idleReadyState());
          return 'continue';
        }
        receiptDraftRef.current = {
          customerId: cust.id,
          customerName: cust.name,
          amountPkr,
          method,
          accountId: method === 'bank' ? (catalogRef.current.bankAccounts[0]?.id ?? 1) : (catalogRef.current.cashAccounts[0]?.id ?? 1),
          remarks: `Voice Receipt: ${cmd}`,
        };
        await navigateAndWait(method === 'bank' ? '/finance/bank-receipts' : '/finance/cash-receipts', 'Receipts');
        await delay(120);
        dispatchVoiceUIAction({
          type: 'vouchers:fill_form',
          fields: {
            partyType: 'customer',
            partyId: cust.id,
            accountId: receiptDraftRef.current.accountId,
            amountPkr,
            remarks: receiptDraftRef.current.remarks,
          },
        });
        setActiveWorkflow('customer_receipt');
        setCurrentTask('Customer Receipt');
        setPendingPreview({
          title: 'Customer Receipt Preview',
          lines: [
            { label: 'Customer', value: cust.name },
            { label: 'Amount', value: formatPKR(toPaisa(amountPkr)) },
            { label: 'Method', value: method.toUpperCase() },
          ],
        });
        setState('waiting_for_confirmation');
        speak(`Receive ${amountPkr} rupees in ${method} from ${cust.name}. Confirm?`);
        return 'stop_queue';
      }

      // 14. Customer Ledger / Balance
      if (/\b(balance|ledger|khata|dues?|baqaya)\b/i.test(cmd) && !/\b(cash balance|bank balance)\b/i.test(cmd)) {
        const custMatches = findMatchesForQuery(cmd, catalogRef.current.customers, 'sale');
        if (custMatches.length > 0) {
          const cust = custMatches[0];
          const lRes = await fetch(`/api/customers/${cust.id}/ledger`).then((r) => r.json());
          const bal = Number(lRes.currentBalancePaisa ?? 0);
          await navigateAndWait(`/customers/${cust.id}/ledger`, `${cust.name} Ledger`);
          speak(`${cust.name} balance is ${Math.round(Math.abs(bal) / 100)} rupees ${bal > 0 ? 'receivable' : bal < 0 ? 'advance' : 'settled'}.`);
          setState(idleReadyState());
          return 'continue';
        }
      }

      // 15. Sale Workflow ("System, create a new sale", "Make a sale", multi-item cart, remove, discount/freight, payments)
      if (/\b(make\s+a\s+sale|new\s+sale|create\s+(?:a\s+)?(?:new\s+)?sale|start\s+(?:a\s+)?(?:new\s+)?sale|sell|sale\s+karo|sale\s+banao)\b/i.test(cmd) || workflowRef.current === 'sale') {
        if (pathnameRef.current !== '/pos' && pathnameRef.current !== '/voice-pos') {
          await navigateAndWait('/pos', 'Manual POS');
        }
        const parsed = parseVoiceCommand(cmd, {
          customers: catalogRef.current.customers,
          vendors: catalogRef.current.vendors,
          items: catalogRef.current.items,
        });
        const existing = saleDraftRef.current || {
          draftId: `voice-sale-${Date.now()}`,
          customerId: null,
          customerName: '',
          items: [],
          discountPkr: 0,
          freightPkr: 0,
          cashPaidPkr: 0,
          bankPaidPkr: 0,
          creditExplicit: false,
          cashExplicit: false,
        };
        const next: SaleWorkflowDraft = {
          ...existing,
          items: [...existing.items],
          customerId: parsed.customerMatch?.id ?? existing.customerId,
          customerName: parsed.customerMatch?.name ?? existing.customerName,
        };

        // Support item removal from invoice ("remove Sugar", "Sugar hatao")
        const removeM = cmd.match(/\b(?:remove|delete|hatao)\s+(.+)$/i);
        if (removeM && next.items.length > 0) {
          const targetQ = removeM[1].toLowerCase().trim();
          const beforeCount = next.items.length;
          const removedIds: number[] = [];
          next.items = next.items.filter((it) => {
            const drop = targetQ.includes(it.name.toLowerCase()) || it.name.toLowerCase().includes(targetQ);
            if (drop) removedIds.push(it.itemId);
            return !drop;
          });
          for (const rid of removedIds) {
            dispatchVoiceUIAction({ type: 'pos:remove_item', itemId: rid });
          }
          if (next.items.length < beforeCount) {
            updateSaleDraftPrompt(next);
            return 'continue';
          }
        }

        // Discount / Freight extraction during sale conversation
        const normSale = normalizeSpokenText(cmd);
        const discM = normSale.match(/\bdiscount\s*(?:of|is|:)?\s*(\d+(?:\.\d+)?)\b/i);
        const freightM = normSale.match(/\bfreight\s*(?:of|is|:)?\s*(\d+(?:\.\d+)?)\b/i);
        if (discM) next.discountPkr = parseFloat(discM[1]);
        if (freightM) next.freightPkr = parseFloat(freightM[1]);
        if (discM || freightM) {
          dispatchVoiceUIAction({
            type: 'pos:set_charges',
            discountPkr: next.discountPkr,
            freightPkr: next.freightPkr,
          });
        }

        for (const pi of parsed.items) {
          if (pi.itemMatch) {
            const idx = next.items.findIndex((row) => row.itemId === pi.itemMatch!.id);
            const updatedLine = {
              itemId: pi.itemMatch.id,
              name: pi.itemMatch.name,
              unitName: pi.unit || pi.itemMatch.unitName || 'Piece',
              qty: pi.quantity || 1,
              ratePaisa: pi.ratePaisa ?? pi.itemMatch.ratePaisa ?? 0,
            };
            if (idx >= 0) next.items[idx] = updatedLine;
            else next.items.push(updatedLine);
          }
        }
        if (parsed.paidPaisa && parsed.paidPaisa > 0) {
          if (parsed.paymentMethod === 'bank') {
            next.bankPaidPkr = parsed.paidPaisa / 100;
            next.cashPaidPkr = 0;
          } else {
            next.cashPaidPkr = parsed.paidPaisa / 100;
          }
        }
        if (parsed.paymentMethod === 'credit') {
          next.creditExplicit = true;
          next.cashPaidPkr = 0;
          next.bankPaidPkr = 0;
        }
        if (parsed.paymentMethod === 'cash') next.cashExplicit = true;
        if (next.customerId) dispatchVoiceUIAction({ type: 'pos:set_customer', customerId: next.customerId });
        for (const it of next.items) {
          dispatchVoiceUIAction({ type: 'pos:add_item', itemId: it.itemId, qty: it.qty, ratePkr: it.ratePaisa / 100 });
        }
        if (next.cashPaidPkr > 0 || next.bankPaidPkr > 0 || next.creditExplicit) {
          dispatchVoiceUIAction({
            type: 'pos:set_payment',
            cashPaidPkr: next.cashPaidPkr,
            bankPaidPkr: next.bankPaidPkr,
            credit: next.creditExplicit,
          });
        }
        updateSaleDraftPrompt(next);
        return 'continue';
      }

      // 16. Purchase Workflow
      if (/\b(purchase|khareed|buy)\b/i.test(cmd) || workflowRef.current === 'purchase') {
        if (pathnameRef.current !== '/purchases/new') {
          await navigateAndWait('/purchases/new', 'New Purchase');
        }
        const parsed = parseVoiceCommand(cmd, {
          customers: catalogRef.current.customers,
          vendors: catalogRef.current.vendors,
          items: catalogRef.current.items,
        });
        const existing = purchaseDraftRef.current || {
          draftId: `voice-pur-${Date.now()}`,
          vendorId: null,
          vendorName: '',
          items: [],
          cashPaidPkr: 0,
          bankPaidPkr: 0,
          creditExplicit: false,
        };
        const draft: PurchaseWorkflowDraft = {
          ...existing,
          items: [
            ...existing.items,
            ...parsed.items
              .filter((i) => i.itemMatch)
              .map((i) => ({
                itemId: i.itemMatch!.id,
                name: i.itemMatch!.name,
                unitName: i.unit || i.itemMatch!.unitName || 'Piece',
                qty: i.quantity || 1,
                ratePaisa: i.ratePaisa ?? i.itemMatch!.ratePaisa ?? 0,
              })),
          ],
          vendorId: parsed.vendorMatch?.id ?? existing.vendorId,
          vendorName: parsed.vendorMatch?.name ?? existing.vendorName,
          cashPaidPkr: parsed.paidPaisa ? parsed.paidPaisa / 100 : existing.cashPaidPkr,
          creditExplicit: parsed.paymentMethod === 'credit' || existing.creditExplicit,
        };
        if (draft.vendorId) dispatchVoiceUIAction({ type: 'purchases:set_vendor', vendorId: draft.vendorId });
        for (const it of draft.items) {
          dispatchVoiceUIAction({ type: 'purchases:add_item', itemId: it.itemId, qty: it.qty, ratePkr: it.ratePaisa / 100 });
        }
        purchaseDraftRef.current = draft;
        setActiveWorkflow('purchase');
        setCurrentTask('Create Purchase');
        const total = draft.items.reduce((s, it) => s + Math.round(it.qty * it.ratePaisa), 0);
        if (draft.vendorId && draft.items.length > 0 && total > 0) {
          setPendingPreview({
            title: 'Purchase Preview',
            lines: [
              { label: 'Vendor', value: draft.vendorName },
              ...draft.items.map((it) => ({
                label: `${it.name} (${it.qty} ${it.unitName})`,
                value: formatPKR(Math.round(it.qty * it.ratePaisa)),
              })),
              { label: 'Total', value: formatPKR(total) },
            ],
          });
          setState('waiting_for_confirmation');
          speak(`Purchase from ${draft.vendorName}, total ${Math.round(total / 100)} rupees. Confirm purchase?`);
          return 'stop_queue';
        }
        setState('filling_form');
        speak('New purchase form is open. Please specify vendor, item, quantity, and price.');
        return 'continue';
      }

      // 16b. Cash / Bank Transfer Workflow
      if (/\b(transfer|deposit|withdraw)\b/i.test(cmd) && /\d/.test(normalizeSpokenText(cmd))) {
        const norm = normalizeSpokenText(cmd);
        const amtM = norm.match(/\b(\d+(?:\.\d+)?)\b/);
        const amountPkr = amtM ? parseFloat(amtM[1]) : 0;
        const fromCash = /\bfrom\s+cash\b|\bcash\s+(?:drawer\s+)?to\s+bank\b|\bdeposit\b/i.test(cmd);
        const fromBank = /\bfrom\s+bank\b|\bwithdraw\b|\bbank\s+to\s+cash\b/i.test(cmd);
        const cashId = catalogRef.current.cashAccounts[0]?.id ?? 1;
        const bankId = catalogRef.current.bankAccounts[0]?.id ?? 1;
        if (amountPkr > 0 && (fromCash || fromBank)) {
          await navigateAndWait('/finance/transfers', 'Transfers');
          const d: TransferWorkflowDraft = {
            fromType: fromBank ? 'bank' : 'cash',
            fromAccountId: fromBank ? bankId : cashId,
            fromName: fromBank ? (catalogRef.current.bankAccounts[0]?.bank_name || 'Bank') : (catalogRef.current.cashAccounts[0]?.name || 'Cash Drawer'),
            toType: fromBank ? 'cash' : 'bank',
            toAccountId: fromBank ? cashId : bankId,
            toName: fromBank ? (catalogRef.current.cashAccounts[0]?.name || 'Cash Drawer') : (catalogRef.current.bankAccounts[0]?.bank_name || 'Bank'),
            amountPkr,
            description: `Voice Transfer: ${cmd}`,
          };
          transferDraftRef.current = d;
          setActiveWorkflow('transfer');
          setCurrentTask('Fund Transfer');
          setPendingPreview({
            title: 'Fund Transfer Preview',
            lines: [
              { label: 'From', value: d.fromType.toUpperCase() },
              { label: 'To', value: d.toType.toUpperCase() },
              { label: 'Amount', value: formatPKR(toPaisa(amountPkr)) },
            ],
          });
          setState('waiting_for_confirmation');
          speak(`Transfer ${amountPkr} rupees from ${d.fromType} to ${d.toType}. Confirm transfer?`);
          return 'stop_queue';
        }
      }

      // 17. Direct Page Navigation (English, Urdu, Roman Urdu, Mixed) — with Unsaved Form Guard!
      const nav = matchDirectNavigation(cmd);
      if (nav) {
        const hasUnsavedWork =
          activeFormRef.current.isDirty ||
          Boolean(
            (customerDraftRef.current && (customerDraftRef.current.name || customerDraftRef.current.phone || customerDraftRef.current.address || customerDraftRef.current.notes)) ||
              (vendorDraftRef.current && (vendorDraftRef.current.name || vendorDraftRef.current.phone)) ||
              (saleDraftRef.current && saleDraftRef.current.items.length > 0)
          );
        const alreadyCanceled = workflowRef.current === 'none' && !activeFormRef.current.isOpen;
        if (hasUnsavedWork && !alreadyCanceled) {
          pendingAfterDiscardRef.current = [cmd];
          setActiveWorkflow('discard_confirm');
          setState('waiting_for_confirmation');
          setMissingInfo(`Discard unsaved form to open ${nav.label}?`);
          speak(`The current form contains unsaved data. Should I discard changes and open ${nav.label}, or stay here?`);
          return 'stop_queue';
        }

        await navigateAndWait(nav.path, nav.label);
        setLastSuccessOp(`Opened ${nav.label}`);
        if (!hasMoreClauses) speak(`${nav.label} page is open.`);
        setState(idleReadyState());
        return 'continue';
      }

      // 18. Search fallback
      const searchM = cmd.match(/\b(?:search|find)\s+(.+)$/i);
      if (searchM) {
        const q = searchM[1].trim();
        await navigateAndWait(`/search?q=${encodeURIComponent(q)}`, `Search "${q}"`);
        speak(`Searching for ${q}.`);
        setState(idleReadyState());
        return 'continue';
      }

      // 19. Standalone bare number ambiguity guard
      if (
        workflowRef.current === 'none' &&
        !activeFormRef.current.isOpen &&
        /^\s*(?:rupees|rs\.?|pkr)?\s*\d[\d,\s]*(?:\.\d+)?\s*(?:rupees|rs\.?|pkr)?\s*$/i.test(normalizeSpokenText(cmd))
      ) {
        setState(idleReadyState());
        setCurrentAction('Clarification needed for bare amount');
        speak(`You said ${cmd}. What does this amount represent — opening balance, sale, purchase, payment, or expense?`);
        return 'stop_queue';
      }

      setState(idleReadyState());
      setCurrentAction('Command not recognized');
      speak('I did not clearly understand that command. Please repeat or say Help.');
      return 'stop_queue';
    },
    [commitActiveWorkflow, idleReadyState, navigateAndWait, resetWorkflow, router, speak, syncCustomerDraftAndPrompt, syncVendorDraftAndPrompt, updateSaleDraftPrompt]
  );

  const processCommandPipeline = useCallback(
    async (rawInput: string, bypassWakeWord = false) => {
      const trimmed = rawInput.trim();
      if (!trimmed) return;

      setErrorMessage(null);
      setTranscript(trimmed);
      setFinalTranscript((prev) => (prev ? `${prev} ${trimmed}` : trimmed));
      appendHistory('user', trimmed);

      let cmdText = trimmed;
      const isActive = conversationActiveRef.current || workflowRef.current !== 'none';

      if (!bypassWakeWord && !isActive) {
        const wake = detectWakeWord(trimmed);
        if (!wake.detected) {
          return;
        }
        conversationActiveRef.current = true;
        setConversationActive(true);
        setState('wake_word_detected');
        setCurrentTask('Continuous Conversation');
        setCurrentAction('Wake word "SYSTEM" detected');
        if (!wake.commandAfterWakeWord) {
          setState('listening_for_command');
          speak('Yes, I am listening.');
          return;
        }
        cmdText = wake.commandAfterWakeWord;
      } else {
        if (!conversationActiveRef.current) {
          conversationActiveRef.current = true;
          setConversationActive(true);
        }
        const wake = detectWakeWord(trimmed);
        if (wake.detected && wake.commandAfterWakeWord) {
          cmdText = wake.commandAfterWakeWord;
        }
      }

      if (catalogRef.current.items.length === 0 && catalogRef.current.customers.length === 0) {
        await loadCatalog();
      }

      setState('processing_command');

      // Split into ordered sequential clauses
      const clauses = splitSequentialCommands(cmdText);
      const queue: QueuedAction[] = clauses.map((c, idx) => ({
        id: `act-${Date.now()}-${idx}`,
        rawClause: c,
        intent: c.slice(0, 40),
        status: 'pending',
      }));
      setActionQueue(queue);

      for (let i = 0; i < queue.length; i++) {
        queue[i].status = 'running';
        setActionQueue([...queue]);

        const outcome = await executeSingleClause(queue[i].rawClause, i < queue.length - 1);

        if (outcome === 'wait_discard') {
          queue[i].status = 'waiting_for_user';
          pendingAfterDiscardRef.current = clauses.slice(i + 1);
          setActionQueue([...queue]);
          return;
        }
        if (outcome === 'stop_queue') {
          queue[i].status = workflowRef.current !== 'none' ? 'waiting_for_user' : 'completed';
          for (let j = i + 1; j < queue.length; j++) queue[j].status = 'cancelled';
          setActionQueue([...queue]);
          return;
        }
        queue[i].status = 'completed';
        setActionQueue([...queue]);
      }

      if (!isAssistantSpeaking && stateRef.current !== 'waiting_for_confirmation' && stateRef.current !== 'filling_form') {
        setState(idleReadyState());
      }
    },
    [appendHistory, executeSingleClause, idleReadyState, isAssistantSpeaking, loadCatalog, speak]
  );

  const pipelineRef = useRef(processCommandPipeline);
  useEffect(() => {
    pipelineRef.current = processCommandPipeline;
  }, [processCommandPipeline]);

  const startOfflineRecorder = useCallback(async () => {
    setErrorMessage(null);
    setState('initializing');
    setCurrentAction('Starting continuous offline microphone…');

    try {
      const statusRes = await fetch('/api/voice/transcribe').then((r) => (r.ok ? r.json() : null));
      if (statusRes) setEngineStatus(statusRes);
      if (statusRes && !statusRes.available) {
        recordError('Local Whisper model is not ready. Use manual command input below.');
        setState('error');
        return;
      }
    } catch {
      // proceed
    }

    if (!recorderRef.current) {
      recorderRef.current = new OfflineAudioVadRecorder({
        onLevel: (lvl, speaking) => {
          setMicLevel(lvl);
          setIsSpeakingAudio(speaking);
          if (speaking && (stateRef.current === 'waiting_for_next_command' || stateRef.current === 'waiting_for_wake_word')) {
            setState('capturing_command');
          }
        },
        onStateChange: (active) => {
          setMicRunning(active);
          if (active) {
            recoveryAttemptsRef.current = 0;
            setState(idleReadyState());
            setCurrentAction(
              conversationActiveRef.current
                ? 'Active conversation — speak your next command'
                : 'Ready — say "SYSTEM" to activate'
            );
          }
        },
        onError: (code, msg) => {
          recordError(msg);
          setRestartCount((c) => c + 1);
          if ((code === 'track-ended' || code === 'audio-capture') && prefsRef.current.enabled && recoveryAttemptsRef.current < 3) {
            recoveryAttemptsRef.current += 1;
            setState('recovering');
            setCurrentAction(`Recovering microphone session (${recoveryAttemptsRef.current}/3)…`);
            setTimeout(() => {
              if (prefsRef.current.enabled) {
                recorderRef.current?.stop();
                recorderRef.current?.start();
              }
            }, 900);
          } else {
            setState('error');
          }
        },
        onUtteranceReady: (wavBlob) => {
          // Serialize utterance transcription & execution cleanly in FIFO order without blocking mic
          utteranceChainRef.current = utteranceChainRef.current.then(async () => {
            try {
              const fd = new FormData();
              fd.append('audio', wavBlob, 'utterance.wav');
              fd.append('language', prefsRef.current.language);
              if (activeFieldKeyRef.current) {
                fd.append('fieldHint', activeFieldKeyRef.current);
              }
              const res = await fetch('/api/voice/transcribe', { method: 'POST', body: fd });
              if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.error || 'Local transcription failed');
              }
              const data = (await res.json()) as { text?: string };
              const spoken = (data.text || '').trim();
              if (spoken) {
                await pipelineRef.current(spoken, false);
              } else {
                setState(idleReadyState());
              }
            } catch (err: unknown) {
              recordError((err as Error).message);
              // Recover cleanly back to listening — never kill the active session on one bad segment!
              setState(idleReadyState());
            }
          });
        },
      });
    }

    const started = await recorderRef.current.start();
    if (started) {
      setState(idleReadyState());
      setCurrentAction(
        conversationActiveRef.current
          ? 'Active conversation — speak your next command'
          : 'Ready — say "SYSTEM" followed by your command'
      );
    }
  }, [idleReadyState, recordError]);

  // Mount ONCE across the entire application lifetime
  useEffect(() => {
    let saved: VoicePrefs = { enabled: true, ttsEnabled: true, language: 'auto', outputMode: 'preserve' };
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
      if (ttsWatchdogRef.current) clearTimeout(ttsWatchdogRef.current);
      recorderRef.current?.stop();
      SpeechSynthesisService.stop();
    };
  }, [loadCatalog, startOfflineRecorder]);

  const value: VoiceAssistantContextValue = {
    enabled: prefs.enabled,
    ttsEnabled: prefs.ttsEnabled,
    language: prefs.language,
    outputMode: prefs.outputMode,
    fieldStates,
    conversationActive,
    state,
    micRunning,
    micLevel,
    isSpeakingAudio,
    isAssistantSpeaking,
    transcript,
    finalTranscript,
    interpretedCommand,
    currentPage: pathname,
    currentForm,
    currentTask,
    currentAction,
    missingInfo,
    assistantReply,
    errorMessage,
    errorLog,
    restartCount,
    lastSuccessOp,
    activeWorkflow,
    actionQueue,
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
      conversationActiveRef.current = false;
      setConversationActive(false);
      recorderRef.current?.stop();
      SpeechSynthesisService.stop();
      releaseTtsMute();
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
      setCurrentAction('Listening paused (session preserved)');
    },
    resumeListening: async () => {
      await startOfflineRecorder();
    },
    repeatLastResponse: () => {
      if (lastReplyRef.current) speak(lastReplyRef.current);
    },
    clearTranscript: () => {
      setTranscript('');
      setFinalTranscript('');
      setInterpretedCommand('');
      setErrorMessage(null);
    },
    clearConversation: () => {
      setHistory([]);
      setTranscript('');
      setFinalTranscript('');
      resetWorkflow(idleReadyState());
    },
    setLanguage: (language) => {
      const next = { ...prefsRef.current, language };
      setPrefs(next);
      localStorage.setItem(PREF_STORAGE_KEY, JSON.stringify(next));
    },
    setOutputMode: (outputMode) => {
      const next = { ...prefsRef.current, outputMode };
      setPrefs(next);
      localStorage.setItem(PREF_STORAGE_KEY, JSON.stringify(next));
    },
    setTtsEnabled: (ttsEnabled) => {
      if (!ttsEnabled) {
        SpeechSynthesisService.stop();
        releaseTtsMute();
      }
      const next = { ...prefsRef.current, ttsEnabled };
      setPrefs(next);
      localStorage.setItem(PREF_STORAGE_KEY, JSON.stringify(next));
    },
    submitCommand: async (text, bypassWakeWord = true) => {
      await pipelineRef.current(text, bypassWakeWord);
    },
    confirmPending: async () => {
      if (workflowRef.current === 'discard_confirm') {
        await pipelineRef.current('yes discard', true);
      } else {
        await commitActiveWorkflow();
      }
    },
    cancelPending: () => {
      dispatchVoiceUIAction({ type: 'customers:cancel_form' });
      dispatchVoiceUIAction({ type: 'vendors:cancel_form' });
      resetWorkflow(idleReadyState());
      setCurrentAction('Cancelled');
    },
  };

  return <VoiceAssistantContext.Provider value={value}>{children}</VoiceAssistantContext.Provider>;
}
