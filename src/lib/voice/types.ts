export type VoiceSessionState =
  | 'idle'
  | 'requesting_permission'
  | 'listening'
  | 'paused'
  | 'processing'
  | 'understanding'
  | 'confirming'
  | 'success'
  | 'error'
  | 'unsupported';

export type VoiceLanguage = 'en-PK' | 'en-IN' | 'ur-PK' | 'en-US';
export type VoiceMode = 'single' | 'conversational';

export type VoiceIntent =
  | 'CREATE_SALE'
  | 'CREATE_PURCHASE'
  | 'ADD_ITEM'
  | 'REMOVE_ITEM'
  | 'SET_QUANTITY'
  | 'SET_UNIT_PRICE'
  | 'SET_CUSTOMER'
  | 'SET_VENDOR'
  | 'SET_DISCOUNT'
  | 'ADD_FREIGHT'
  | 'ADD_OTHER_CHARGE'
  | 'RECORD_PAYMENT'
  | 'SET_PAYMENT_METHOD'
  | 'SHOW_TOTAL'
  | 'SHOW_BALANCE'
  | 'CLEAR_CURRENT_CART'
  | 'CONFIRM_TRANSACTION'
  | 'CANCEL_TRANSACTION'
  | 'SEARCH_PRODUCT'
  | 'SEARCH_CUSTOMER'
  | 'SEARCH_VENDOR';

export interface VoiceSettings {
  enabled: boolean;
  defaultLang: VoiceLanguage;
  mode: VoiceMode;
  continuous: boolean;
  ttsEnabled: boolean;
  ttsLang: 'en-PK' | 'en-US' | 'ur-PK';
  ttsRate: number;
  autoStop: boolean;
  autoProcess: boolean;
  manualFallback: boolean;
  diagnosticsOpen: boolean;
}

export interface VoiceDiagnostics {
  browserName: string;
  userAgent: string;
  speechRecognitionSupported: boolean;
  speechApiVariant: 'SpeechRecognition' | 'webkitSpeechRecognition' | 'none';
  speechSynthesisSupported: boolean;
  selectedLanguage: VoiceLanguage;
  permissionStatus: 'granted' | 'denied' | 'prompt' | 'unknown' | 'unsupported';
  hasMicrophoneDevice: boolean | null;
  sessionState: VoiceSessionState;
  instanceStatus: string;
  audioCaptureActive: boolean;
  startedAt: string | null;
  lastResultAt: string | null;
  totalResultsCount: number;
  finalResultsCount: number;
  interimResultsCount: number;
  lastRecognizedWords: string;
  transcriptLength: number;
  lastError: string | null;
  lastEndReason: string | null;
  autoRestartEnabled: boolean;
  lastTranscript: string;
  isOnline: boolean;
  engineMode: 'web-speech-api' | 'manual-text-only';
  lastSuccessAt: string | null;
}

export interface VoiceEntityCandidate {
  id: number;
  name: string;
  synonyms?: string;
  unitName?: string;
  salePricePaisa?: number;
  purchasePricePaisa?: number;
  currentStockMilli?: number;
  phone?: string;
}

export interface EntityMatchOption {
  id: number;
  name: string;
  confidence: number;
  unitName?: string;
  ratePaisa?: number;
  currentStockMilli?: number;
  phone?: string;
}

export interface ParsedLineItem {
  itemMatch: EntityMatchOption | null;
  itemAlternatives: EntityMatchOption[];
  itemQuery: string | null;
  quantity: number | null;
  unit: string | null;
  ratePaisa: number | null;
  stockWarning: string | null;
}

export interface AmbiguityPrompt {
  field: 'customer' | 'vendor' | 'item' | 'quantity' | 'price' | 'unit' | 'payment_method';
  message: string;
  options?: EntityMatchOption[];
  lineIndex?: number;
}

export interface ParsedVoiceCommand {
  rawText: string;
  normalizedText: string;
  intent: VoiceIntent;
  transactionType: 'sale' | 'purchase' | 'receipt' | 'payment';
  detectedLanguage: 'English' | 'Roman Urdu' | 'Urdu' | 'Mixed';
  customerMatch: EntityMatchOption | null;
  customerAlternatives: EntityMatchOption[];
  customerQuery: string | null;
  vendorMatch: EntityMatchOption | null;
  vendorAlternatives: EntityMatchOption[];
  vendorQuery: string | null;
  items: ParsedLineItem[];
  // Primary first-item fields kept for backward compatibility
  itemMatch: { id: number; name: string; unitName: string; ratePaisa: number; confidence: number } | null;
  itemQuery: string | null;
  quantity: number | null;
  unit: string | null;
  ratePaisa: number | null;
  discountPaisa: number;
  freightPaisa: number;
  rentPaisa: number;
  dieselPaisa: number;
  otherExpensesPaisa: number;
  paymentMethod: 'cash' | 'credit' | 'bank' | 'partial';
  paidPaisa: number | null;
  vehicleNo: string;
  vehicleType: string;
  driverName: string;
  remarks: string;
  searchQuery: string | null;
  requiresConfirmation: boolean;
  ambiguities: AmbiguityPrompt[];
  warnings: string[];
}

export type ConversationStep =
  | 'idle'
  | 'ask_customer'
  | 'ask_item'
  | 'ask_rate'
  | 'ask_payment'
  | 'ask_confirm'
  | 'completed';

export interface ConversationMessage {
  id: string;
  role: 'user' | 'system';
  text: string;
  timestamp: string;
}
