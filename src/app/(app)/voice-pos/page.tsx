'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import {
  Mic,
  MicOff,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  Info,
  Volume2,
  VolumeX,
  Settings2,
  Activity,
  Trash2,
  Plus,
  XCircle,
  MessageSquare,
  Wifi,
  WifiOff,
  RefreshCw,
  Pause,
  Play,
} from 'lucide-react';
import { PageHeader, Button, Input, Badge, Modal, Toast } from '@/components/ui';
import { ThermalPromptModal, type PrintableSale, type PrintCompany } from '@/components/print/ThermalReceiptModal';
import { formatPKR, toPaisa, fromPaisa, toMilliQty, todayISO } from '@/lib/utils/money';
import type {
  ConversationMessage,
  ConversationStep,
  ParsedVoiceCommand,
  VoiceDiagnostics,
  VoiceLanguage,
  VoiceMode,
  VoiceSessionState,
  VoiceSettings,
} from '@/lib/voice/types';
import { loadVoiceSettings, saveVoiceSettings, DEFAULT_VOICE_SETTINGS } from '@/lib/voice/settings';
import {
  detectBrowserName,
  detectSpeechRecognitionConstructor,
  SpeechSynthesisService,
  VoicePermissionManager,
  VoiceRecognitionService,
  type MappedSpeechError,
  type RecognitionTelemetry,
} from '@/lib/voice/recognition';
import { OfflineAudioVadRecorder } from '@/lib/voice/offline-recorder';
import {
  advanceConversation,
  computeDraftTotals,
  createEmptyDraft,
  type VoiceDraftLineItem,
  type VoiceTransactionDraft,
} from '@/lib/voice/conversation';

const STATE_BADGE: Record<VoiceSessionState, { label: string; color: 'gray' | 'blue' | 'green' | 'yellow' | 'red' }> = {
  idle: { label: 'IDLE — READY', color: 'gray' },
  requesting_permission: { label: 'REQUESTING MIC PERMISSION', color: 'yellow' },
  listening: { label: 'LISTENING', color: 'red' },
  paused: { label: 'PAUSED', color: 'yellow' },
  processing: { label: 'PROCESSING SPEECH', color: 'blue' },
  understanding: { label: 'UNDERSTANDING COMMAND', color: 'blue' },
  confirming: { label: 'CONFIRMATION REQUIRED', color: 'yellow' },
  success: { label: 'SUCCESS', color: 'green' },
  error: { label: 'ERROR', color: 'red' },
  unsupported: { label: 'SPEECH UNSUPPORTED', color: 'gray' },
};

export default function VoicePOSPage() {
  const [settings, setSettings] = useState<VoiceSettings>(DEFAULT_VOICE_SETTINGS);
  const [sessionState, setSessionState] = useState<VoiceSessionState>('idle');
  const [audioActive, setAudioActive] = useState(false);
  const [speechActive, setSpeechActive] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(true);
  const [engineMode, setEngineMode] = useState<'offline-whisper' | 'web-speech-api'>('offline-whisper');
  const [whisperAvailable, setWhisperAvailable] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const offlineRecRef = useRef<OfflineAudioVadRecorder | null>(null);

  const [transcript, setTranscript] = useState('');
  const [finalTranscript, setFinalTranscript] = useState('');
  const [interimText, setInterimText] = useState('');
  const [telemetry, setTelemetry] = useState<RecognitionTelemetry>({
    instanceStatus: 'idle',
    audioCaptureActive: false,
    startedAt: null,
    lastResultAt: null,
    totalResultsCount: 0,
    finalResultsCount: 0,
    interimResultsCount: 0,
    lastRecognizedWords: '',
    lastEndReason: null,
    autoRestartEnabled: true,
  });
  const [statusMsg, setStatusMsg] = useState('Tap the microphone or type a command below');
  const [lastError, setLastError] = useState<MappedSpeechError | null>(null);
  const [lastSuccessAt, setLastSuccessAt] = useState<string | null>(null);
  const [permStatus, setPermStatus] = useState<VoiceDiagnostics['permissionStatus']>('unknown');
  const [hasMicDevice, setHasMicDevice] = useState<boolean | null>(null);

  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' | 'info' } | null>(null);

  // Reference data
  const [customers, setCustomers] = useState<Array<{ id: number; name: string; phone: string }>>([]);
  const [vendors, setVendors] = useState<Array<{ id: number; name: string; phone: string }>>([]);
  const [items, setItems] = useState<
    Array<{ id: number; name: string; unit_name: string; sale_price_paisa: number; purchase_price_paisa: number; current_stock_milli: number }>
  >([]);
  const [bankAccounts, setBankAccounts] = useState<Array<{ id: number; bank_name: string }>>([]);
  const [company, setCompany] = useState<PrintCompany>({ company_name: 'Business ERP' });

  // Parsed command & editable transaction draft
  const [parsed, setParsed] = useState<ParsedVoiceCommand | null>(null);
  const [draft, setDraft] = useState<VoiceTransactionDraft>(() => createEmptyDraft());
  const [idempotencyKey, setIdempotencyKey] = useState<string>('');
  const [editingPreview, setEditingPreview] = useState(true);

  // Conversational mode state
  const [convStep, setConvStep] = useState<ConversationStep>('idle');
  const [convMessages, setConvMessages] = useState<ConversationMessage[]>([]);

  // Success & print state
  const [lastSavedResult, setLastSavedResult] = useState<{
    invoiceNo: string;
    customerName: string;
    totalPaisa: number;
    paidPaisa: number;
    duePaisa: number;
  } | null>(null);
  const [savedSale, setSavedSale] = useState<PrintableSale | null>(null);
  const [savedCustBal, setSavedCustBal] = useState(0);
  const [thermalOpen, setThermalOpen] = useState(false);

  const recServiceRef = useRef<VoiceRecognitionService | null>(null);
  const settingsRef = useRef<VoiceSettings>(settings);
  const convStepRef = useRef<ConversationStep>(convStep);
  const draftRef = useRef<VoiceTransactionDraft>(draft);
  const processCommandRef = useRef<(textOverride?: string) => Promise<void>>(async () => {});

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  useEffect(() => {
    convStepRef.current = convStep;
  }, [convStep]);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  const speakText = useCallback((text: string) => {
    const s = settingsRef.current;
    if (!s.ttsEnabled || !text.trim()) return;
    SpeechSynthesisService.speak(text, {
      lang: s.ttsLang,
      rate: s.ttsRate,
      onStart: () => setIsSpeaking(true),
      onEnd: () => setIsSpeaking(false),
    });
  }, []);

  const loadRefs = useCallback(async () => {
    try {
      const [cu, ve, it, acc, set] = await Promise.all([
        fetch('/api/customers?pageSize=200').then((r) => r.json()),
        fetch('/api/vendors?pageSize=200').then((r) => r.json()),
        fetch('/api/items').then((r) => r.json()),
        fetch('/api/finance/accounts').then((r) => r.json()),
        fetch('/api/settings').then((r) => r.json()),
      ]);
      setCustomers(cu.rows || []);
      setVendors(ve.rows || []);
      setItems(it.rows || []);
      setBankAccounts(acc.bankAccounts || []);
      if (set.settings) setCompany(set.settings);
    } catch {
      // Offline/network errors handled gracefully
    }
  }, []);

  // Load initial settings, refs, online status, and permissions
  useEffect(() => {
    const loaded = loadVoiceSettings();
    setSettings(loaded);
    setDiagnosticsOpen(loaded.diagnosticsOpen);
    loadRefs();

    if (typeof window !== 'undefined') {
      setIsOnline(navigator.onLine);
      const handleOnline = () => setIsOnline(true);
      const handleOffline = () => setIsOnline(false);
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);

      const supported = detectSpeechRecognitionConstructor(window) !== null;
      setSpeechSupported(supported);
      if (!supported) {
        setSessionState('unsupported');
        setStatusMsg('Browser speech recognition is not supported here — use manual text input below (works 100% offline).');
      }

      VoicePermissionManager.queryStatus().then(setPermStatus);
      VoicePermissionManager.hasAudioInputDevice().then(setHasMicDevice);

      return () => {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      };
    }
  }, [loadRefs]);

  const applyParsedToDraft = useCallback((p: ParsedVoiceCommand): VoiceTransactionDraft => {
    const txType: VoiceTransactionDraft['txType'] =
      p.transactionType === 'purchase' ? 'purchase' : p.transactionType === 'receipt' ? 'receipt' : 'sale';

    const lineItems: VoiceDraftLineItem[] = [];
    for (const pi of p.items) {
      if (pi.itemMatch) {
        lineItems.push({
          itemId: pi.itemMatch.id,
          name: pi.itemMatch.name,
          unitName: pi.unit || pi.itemMatch.unitName || 'Piece',
          quantity: pi.quantity && pi.quantity > 0 ? pi.quantity : 1,
          ratePaisa: pi.ratePaisa ?? pi.itemMatch.ratePaisa ?? 0,
        });
      }
    }

    const paidExplicitlySet = p.paidPaisa !== null || p.paymentMethod === 'credit';
    const next: VoiceTransactionDraft = {
      draftId: `voice-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      txType,
      customerId: p.customerMatch?.id ?? '',
      customerName: p.customerMatch?.name ?? '',
      vendorId: p.vendorMatch?.id ?? '',
      vendorName: p.vendorMatch?.name ?? '',
      items: lineItems,
      discountPkr: fromPaisa(p.discountPaisa),
      freightPkr: fromPaisa(p.freightPaisa),
      rentPkr: fromPaisa(p.rentPaisa),
      dieselPkr: fromPaisa(p.dieselPaisa),
      otherPkr: fromPaisa(p.otherExpensesPaisa),
      payMethod: p.paymentMethod,
      paidPkr: p.paidPaisa !== null ? fromPaisa(p.paidPaisa) : 0,
      paidExplicitlySet,
      vehicleNo: p.vehicleNo || '',
      driverName: p.driverName || '',
    };

    if (!paidExplicitlySet) {
      const totals = computeDraftTotals(next);
      next.paidPkr = p.paymentMethod === 'credit' ? 0 : totals.grandTotalPkr;
    }

    return next;
  }, []);

  const executeSave = useCallback(
    async (targetDraft: VoiceTransactionDraft, rawCmd: string, keyOverride?: string) => {
      setSaving(true);
      const totals = computeDraftTotals(targetDraft);
      const idemKey = keyOverride || idempotencyKey || `voice-${targetDraft.draftId}`;

      try {
        if (targetDraft.txType === 'receipt') {
          if (!targetDraft.customerId) throw new Error('Please select a customer');
          if (totals.receivedPkr <= 0) throw new Error('Receipt amount must be greater than zero');
          const res = await fetch('/api/finance/vouchers', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              mode: targetDraft.payMethod === 'bank' ? 'bank_receipt' : 'cash_receipt',
              partyType: 'customer',
              partyId: Number(targetDraft.customerId),
              accountId: targetDraft.payMethod === 'bank' ? (bankAccounts[0]?.id ?? 1) : 1,
              amountPaisa: toPaisa(totals.receivedPkr),
              txDate: todayISO(),
              remarks: `Voice POS Receipt: ${rawCmd}`,
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to save receipt');
          setSessionState('success');
          setStatusMsg(`Receipt ${data.txNo} saved successfully.`);
          speakText(`Receipt saved successfully.`);
          setToast({ msg: `Receipt ${data.txNo} saved!`, type: 'success' });
          setParsed(null);
          setTranscript('');
          setFinalTranscript('');
          setInterimText('');
          recServiceRef.current?.clearTranscript();
          setDraft(createEmptyDraft());
          setConvStep('idle');
          loadRefs();
          return;
        }

        if (targetDraft.txType === 'purchase') {
          if (!targetDraft.vendorId) throw new Error('Please select a vendor');
          if (targetDraft.items.length === 0) throw new Error('Please add at least one item');
          const payments =
            totals.receivedPkr > 0
              ? [
                  {
                    method: targetDraft.payMethod === 'bank' ? ('bank' as const) : ('cash' as const),
                    accountId: targetDraft.payMethod === 'bank' ? bankAccounts[0]?.id : 1,
                    amountPaisa: toPaisa(totals.receivedPkr),
                  },
                ]
              : [];
          const res = await fetch('/api/purchases', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              purchaseDate: todayISO(),
              vendorId: Number(targetDraft.vendorId),
              items: targetDraft.items.map((it) => ({
                itemId: Number(it.itemId),
                quantityMilli: toMilliQty(it.quantity),
                ratePaisa: it.ratePaisa,
              })),
              discountPaisa: toPaisa(targetDraft.discountPkr),
              freightPaisa: toPaisa(targetDraft.freightPkr),
              otherChargesPaisa: toPaisa(targetDraft.otherPkr),
              payments,
              notes: `Voice POS: ${rawCmd}`,
              idempotencyKey: idemKey,
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to save purchase');
          setSessionState('success');
          setStatusMsg(`Purchase ${data.purchase.purchase_no} saved successfully.`);
          speakText(`Purchase saved successfully.`);
          setToast({ msg: `Purchase ${data.purchase.purchase_no} saved!`, type: 'success' });
          setParsed(null);
          setTranscript('');
          setFinalTranscript('');
          setInterimText('');
          recServiceRef.current?.clearTranscript();
          setDraft(createEmptyDraft());
          setConvStep('idle');
          loadRefs();
          return;
        }

        // SALE — uses the exact same /api/sales transaction engine as Manual POS
        if (!targetDraft.customerId) throw new Error('Please select a customer');
        if (targetDraft.items.length === 0) throw new Error('Please add at least one product');
        if (targetDraft.items.some((it) => it.quantity <= 0)) throw new Error('Quantity must be greater than zero');

        const payments =
          totals.receivedPkr > 0
            ? [
                {
                  method: targetDraft.payMethod === 'bank' ? ('bank' as const) : ('cash' as const),
                  accountId: targetDraft.payMethod === 'bank' ? bankAccounts[0]?.id : 1,
                  amountPaisa: toPaisa(totals.receivedPkr),
                },
              ]
            : [];

        const res = await fetch('/api/sales', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            saleDate: todayISO(),
            customerId: Number(targetDraft.customerId),
            items: targetDraft.items.map((it) => ({
              itemId: Number(it.itemId),
              quantityMilli: toMilliQty(it.quantity),
              ratePaisa: it.ratePaisa,
            })),
            discountPaisa: toPaisa(targetDraft.discountPkr),
            freightPaisa: toPaisa(targetDraft.freightPkr),
            rentPaisa: toPaisa(targetDraft.rentPkr),
            dieselPaisa: toPaisa(targetDraft.dieselPkr),
            otherChargesPaisa: toPaisa(targetDraft.otherPkr),
            payments,
            vehicleNo: targetDraft.vehicleNo,
            driverName: targetDraft.driverName,
            notes: `Voice POS: ${rawCmd}`,
            source: 'voice_pos',
            idempotencyKey: idemKey,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to save sale');

        const detailRes = await fetch(`/api/sales/${data.sale.id}`).then((r) => r.json());
        setSavedSale(detailRes.sale || data.sale);
        setSavedCustBal(detailRes.customerBalancePaisa ?? 0);
        setLastSavedResult({
          invoiceNo: data.sale.invoice_no,
          customerName: targetDraft.customerName || 'Customer',
          totalPaisa: data.sale.grand_total_paisa,
          paidPaisa: data.sale.paid_paisa,
          duePaisa: data.sale.due_paisa,
        });
        setThermalOpen(true);
        setSessionState('success');
        setStatusMsg(`Sale completed successfully! Invoice: ${data.sale.invoice_no}`);
        speakText('Sale saved successfully.');
        setToast({ msg: `Sale ${data.sale.invoice_no} saved!`, type: 'success' });
        setParsed(null);
        setTranscript('');
        setFinalTranscript('');
        setInterimText('');
        recServiceRef.current?.clearTranscript();
        setDraft(createEmptyDraft());
        setIdempotencyKey('');
        setConvStep('idle');
        loadRefs();
      } catch (err: unknown) {
        const msg = (err as Error).message || 'Transaction failed';
        setToast({ msg, type: 'error' });
        setStatusMsg(msg);
      } finally {
        setSaving(false);
      }
    },
    [bankAccounts, idempotencyKey, loadRefs, speakText]
  );

  const processCommand = useCallback(
    async (textOverride?: string) => {
      const cmd = (textOverride ?? transcript).trim();
      if (!cmd) {
        setToast({ msg: 'Please speak or enter a command first', type: 'error' });
        return;
      }

      setParsing(true);
      setSessionState('understanding');
      setStatusMsg('Understanding command and matching database records…');

      try {
        const res = await fetch('/api/voice/parse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: cmd }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to parse command');
        const p: ParsedVoiceCommand = data.parsed;
        setParsed(p);
        setLastSuccessAt(new Date().toLocaleTimeString());

        // Handle balance inquiry directly
        if (p.intent === 'SHOW_BALANCE' && p.customerMatch) {
          const bal = Number(data.customerBalancePaisa ?? 0);
          const msg = `${p.customerMatch.name} balance is ${formatPKR(bal)}.`;
          setStatusMsg(msg);
          setSessionState('idle');
          speakText(msg);
          setToast({ msg, type: 'info' });
          return;
        }

        // Conversational Mode (Mode B)
        if (settingsRef.current.mode === 'conversational') {
          const convRes = advanceConversation(convStepRef.current, draftRef.current, p, cmd);
          setConvStep(convRes.step);
          setDraft(convRes.draft);
          setConvMessages((prev) => [...prev, ...convRes.messages]);
          setStatusMsg(convRes.systemReply);
          speakText(convRes.systemReply);

          if (convRes.shouldReset) {
            setParsed(null);
            setTranscript('');
            setSessionState('idle');
            return;
          }
          if (convRes.shouldSaveNow) {
            await executeSave(convRes.draft, cmd, `conv-${convRes.draft.draftId}`);
            return;
          }
          setSessionState('confirming');
          setIdempotencyKey(`voice-${convRes.draft.draftId}`);
          return;
        }

        // Single Command Mode (Mode A)
        if (p.intent === 'CANCEL_TRANSACTION' || p.intent === 'CLEAR_CURRENT_CART') {
          setParsed(null);
          setDraft(createEmptyDraft());
          setTranscript('');
          setSessionState('idle');
          setStatusMsg('Cancelled. Ready for a new command.');
          return;
        }

        const nextDraft = applyParsedToDraft(p);
        setDraft(nextDraft);
        setIdempotencyKey(`voice-${nextDraft.draftId}`);
        setSessionState('confirming');
        setEditingPreview(true);

        const totals = computeDraftTotals(nextDraft);
        const summarySpeech =
          nextDraft.items.length > 0
            ? `Sale total is ${totals.grandTotalPkr} rupees. Received ${totals.receivedPkr} rupees. Remaining balance ${totals.duePkr} rupees. Please confirm to save.`
            : 'Command understood. Please verify details and confirm.';
        setStatusMsg(summarySpeech);
        speakText(summarySpeech);
      } catch (err: unknown) {
        const msg = (err as Error).message || 'Failed to understand command';
        setSessionState('error');
        setStatusMsg(msg);
        setToast({ msg, type: 'error' });
      } finally {
        setParsing(false);
      }
    },
    [applyParsedToDraft, executeSave, speakText, transcript]
  );

  useEffect(() => {
    processCommandRef.current = processCommand;
  }, [processCommand]);

  // Initialize VoiceRecognitionService ONCE on mount and clean up ONLY on unmount.
  // Keeping an empty dependency array ensures transcript updates NEVER abort an active mic session.
  useEffect(() => {
    const svc = new VoiceRecognitionService({
      onStateChange: (s) => setSessionState(s),
      onStatusMessage: (m) => setStatusMsg(m),
      onAudioActivity: (a) => setAudioActive(a),
      onSpeechActivity: (a) => setSpeechActive(a),
      onTelemetryChange: (t) => setTelemetry(t),
      onTranscriptChange: ({ finalText, interimText: interim, combinedText }) => {
        setFinalTranscript(finalText);
        setInterimText(interim);
        setTranscript(combinedText);
      },
      onError: (err) => {
        setLastError(err);
        setInterimText('');
        VoicePermissionManager.queryStatus().then(setPermStatus);
      },
      onSessionEnd: (finalOut) => {
        setInterimText('');
        if (finalOut) {
          setFinalTranscript(finalOut);
          setTranscript(finalOut);
          if (settingsRef.current.autoProcess) {
            processCommandRef.current(finalOut);
          } else {
            setSessionState('idle');
            setStatusMsg('Listening stopped. Review the complete transcript and click "Process Command".');
          }
        } else {
          setSessionState('idle');
          setStatusMsg('No speech captured. Tap the microphone to try again or type below.');
        }
      },
    });

    recServiceRef.current = svc;

    // Check if local offline whisper.cpp engine is ready
    fetch('/api/voice/transcribe')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.available) {
          setWhisperAvailable(true);
          setEngineMode('offline-whisper');
          setSpeechSupported(true);
          setSessionState((prev) => (prev === 'unsupported' ? 'idle' : prev));
          setStatusMsg(`Offline Whisper.cpp (${d.modelName}) ready. Tap microphone and speak.`);
        } else {
          setWhisperAvailable(false);
          setEngineMode('web-speech-api');
        }
      })
      .catch(() => {});

    return () => {
      svc.destroy();
      offlineRecRef.current?.stop();
      SpeechSynthesisService.stop();
    };
  }, []);

  async function startListening(langOverride?: VoiceLanguage) {
    if (!settings.enabled) {
      setToast({ msg: 'Voice feature is disabled in Voice Settings', type: 'info' });
      return;
    }
    SpeechSynthesisService.stop();
    setLastError(null);
    setInterimText('');
    setLastSavedResult(null);

    const svc = recServiceRef.current;
    if (!svc) return;

    // Sync any manual user edits from the textarea before starting so new speech appends cleanly
    svc.setBaseTranscript(transcript);

    const activeLang = langOverride || settings.defaultLang;

    if (engineMode === 'offline-whisper' && whisperAvailable) {
      if (!offlineRecRef.current) {
        offlineRecRef.current = new OfflineAudioVadRecorder({
          onLevel: (lvl, spk) => {
            setAudioActive(lvl > 0.05);
            setSpeechActive(spk);
          },
          onStateChange: (active) => {
            if (active) {
              setSessionState('listening');
              setStatusMsg(`Listening Offline (Whisper.cpp • ${activeLang})… Speak complete sentences naturally.`);
              setTelemetry((t) => ({ ...t, instanceStatus: 'offline-whisper-listening', startedAt: new Date().toLocaleTimeString(), audioCaptureActive: true }));
            }
          },
          onError: (code, msg) => {
            setLastError({ code, title: 'Microphone Error', message: msg, recoverable: true });
            setSessionState('error');
            setStatusMsg(msg);
          },
          onUtteranceReady: async (wavBlob) => {
            setInterimText('Transcribing locally offline…');
            try {
              const fd = new FormData();
              fd.append('audio', wavBlob, 'speech.wav');
              fd.append('language', activeLang.startsWith('ur') ? 'ur' : 'en');
              const res = await fetch('/api/voice/transcribe', { method: 'POST', body: fd });
              const data = await res.json();
              if (!res.ok) throw new Error(data.error || 'Local Whisper transcription failed');
              const piece = (data.text || '').trim();
              setInterimText('');
              if (piece) {
                setFinalTranscript((prev) => {
                  const combined = prev ? `${prev.trim()} ${piece}` : piece;
                  setTranscript(combined);
                  return combined;
                });
                setTelemetry((t) => ({
                  ...t,
                  lastResultAt: new Date().toLocaleTimeString(),
                  totalResultsCount: t.totalResultsCount + 1,
                  finalResultsCount: t.finalResultsCount + 1,
                  lastRecognizedWords: piece.slice(-80),
                }));
              }
            } catch (err: unknown) {
              setInterimText('');
              setLastError({ code: 'whisper-error', title: 'Local Transcription Error', message: (err as Error).message, recoverable: true });
            }
          },
        });
      }
      await offlineRecRef.current.start();
      VoicePermissionManager.queryStatus().then(setPermStatus);
      VoicePermissionManager.hasAudioInputDevice().then(setHasMicDevice);
      return;
    }

    await svc.start({
      lang: activeLang,
      continuous: true,
      interimResults: true,
      maxAlternatives: 3,
      maxConsecutiveRestarts: 6,
      preserveTranscript: true,
    });

    VoicePermissionManager.queryStatus().then(setPermStatus);
    VoicePermissionManager.hasAudioInputDevice().then(setHasMicDevice);
  }

  function stopListening() {
    if (offlineRecRef.current?.getIsRunning()) {
      offlineRecRef.current.flushUtterance();
      offlineRecRef.current.stop();
      setAudioActive(false);
      setSpeechActive(false);
      setSessionState('idle');
      setStatusMsg('Listening stopped. Review the complete transcript and click "Process Command".');
      return;
    }
    setSessionState('processing');
    setStatusMsg('Stopping microphone and preserving transcript…');
    recServiceRef.current?.stop();
  }

  function pauseListening() {
    recServiceRef.current?.pause();
  }

  async function resumeListening() {
    SpeechSynthesisService.stop();
    setLastError(null);
    const svc = recServiceRef.current;
    if (!svc) return;
    svc.setBaseTranscript(transcript);
    const ok = await svc.resume();
    if (!ok) {
      await startListening();
    }
  }

  function clearTranscript() {
    recServiceRef.current?.clearTranscript();
    setTranscript('');
    setFinalTranscript('');
    setInterimText('');
    setLastError(null);
    setStatusMsg('Transcript cleared. Tap the microphone or type a command.');
  }

  function cancelSession() {
    recServiceRef.current?.cancel();
    SpeechSynthesisService.stop();
    setParsed(null);
    setDraft(createEmptyDraft());
    setTranscript('');
    setFinalTranscript('');
    setInterimText('');
    setLastError(null);
    setConvStep('idle');
    setConvMessages([]);
    setSessionState('idle');
    setStatusMsg('Cancelled. Tap the microphone or type a command.');
  }

  function updateSettings(patch: Partial<VoiceSettings>) {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveVoiceSettings(next);
      return next;
    });
  }

  const isListening = sessionState === 'listening';
  const isPaused = sessionState === 'paused';
  const totals = computeDraftTotals(draft);
  const badge = STATE_BADGE[sessionState];

  return (
    <div>
      <PageHeader
        title="Voice-Based POS"
        subtitle="Speak or type commands in English, Roman Urdu, or Urdu"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {/* Online/Offline Indicator */}
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${
                isOnline ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
              }`}
            >
              {isOnline ? <Wifi size={13} /> : <WifiOff size={13} />}
              {isOnline ? 'Online' : 'Offline (Text Mode Ready)'}
            </span>

            {/* Engine Mode Selector */}
            <select
              aria-label="Speech Recognition Engine"
              value={engineMode}
              onChange={(e) => setEngineMode(e.target.value as 'offline-whisper' | 'web-speech-api')}
              className="px-3 py-1.5 rounded-lg border text-xs bg-white font-medium"
              style={{ borderColor: 'var(--border)' }}
            >
              <option value="offline-whisper" disabled={!whisperAvailable}>
                {whisperAvailable ? 'Offline Whisper.cpp (Local)' : 'Offline Whisper (Not Ready)'}
              </option>
              <option value="web-speech-api">Browser Web Speech API</option>
            </select>

            {/* Mode Selector */}
            <select
              aria-label="Voice Interaction Mode"
              value={settings.mode}
              onChange={(e) => {
                const mode = e.target.value as VoiceMode;
                updateSettings({ mode });
                setConvStep('idle');
                setConvMessages([]);
              }}
              className="px-3 py-1.5 rounded-lg border text-xs bg-white font-medium"
              style={{ borderColor: 'var(--border)' }}
            >
              <option value="single">Mode A: Single Command</option>
              <option value="conversational">Mode B: Conversation</option>
            </select>

            {/* Language Selector */}
            <select
              aria-label="Voice Recognition Language"
              value={settings.defaultLang}
              onChange={(e) => updateSettings({ defaultLang: e.target.value as VoiceLanguage })}
              className="px-3 py-1.5 rounded-lg border text-xs bg-white font-medium"
              style={{ borderColor: 'var(--border)' }}
            >
              <option value="en-PK">English Pakistan (en-PK) + Roman Urdu</option>
              <option value="en-IN">English India (en-IN) + Roman Urdu</option>
              <option value="ur-PK">Urdu Pakistan (ur-PK)</option>
              <option value="en-US">English US (en-US)</option>
            </select>

            <Button
              size="sm"
              variant="secondary"
              icon={settings.ttsEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
              onClick={() => {
                if (isSpeaking) SpeechSynthesisService.stop();
                updateSettings({ ttsEnabled: !settings.ttsEnabled });
              }}
              title="Toggle spoken voice responses"
            >
              {settings.ttsEnabled ? 'TTS On' : 'TTS Off'}
            </Button>

            <Button
              size="sm"
              variant="secondary"
              icon={<Activity size={14} />}
              onClick={() => setDiagnosticsOpen((v) => !v)}
            >
              Diagnostics
            </Button>

            <Button
              size="sm"
              variant="secondary"
              icon={<Settings2 size={14} />}
              onClick={() => setSettingsOpen(true)}
            >
              Settings
            </Button>
          </div>
        }
      />

      <div className="p-6 max-w-6xl mx-auto space-y-6">
        {/* Offline & Browser Limitation Notice */}
        <div className="flex items-start gap-3 p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 text-xs text-indigo-900">
          <Info size={16} className="flex-shrink-0 mt-0.5" />
          <div>
            <strong>Offline &amp; Language Notice:</strong> Command parsing, product/customer matching, ledger updates, and POS saving run{' '}
            <strong>100% locally offline</strong>. Browser microphone speech-to-text (Web Speech API) depends on Google Chrome / Microsoft Edge
            and may require internet access depending on your OS/browser; Urdu (`ur-PK`) support also varies by browser. If speech recognition is
            unavailable, type or paste commands directly below.
          </div>
        </div>

        {/* Success Banner */}
        {lastSavedResult && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-300 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="text-emerald-600" size={22} />
              <div>
                <div className="font-bold text-sm text-emerald-900">
                  Sale completed successfully — Invoice {lastSavedResult.invoiceNo}
                </div>
                <div className="text-xs text-emerald-800">
                  Customer: {lastSavedResult.customerName} | Total: {formatPKR(lastSavedResult.totalPaisa)} | Received:{' '}
                  {formatPKR(lastSavedResult.paidPaisa)} | Remaining Due: {formatPKR(lastSavedResult.duePaisa)}
                </div>
              </div>
            </div>
            <div className="flex gap-2">
              {savedSale && (
                <Button size="sm" onClick={() => setThermalOpen(true)}>
                  Print / Share Receipt
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={() => setLastSavedResult(null)}>
                Dismiss
              </Button>
            </div>
          </div>
        )}

        {/* Microphone & Live Transcript Card */}
        <div className="bg-white rounded-2xl border p-6 space-y-5" style={{ borderColor: 'var(--border)' }}>
          <div className="flex items-center justify-between">
            <Badge label={badge.label} color={badge.color} />
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>Mode: {settings.mode === 'conversational' ? 'Continuous Conversation' : 'Single Command'}</span>
              <span>•</span>
              <span>Lang: {settings.defaultLang}</span>
              {isSpeaking && (
                <button
                  onClick={() => {
                    SpeechSynthesisService.stop();
                    setIsSpeaking(false);
                  }}
                  className="ml-2 px-2 py-0.5 rounded bg-indigo-100 text-indigo-700 font-medium"
                >
                  Stop Speaking
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col items-center text-center space-y-4">
            <button
              aria-label={isListening ? 'Stop Listening' : isPaused ? 'Resume Listening' : 'Start Listening'}
              onClick={() => (isListening ? stopListening() : isPaused ? resumeListening() : startListening())}
              disabled={(!speechSupported && !isListening) || !settings.enabled || sessionState === 'requesting_permission'}
              className={`w-24 h-24 rounded-full flex items-center justify-center text-white shadow-lg transition-transform ${
                isListening
                  ? 'scale-110 animate-pulse bg-red-600 ring-4 ring-red-200'
                  : isPaused
                    ? 'bg-amber-500 hover:bg-amber-600 ring-4 ring-amber-100'
                    : !speechSupported || !settings.enabled
                      ? 'bg-slate-400 cursor-not-allowed'
                      : 'bg-indigo-600 hover:bg-indigo-700'
              }`}
              title={isListening ? 'Stop Listening' : isPaused ? 'Resume Listening' : 'Start Listening'}
            >
              {isListening ? <MicOff size={36} /> : <Mic size={36} />}
            </button>

            {/* Real Activity Waveform (animates ONLY when recognition is genuinely listening) */}
            <div className="flex items-center justify-center gap-1 h-8">
              {Array.from({ length: 16 }).map((_, i) => (
                <span
                  key={i}
                  className={`w-1.5 rounded-full transition-all duration-150 ${
                    isListening && (speechActive || audioActive)
                      ? 'bg-red-500 animate-bounce'
                      : isListening
                        ? 'bg-indigo-400 animate-pulse'
                        : 'bg-slate-200'
                  }`}
                  style={{
                    height: isListening ? `${10 + ((i * 7) % 20)}px` : '6px',
                    animationDelay: `${i * 45}ms`,
                  }}
                />
              ))}
            </div>

            <p className="text-sm font-medium" style={{ color: sessionState === 'error' ? 'var(--danger)' : 'var(--text-secondary)' }}>
              {statusMsg}
            </p>
          </div>

          {/* Error Box */}
          {lastError && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 flex flex-wrap items-start justify-between gap-3 text-xs text-red-900">
              <div className="flex items-start gap-2">
                <AlertCircle size={16} className="text-red-600 flex-shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">{lastError.title}</div>
                  <div>{lastError.message}</div>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {lastError.code === 'language-not-supported' && settings.defaultLang !== 'en-PK' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      updateSettings({ defaultLang: 'en-PK' });
                      startListening('en-PK');
                    }}
                  >
                    Switch to en-PK &amp; Retry
                  </Button>
                )}
                {lastError.recoverable && (
                  <Button size="sm" variant="secondary" icon={<RefreshCw size={13} />} onClick={() => startListening()}>
                    Retry
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* Live Interim + Final Transcript & Manual Input Controls */}
          <div className="max-w-3xl mx-auto space-y-3">
            {(finalTranscript || interimText) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-950">
                  <div className="font-bold text-[11px] uppercase text-emerald-700 mb-0.5">Final Transcript</div>
                  <div className="min-h-4">{finalTranscript || <span className="text-emerald-600/70 italic">Waiting for finalized phrase…</span>}</div>
                </div>
                <div className="px-3 py-2 rounded-lg bg-indigo-50 border border-dashed border-indigo-200 text-indigo-950">
                  <div className="font-bold text-[11px] uppercase text-indigo-700 mb-0.5">Currently Listening (Live)</div>
                  <div className="min-h-4">{interimText || <span className="text-indigo-500/70 italic">{isListening ? 'Speak now…' : 'Not actively capturing'}</span>}</div>
                </div>
              </div>
            )}

            <textarea
              aria-label="Complete Recognized Transcript or Manual Command Input"
              rows={3}
              value={transcript}
              onChange={(e) => {
                const v = e.target.value;
                setTranscript(v);
                setFinalTranscript(v);
                recServiceRef.current?.setBaseTranscript(v);
              }}
              placeholder='Speak or type complete sentence: "Ahmed ko paanch ton cement 25000 rupay per ton ke hisaab se sell karo aur 50000 cash receive karo"'
              className="w-full p-3 rounded-xl border text-sm"
              style={{ borderColor: 'var(--border)', outline: 'none' }}
            />
            <div className="flex justify-between text-[11px] text-slate-400 px-1">
              <span>Tip: Select en-PK / en-IN for Roman Urdu &amp; English, or ur-PK for Urdu script.</span>
              <span>{transcript.length} chars</span>
            </div>

            <div className="flex flex-wrap justify-center gap-2">
              {!isListening && !isPaused && (
                <Button
                  variant="secondary"
                  icon={<Mic size={15} />}
                  onClick={() => startListening()}
                  disabled={!speechSupported || !settings.enabled}
                >
                  Start Listening
                </Button>
              )}

              {isListening && (
                <>
                  <Button variant="secondary" icon={<Pause size={15} />} onClick={pauseListening}>
                    Pause Listening
                  </Button>
                  <Button variant="danger" icon={<MicOff size={15} />} onClick={stopListening}>
                    Stop Listening
                  </Button>
                </>
              )}

              {isPaused && (
                <>
                  <Button variant="primary" icon={<Play size={15} />} onClick={resumeListening}>
                    Resume Listening
                  </Button>
                  <Button variant="danger" icon={<MicOff size={15} />} onClick={stopListening}>
                    Stop Listening
                  </Button>
                </>
              )}

              <Button icon={<Sparkles size={15} />} onClick={() => processCommand()} loading={parsing}>
                Process Command
              </Button>

              <Button variant="secondary" icon={<RotateCcw size={15} />} onClick={clearTranscript}>
                Clear Transcript
              </Button>

              {!isListening && (
                <Button variant="secondary" icon={<RefreshCw size={15} />} onClick={() => startListening()} disabled={!speechSupported || !settings.enabled}>
                  Retry
                </Button>
              )}

              <Button variant="ghost" icon={<XCircle size={15} />} onClick={cancelSession}>
                Cancel
              </Button>
            </div>
          </div>

          {/* Quick Test Examples */}
          <div className="pt-2 flex flex-wrap justify-center gap-2">
            {[
              'Ahmed ko paanch ton cement 25000 rupay per ton ke hisaab se sell karo, 50000 cash receive karo',
              'Add five bags of cement for Walk-in Customer',
              'پانچ بیگ سیمنٹ شامل کریں',
              'Start a new sale',
            ].map((ex) => (
              <button
                key={ex}
                onClick={() => {
                  setTranscript(ex);
                  processCommand(ex);
                }}
                className="text-xs px-2.5 py-1 rounded-full bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 transition-colors"
              >
                {ex}
              </button>
            ))}
          </div>
        </div>

        {/* Conversational History (Mode B) */}
        {settings.mode === 'conversational' && convMessages.length > 0 && (
          <div className="bg-white rounded-2xl border p-5 space-y-3" style={{ borderColor: 'var(--border)' }}>
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm flex items-center gap-2" style={{ color: 'var(--navy)' }}>
                <MessageSquare size={16} /> Conversation History (Step: {convStep})
              </h3>
              <Button size="sm" variant="ghost" onClick={() => setConvMessages([])}>
                Clear Log
              </Button>
            </div>
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {convMessages.map((m) => (
                <div
                  key={m.id}
                  className={`p-2.5 rounded-lg text-xs flex justify-between gap-3 ${
                    m.role === 'user' ? 'bg-indigo-50 text-indigo-950 ml-8' : 'bg-slate-50 text-slate-800 mr-8'
                  }`}
                >
                  <div>
                    <span className="font-bold uppercase mr-2">{m.role === 'user' ? 'You:' : 'POS:'}</span>
                    {m.text}
                  </div>
                  <span className="text-[10px] text-slate-400 flex-shrink-0">{m.timestamp}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Parsed Command & Ambiguity Resolution */}
        {parsed && (
          <div className="bg-white rounded-2xl border p-5 space-y-4" style={{ borderColor: 'var(--border)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3" style={{ borderColor: 'var(--border)' }}>
              <div>
                <h3 className="font-bold text-sm" style={{ color: 'var(--navy)' }}>
                  Parsed Command Details
                </h3>
                <p className="text-xs text-slate-500">Normalized: {parsed.normalizedText}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge label={`Intent: ${parsed.intent}`} color="blue" />
                <Badge label={`Lang: ${parsed.detectedLanguage}`} color="gray" />
              </div>
            </div>

            {parsed.warnings.length > 0 && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 space-y-1">
                {parsed.warnings.map((w, i) => (
                  <div key={i} className="flex items-center gap-2 text-xs text-amber-800">
                    <AlertCircle size={14} /> {w}
                  </div>
                ))}
              </div>
            )}

            {/* Ambiguity Choices */}
            {parsed.ambiguities.length > 0 && (
              <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-200 space-y-2">
                <div className="text-xs font-bold text-indigo-900">Clarification Needed — Click to Select:</div>
                {parsed.ambiguities.map((amb, idx) => (
                  <div key={idx} className="space-y-1.5">
                    <div className="text-xs text-indigo-800">{amb.message}</div>
                    {amb.options && amb.options.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {amb.options.map((opt) => (
                          <button
                            key={opt.id}
                            onClick={() => {
                              if (amb.field === 'customer') {
                                setDraft((d) => ({ ...d, customerId: opt.id, customerName: opt.name }));
                              } else if (amb.field === 'vendor') {
                                setDraft((d) => ({ ...d, vendorId: opt.id, vendorName: opt.name }));
                              } else if (amb.field === 'item') {
                                setDraft((d) => {
                                  const nextItems = [...d.items];
                                  const li = amb.lineIndex ?? 0;
                                  const existing = nextItems[li];
                                  const updated: VoiceDraftLineItem = {
                                    itemId: opt.id,
                                    name: opt.name,
                                    unitName: opt.unitName || existing?.unitName || 'Piece',
                                    quantity: existing?.quantity || 1,
                                    ratePaisa: existing?.ratePaisa || opt.ratePaisa || 0,
                                  };
                                  if (existing) nextItems[li] = updated;
                                  else nextItems.push(updated);
                                  return { ...d, items: nextItems };
                                });
                              }
                            }}
                            className="px-2.5 py-1 rounded-md bg-white border border-indigo-300 text-xs font-medium text-indigo-900 hover:bg-indigo-600 hover:text-white transition-colors"
                          >
                            {opt.name} ({Math.round(opt.confidence * 100)}%)
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Editable Transaction Preview & Explicit Confirmation */}
        {(parsed || draft.items.length > 0 || draft.customerId || draft.vendorId) && (
          <div className="bg-white rounded-2xl border-2 p-6 space-y-5" style={{ borderColor: 'var(--indigo)' }}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3" style={{ borderColor: 'var(--border)' }}>
              <div>
                <h3 className="font-bold text-base" style={{ color: 'var(--navy)' }}>
                  Transaction Preview (Confirmation Required)
                </h3>
                <p className="text-xs text-slate-500">
                  Sale total is {formatPKR(toPaisa(totals.grandTotalPkr))}. Received {formatPKR(toPaisa(totals.receivedPkr))}. Remaining balance{' '}
                  {formatPKR(toPaisa(totals.duePkr))}. Do you want to save?
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="secondary" onClick={() => setEditingPreview((v) => !v)}>
                  {editingPreview ? 'Lock Preview' : 'Edit Sale'}
                </Button>
                <Badge label={draft.txType.toUpperCase()} color="blue" />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="text-xs font-medium block mb-1">Transaction Type</label>
                <select
                  disabled={!editingPreview}
                  value={draft.txType}
                  onChange={(e) => setDraft({ ...draft, txType: e.target.value as VoiceTransactionDraft['txType'] })}
                  className="w-full px-3 py-2 rounded-lg border text-sm bg-white"
                >
                  <option value="sale">Sale Invoice</option>
                  <option value="purchase">Purchase</option>
                  <option value="receipt">Customer Receipt</option>
                </select>
              </div>

              {draft.txType === 'purchase' ? (
                <div>
                  <label className="text-xs font-medium block mb-1">Vendor *</label>
                  <select
                    disabled={!editingPreview}
                    value={draft.vendorId}
                    onChange={(e) => {
                      const vid = e.target.value ? Number(e.target.value) : '';
                      const v = vendors.find((x) => x.id === vid);
                      setDraft({ ...draft, vendorId: vid, vendorName: v?.name || '' });
                    }}
                    className="w-full px-3 py-2 rounded-lg border text-sm bg-white"
                  >
                    <option value="">-- Select Vendor --</option>
                    {vendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="text-xs font-medium block mb-1">Customer *</label>
                  <select
                    disabled={!editingPreview}
                    value={draft.customerId}
                    onChange={(e) => {
                      const cid = e.target.value ? Number(e.target.value) : '';
                      const c = customers.find((x) => x.id === cid);
                      setDraft({ ...draft, customerId: cid, customerName: c?.name || '' });
                    }}
                    className="w-full px-3 py-2 rounded-lg border text-sm bg-white"
                  >
                    <option value="">-- Select Customer --</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="text-xs font-medium block mb-1">Payment Method</label>
                <select
                  disabled={!editingPreview}
                  value={draft.payMethod}
                  onChange={(e) => {
                    const m = e.target.value as VoiceTransactionDraft['payMethod'];
                    setDraft((d) => ({
                      ...d,
                      payMethod: m,
                      paidPkr: m === 'credit' ? 0 : d.paidExplicitlySet ? d.paidPkr : totals.grandTotalPkr,
                    }));
                  }}
                  className="w-full px-3 py-2 rounded-lg border text-sm bg-white"
                >
                  <option value="cash">Cash</option>
                  <option value="bank">Bank Transfer</option>
                  <option value="credit">Credit (Udhar)</option>
                  <option value="partial">Partial Payment</option>
                </select>
              </div>
            </div>

            {/* Line Items */}
            {draft.txType !== 'receipt' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase text-slate-500">Line Items</span>
                  {editingPreview && (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<Plus size={13} />}
                      onClick={() => {
                        const first = items[0];
                        if (!first) return;
                        setDraft((d) => ({
                          ...d,
                          items: [
                            ...d.items,
                            {
                              itemId: first.id,
                              name: first.name,
                              unitName: first.unit_name || 'Piece',
                              quantity: 1,
                              ratePaisa: draft.txType === 'purchase' ? first.purchase_price_paisa : first.sale_price_paisa,
                            },
                          ],
                        }));
                      }}
                    >
                      Add Item Row
                    </Button>
                  )}
                </div>

                <div className="space-y-2">
                  {draft.items.map((line, idx) => (
                    <div key={idx} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-end bg-slate-50 p-3 rounded-xl">
                      <div className="md:col-span-5">
                        <label className="text-[11px] font-medium block mb-1">Product</label>
                        <select
                          disabled={!editingPreview}
                          value={line.itemId}
                          onChange={(e) => {
                            const id = Number(e.target.value);
                            const found = items.find((x) => x.id === id);
                            if (!found) return;
                            setDraft((d) => {
                              const next = [...d.items];
                              next[idx] = {
                                ...next[idx],
                                itemId: found.id,
                                name: found.name,
                                unitName: found.unit_name || 'Piece',
                                ratePaisa: draft.txType === 'purchase' ? found.purchase_price_paisa : found.sale_price_paisa,
                              };
                              return { ...d, items: next };
                            });
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg border text-sm bg-white"
                        >
                          {items.map((it) => (
                            <option key={it.id} value={it.id}>
                              {it.name} (Stock: {(it.current_stock_milli / 1000).toFixed(2)} {it.unit_name})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="md:col-span-2">
                        <Input
                          label={`Qty (${line.unitName})`}
                          type="number"
                          min="0"
                          step="any"
                          disabled={!editingPreview}
                          value={line.quantity}
                          onChange={(e) => {
                            const q = parseFloat(e.target.value) || 0;
                            setDraft((d) => {
                              const next = [...d.items];
                              next[idx] = { ...next[idx], quantity: q };
                              return { ...d, items: next };
                            });
                          }}
                        />
                      </div>
                      <div className="md:col-span-2">
                        <Input
                          label="Unit Price (PKR)"
                          type="number"
                          min="0"
                          disabled={!editingPreview}
                          value={fromPaisa(line.ratePaisa)}
                          onChange={(e) => {
                            const r = toPaisa(parseFloat(e.target.value) || 0);
                            setDraft((d) => {
                              const next = [...d.items];
                              next[idx] = { ...next[idx], ratePaisa: r };
                              return { ...d, items: next };
                            });
                          }}
                        />
                      </div>
                      <div className="md:col-span-2 text-right font-mono text-sm font-bold py-2">
                        {formatPKR(Math.round(line.quantity * line.ratePaisa))}
                      </div>
                      <div className="md:col-span-1 flex justify-end">
                        {editingPreview && draft.items.length > 1 && (
                          <button
                            onClick={() =>
                              setDraft((d) => ({ ...d, items: d.items.filter((_, i) => i !== idx) }))
                            }
                            className="p-2 text-red-600 hover:bg-red-50 rounded-lg"
                            title="Remove row"
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Charges & Payment */}
            <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
              {draft.txType !== 'receipt' && (
                <>
                  <Input
                    label="Discount (PKR)"
                    type="number"
                    min="0"
                    disabled={!editingPreview}
                    value={draft.discountPkr || ''}
                    onChange={(e) => setDraft({ ...draft, discountPkr: parseFloat(e.target.value) || 0 })}
                  />
                  <Input
                    label="Freight (PKR)"
                    type="number"
                    min="0"
                    disabled={!editingPreview}
                    value={draft.freightPkr || ''}
                    onChange={(e) => setDraft({ ...draft, freightPkr: parseFloat(e.target.value) || 0 })}
                  />
                  <Input
                    label="Rent (PKR)"
                    type="number"
                    min="0"
                    disabled={!editingPreview}
                    value={draft.rentPkr || ''}
                    onChange={(e) => setDraft({ ...draft, rentPkr: parseFloat(e.target.value) || 0 })}
                  />
                  <Input
                    label="Diesel (PKR)"
                    type="number"
                    min="0"
                    disabled={!editingPreview}
                    value={draft.dieselPkr || ''}
                    onChange={(e) => setDraft({ ...draft, dieselPkr: parseFloat(e.target.value) || 0 })}
                  />
                  <Input
                    label="Other Charges"
                    type="number"
                    min="0"
                    disabled={!editingPreview}
                    value={draft.otherPkr || ''}
                    onChange={(e) => setDraft({ ...draft, otherPkr: parseFloat(e.target.value) || 0 })}
                  />
                </>
              )}
              <Input
                label="Received / Paid (PKR)"
                type="number"
                min="0"
                disabled={!editingPreview}
                value={draft.paidExplicitlySet ? draft.paidPkr : totals.receivedPkr}
                onChange={(e) =>
                  setDraft({ ...draft, paidPkr: parseFloat(e.target.value) || 0, paidExplicitlySet: true })
                }
              />
            </div>

            {draft.txType === 'sale' && (
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Vehicle No"
                  disabled={!editingPreview}
                  value={draft.vehicleNo}
                  onChange={(e) => setDraft({ ...draft, vehicleNo: e.target.value })}
                  placeholder="Optional"
                />
                <Input
                  label="Driver Name"
                  disabled={!editingPreview}
                  value={draft.driverName}
                  onChange={(e) => setDraft({ ...draft, driverName: e.target.value })}
                  placeholder="Optional"
                />
              </div>
            )}

            {/* Totals & Confirmation Actions */}
            <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-xl bg-slate-50 border" style={{ borderColor: 'var(--border)' }}>
              <div className="flex flex-wrap gap-6 text-sm">
                {draft.txType !== 'receipt' && (
                  <>
                    <div>
                      <span className="text-slate-500">Subtotal: </span>
                      <span className="font-mono font-semibold">{formatPKR(toPaisa(totals.subtotalPkr))}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Total: </span>
                      <span className="font-bold font-mono text-lg" style={{ color: 'var(--navy)' }}>
                        {formatPKR(toPaisa(totals.grandTotalPkr))}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Received: </span>
                      <span className="font-bold font-mono text-emerald-700">{formatPKR(toPaisa(totals.receivedPkr))}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Remaining Due: </span>
                      <span className="font-bold font-mono text-red-600">{formatPKR(toPaisa(totals.duePkr))}</span>
                    </div>
                  </>
                )}
              </div>

              <div className="flex gap-2">
                <Button variant="secondary" onClick={cancelSession}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  className="!bg-emerald-600 hover:!bg-emerald-700"
                  icon={<CheckCircle2 size={16} />}
                  loading={saving}
                  onClick={() => executeSave(draft, transcript)}
                >
                  Confirm &amp; Save Sale
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Admin Diagnostics Panel */}
        {diagnosticsOpen && (
          <div className="bg-slate-900 text-slate-100 rounded-2xl p-5 text-xs space-y-3 font-mono">
            <div className="font-bold text-sm text-indigo-300 flex items-center justify-between">
              <span>Voice Recognition Diagnostics (Admin)</span>
              <button onClick={() => setDiagnosticsOpen(false)} className="text-slate-400 hover:text-white">
                Close
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <div>Browser: {detectBrowserName()}</div>
              <div>
                SpeechRecognition Supported: {speechSupported ? `Yes (${recServiceRef.current?.getVariant() || 'WebSpeech'})` : 'No'}
              </div>
              <div>SpeechSynthesis (TTS): {SpeechSynthesisService.isSupported() ? 'Yes' : 'No'}</div>
              <div>Selected Language: {settings.defaultLang}</div>
              <div>Mic Permission Status: {permStatus}</div>
              <div>Mic Hardware Detected: {hasMicDevice === null ? 'Unknown' : hasMicDevice ? 'Yes' : 'No'}</div>
              <div>Session State: {sessionState}</div>
              <div>Instance Status: {telemetry.instanceStatus}</div>
              <div>Audio Capture Status: {telemetry.audioCaptureActive ? 'Active' : 'Inactive'}</div>
              <div>Recognition Started At: {telemetry.startedAt || 'Not started'}</div>
              <div>Last Result Received At: {telemetry.lastResultAt || 'None yet'}</div>
              <div>Total Results Received: {telemetry.totalResultsCount}</div>
              <div>Final Results Count: {telemetry.finalResultsCount}</div>
              <div>Interim Results Count: {telemetry.interimResultsCount}</div>
              <div>Complete Transcript Length: {transcript.length} chars</div>
              <div>Auto-Restart Enabled: {telemetry.autoRestartEnabled ? 'Yes' : 'No'}</div>
              <div>Last End Reason: {telemetry.lastEndReason || 'None'}</div>
              <div>Connection Status: {isOnline ? 'Online' : 'Offline'}</div>
              <div>Engine Mode: {speechSupported ? 'web-speech-api' : 'manual-text-only'}</div>
              <div>Last Command Parsed At: {lastSuccessAt || 'None yet'}</div>
              <div className="md:col-span-3">Last Recognized Words: {telemetry.lastRecognizedWords || 'None'}</div>
              <div className="md:col-span-3">Last Error: {lastError ? `${lastError.code} — ${lastError.message}` : 'None'}</div>
            </div>
          </div>
        )}
      </div>

      {/* Voice Settings Modal */}
      <Modal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title="Voice Settings"
        actions={<Button onClick={() => setSettingsOpen(false)}>Done</Button>}
      >
        <div className="space-y-4 text-sm">
          <label className="flex items-center justify-between">
            <span>Enable Voice POS Microphone</span>
            <input
              type="checkbox"
              checked={settings.enabled}
              onChange={(e) => updateSettings({ enabled: e.target.checked })}
            />
          </label>
          <label className="flex items-center justify-between">
            <span>Auto-process command when speech ends</span>
            <input
              type="checkbox"
              checked={settings.autoProcess}
              onChange={(e) => updateSettings({ autoProcess: e.target.checked })}
            />
          </label>
          <label className="flex items-center justify-between">
            <span>Continuous Listening</span>
            <input
              type="checkbox"
              checked={settings.continuous}
              onChange={(e) => updateSettings({ continuous: e.target.checked })}
            />
          </label>
          <label className="flex items-center justify-between">
            <span>Spoken Responses (Text-to-Speech)</span>
            <input
              type="checkbox"
              checked={settings.ttsEnabled}
              onChange={(e) => updateSettings({ ttsEnabled: e.target.checked })}
            />
          </label>
          <div>
            <label className="text-xs font-medium block mb-1">Spoken Output Language</label>
            <select
              value={settings.ttsLang}
              onChange={(e) => updateSettings({ ttsLang: e.target.value as VoiceSettings['ttsLang'] })}
              className="w-full px-3 py-2 rounded-lg border text-sm bg-white"
            >
              <option value="en-PK">English Pakistan (en-PK)</option>
              <option value="en-US">English US (en-US)</option>
              <option value="ur-PK">Urdu (ur-PK — if installed in OS)</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-medium block mb-1">Speech Rate ({settings.ttsRate.toFixed(1)}x)</label>
            <input
              type="range"
              min="0.6"
              max="1.6"
              step="0.1"
              value={settings.ttsRate}
              onChange={(e) => updateSettings({ ttsRate: parseFloat(e.target.value) })}
              className="w-full"
            />
          </div>
          <label className="flex items-center justify-between">
            <span>Show Diagnostics Panel by Default</span>
            <input
              type="checkbox"
              checked={settings.diagnosticsOpen}
              onChange={(e) => {
                updateSettings({ diagnosticsOpen: e.target.checked });
                setDiagnosticsOpen(e.target.checked);
              }}
            />
          </label>
        </div>
      </Modal>

      <ThermalPromptModal
        open={thermalOpen}
        onClose={() => setThermalOpen(false)}
        sale={savedSale}
        company={company}
        customerBalancePaisa={savedCustBal}
      />

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
