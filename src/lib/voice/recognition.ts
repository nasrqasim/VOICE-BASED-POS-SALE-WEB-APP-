import type { VoiceLanguage, VoiceSessionState } from './types';

export interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence?: number;
}

export interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
}

export interface SpeechRecognitionEventLike {
  resultIndex?: number;
  results: SpeechRecognitionResultListLike;
}

export interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

export interface SpeechRecognitionInstanceLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives?: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: (() => void) | null;
  onaudiostart: (() => void) | null;
  onaudioend: (() => void) | null;
  onspeechstart: (() => void) | null;
  onspeechend: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

export type SpeechRecognitionConstructor = new () => SpeechRecognitionInstanceLike;

export function detectSpeechRecognitionVariant(
  win: unknown = typeof window !== 'undefined' ? window : undefined
): 'SpeechRecognition' | 'webkitSpeechRecognition' | 'none' {
  if (!win || typeof win !== 'object') return 'none';
  const w = win as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  if (w.SpeechRecognition) return 'SpeechRecognition';
  if (w.webkitSpeechRecognition) return 'webkitSpeechRecognition';
  return 'none';
}

export function detectSpeechRecognitionConstructor(
  win: unknown = typeof window !== 'undefined' ? window : undefined
): SpeechRecognitionConstructor | null {
  if (!win || typeof win !== 'object') return null;
  const w = win as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function detectBrowserName(ua: string = typeof navigator !== 'undefined' ? navigator.userAgent : ''): string {
  if (!ua) return 'Unknown Browser';
  if (ua.includes('Edg/')) return 'Microsoft Edge';
  if (ua.includes('OPR/') || ua.includes('Opera')) return 'Opera';
  if (ua.includes('Firefox/')) return 'Mozilla Firefox';
  if (ua.includes('Chrome/') && !ua.includes('Edg/')) return 'Google Chrome';
  if (ua.includes('Safari/') && !ua.includes('Chrome/')) return 'Safari';
  return 'Chromium / Other';
}

export interface MappedSpeechError {
  code: string;
  title: string;
  message: string;
  recoverable: boolean;
}

export function mapSpeechError(code: string): MappedSpeechError {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return {
        code,
        title: 'Microphone Permission Denied',
        message:
          'Microphone access was blocked. Click the lock/site-info icon in the browser address bar, allow Microphone for localhost, and click Retry.',
        recoverable: true,
      };
    case 'audio-capture':
      return {
        code,
        title: 'Microphone Unavailable',
        message:
          'No working microphone was detected or it is busy in another app (Zoom, Teams, WhatsApp). Check your mic and retry.',
        recoverable: true,
      };
    case 'no-speech':
      return {
        code,
        title: 'No Speech Detected',
        message: 'No speech was heard. Keep speaking clearly near the microphone or click Retry.',
        recoverable: true,
      };
    case 'network':
      return {
        code,
        title: 'Speech Service Network Error',
        message:
          'Browser speech recognition could not reach its speech service (offline or blocked). You can type or paste commands directly below — all POS & accounting features work 100% offline.',
        recoverable: true,
      };
    case 'language-not-supported':
      return {
        code,
        title: 'Language Not Supported',
        message:
          'The selected voice language is not supported by this browser. Try switching to English Pakistan (en-PK) / English US (en-US) or use manual text input.',
        recoverable: true,
      };
    case 'aborted':
      return {
        code,
        title: 'Listening Stopped',
        message: 'Voice capture was stopped.',
        recoverable: true,
      };
    default:
      return {
        code: code || 'unknown',
        title: 'Recognition Error',
        message: `Voice recognition failed (${code || 'unknown'}). Please retry or use manual text input.`,
        recoverable: true,
      };
  }
}

export interface PermissionCheckResult {
  status: 'granted' | 'denied' | 'prompt' | 'unknown' | 'unsupported';
  hasMicrophone: boolean | null;
  error?: MappedSpeechError;
}

export class VoicePermissionManager {
  static async queryStatus(): Promise<'granted' | 'denied' | 'prompt' | 'unknown' | 'unsupported'> {
    if (typeof navigator === 'undefined') return 'unsupported';
    try {
      if (navigator.permissions && typeof navigator.permissions.query === 'function') {
        const res = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        return res.state;
      }
    } catch {
      // Safari / some browsers throw on 'microphone' permission query
    }
    return 'unknown';
  }

  static async hasAudioInputDevice(): Promise<boolean | null> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return null;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices.some((d) => d.kind === 'audioinput');
    } catch {
      return null;
    }
  }

  /**
   * Verifies microphone access and immediately releases the MediaStream so
   * Web Speech API can claim the device without hardware contention.
   */
  static async ensureMicrophoneAccess(): Promise<PermissionCheckResult> {
    if (typeof navigator === 'undefined') {
      return { status: 'unsupported', hasMicrophone: null };
    }

    const permStatus = await this.queryStatus();
    if (permStatus === 'denied') {
      return {
        status: 'denied',
        hasMicrophone: await this.hasAudioInputDevice(),
        error: mapSpeechError('not-allowed'),
      };
    }

    if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        return { status: 'granted', hasMicrophone: true };
      } catch (err: unknown) {
        const name = (err as { name?: string })?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          return { status: 'denied', hasMicrophone: await this.hasAudioInputDevice(), error: mapSpeechError('not-allowed') };
        }
        if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          return { status: 'prompt', hasMicrophone: false, error: mapSpeechError('audio-capture') };
        }
        if (name === 'NotReadableError' || name === 'TrackStartError') {
          return {
            status: 'granted',
            hasMicrophone: true,
            error: {
              code: 'mic-busy',
              title: 'Microphone Busy',
              message: 'Your microphone is currently in use by another application. Close other audio apps and retry.',
              recoverable: true,
            },
          };
        }
        return { status: permStatus, hasMicrophone: await this.hasAudioInputDevice(), error: mapSpeechError('audio-capture') };
      } finally {
        if (stream) {
          stream.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {
              // ignore
            }
          });
        }
      }
    }

    return { status: permStatus, hasMicrophone: await this.hasAudioInputDevice() };
  }
}

export interface RecognitionTelemetry {
  instanceStatus: string;
  audioCaptureActive: boolean;
  startedAt: string | null;
  lastResultAt: string | null;
  totalResultsCount: number;
  finalResultsCount: number;
  interimResultsCount: number;
  lastRecognizedWords: string;
  lastEndReason: string | null;
  autoRestartEnabled: boolean;
}

export interface VoiceRecognitionCallbacks {
  onStateChange?: (state: VoiceSessionState) => void;
  onStatusMessage?: (msg: string) => void;
  onTranscriptChange?: (payload: { finalText: string; interimText: string; combinedText: string }) => void;
  onError?: (err: MappedSpeechError) => void;
  onSessionEnd?: (finalText: string) => void;
  onAudioActivity?: (active: boolean) => void;
  onSpeechActivity?: (active: boolean) => void;
  onTelemetryChange?: (telemetry: RecognitionTelemetry) => void;
}

export interface StartRecognitionOptions {
  lang: VoiceLanguage;
  continuous: boolean;
  interimResults?: boolean;
  maxAlternatives?: number;
  maxConsecutiveRestarts?: number;
  restartDelayMs?: number;
  preserveTranscript?: boolean;
  skipPermissionPrecheck?: boolean;
}

export class VoiceRecognitionService {
  private recognition: SpeechRecognitionInstanceLike | null = null;
  private isDestroyed = false;
  private isActive = false;
  private shouldContinue = false;
  private intentionalStop = false;
  private pauseRequested = false;
  private hadFatalError = false;
  private finalTranscript = '';
  private interimTranscript = '';
  private consecutiveRestarts = 0;
  private maxConsecutiveRestarts = 6;
  private restartDelayMs = 200;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private currentOptions: StartRecognitionOptions | null = null;

  private telemetry: RecognitionTelemetry = {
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
  };

  private callbacks: VoiceRecognitionCallbacks;
  private winProvider: () => unknown;

  constructor(
    callbacks: VoiceRecognitionCallbacks = {},
    winProvider: () => unknown = () => (typeof window !== 'undefined' ? window : undefined)
  ) {
    this.callbacks = callbacks;
    this.winProvider = winProvider;
    this.devLog('init', { supported: this.isSupported(), variant: this.getVariant() });
  }

  private devLog(event: string, data?: Record<string, unknown>): void {
    if (typeof process !== 'undefined' && process.env.NODE_ENV === 'production') return;
    if (typeof console !== 'undefined' && typeof console.debug === 'function') {
      console.debug(`[VoicePOS:${event}]`, data || {});
    }
  }

  private emitTelemetry(patch: Partial<RecognitionTelemetry>): void {
    this.telemetry = { ...this.telemetry, ...patch };
    this.callbacks.onTelemetryChange?.({ ...this.telemetry });
  }

  public isSupported(): boolean {
    return detectSpeechRecognitionConstructor(this.winProvider()) !== null;
  }

  public getVariant(): 'SpeechRecognition' | 'webkitSpeechRecognition' | 'none' {
    return detectSpeechRecognitionVariant(this.winProvider());
  }

  public getIsActive(): boolean {
    return this.isActive;
  }

  public getFinalTranscript(): string {
    return this.finalTranscript.trim();
  }

  /**
   * Sync manual edits or Clear Transcript from UI without wiping during restarts.
   */
  public setBaseTranscript(text: string): void {
    this.finalTranscript = text.trim();
    this.interimTranscript = '';
  }

  public clearTranscript(): void {
    this.finalTranscript = '';
    this.interimTranscript = '';
    this.callbacks.onTranscriptChange?.({ finalText: '', interimText: '', combinedText: '' });
  }

  private clearRestartTimer(): void {
    if (this.restartTimer !== null) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }

  public async start(options: StartRecognitionOptions): Promise<boolean> {
    if (this.isDestroyed) return false;

    const SR = detectSpeechRecognitionConstructor(this.winProvider());
    if (!SR) {
      this.callbacks.onStateChange?.('unsupported');
      this.emitTelemetry({ instanceStatus: 'unsupported' });
      this.callbacks.onError?.({
        code: 'unsupported',
        title: 'Speech Recognition Unsupported',
        message:
          'This browser does not support Web Speech API. Use Google Chrome or Microsoft Edge on Windows, or type/paste commands in the text box below.',
        recoverable: false,
      });
      return false;
    }

    // Prevent duplicate concurrent instances
    this.clearRestartTimer();
    this.cleanupInstance();

    this.currentOptions = options;
    this.intentionalStop = false;
    this.pauseRequested = false;
    this.hadFatalError = false;
    this.shouldContinue = options.continuous;
    this.consecutiveRestarts = 0;
    this.maxConsecutiveRestarts = options.maxConsecutiveRestarts ?? 6;
    this.restartDelayMs = options.restartDelayMs ?? 200;

    // Preserve previous finalized transcript by default unless preserveTranscript === false
    if (options.preserveTranscript === false) {
      this.finalTranscript = '';
    }
    this.interimTranscript = '';

    this.emitTelemetry({
      autoRestartEnabled: options.continuous,
      lastEndReason: null,
      instanceStatus: 'starting',
    });

    if (!options.skipPermissionPrecheck) {
      this.callbacks.onStateChange?.('requesting_permission');
      this.callbacks.onStatusMessage?.('Checking microphone permission…');
      const perm = await VoicePermissionManager.ensureMicrophoneAccess();
      if (this.isDestroyed || this.intentionalStop || this.pauseRequested) return false;
      if (perm.error) {
        this.shouldContinue = false;
        this.callbacks.onStateChange?.('error');
        this.callbacks.onStatusMessage?.(perm.error.message);
        this.emitTelemetry({ instanceStatus: 'permission-error', lastEndReason: perm.error.code });
        this.callbacks.onError?.(perm.error);
        return false;
      }
    }

    return this.launchInstance(SR, options);
  }

  private launchInstance(SR: SpeechRecognitionConstructor, options: StartRecognitionOptions): boolean {
    if (this.isDestroyed || this.intentionalStop || this.pauseRequested) return false;

    try {
      const rec = new SR();
      rec.lang = options.lang;
      rec.interimResults = options.interimResults ?? true;
      rec.continuous = options.continuous;
      rec.maxAlternatives = options.maxAlternatives ?? 3;

      rec.onstart = () => {
        if (this.isDestroyed) return;
        this.isActive = true;
        this.devLog('start', { lang: options.lang, continuous: options.continuous });
        this.callbacks.onStateChange?.('listening');
        this.callbacks.onStatusMessage?.(
          `Listening (${options.lang})… Speak complete sentences naturally; click Stop Listening when done.`
        );
        this.emitTelemetry({
          instanceStatus: 'listening',
          startedAt: new Date().toLocaleTimeString(),
        });
      };

      rec.onaudiostart = () => {
        if (this.isDestroyed) return;
        this.devLog('audiostart');
        this.callbacks.onAudioActivity?.(true);
        this.emitTelemetry({ audioCaptureActive: true });
      };

      rec.onaudioend = () => {
        if (this.isDestroyed) return;
        this.devLog('audioend');
        this.callbacks.onAudioActivity?.(false);
        this.emitTelemetry({ audioCaptureActive: false });
      };

      rec.onspeechstart = () => {
        if (this.isDestroyed) return;
        this.devLog('speechstart');
        this.callbacks.onSpeechActivity?.(true);
      };

      rec.onspeechend = () => {
        if (this.isDestroyed) return;
        this.devLog('speechend');
        this.callbacks.onSpeechActivity?.(false);
      };

      rec.onresult = (event: SpeechRecognitionEventLike) => {
        if (this.isDestroyed) return;

        // Reset consecutive silent-restart counter because real speech results arrived
        this.consecutiveRestarts = 0;

        const startIdx = typeof event.resultIndex === 'number' ? event.resultIndex : 0;
        let interimChunk = '';
        let latestFinalChunk = '';

        for (let i = startIdx; i < event.results.length; i++) {
          const res = event.results[i];
          const rawPiece = (res[0]?.transcript ?? '').trim();
          if (!rawPiece) continue;

          if (res.isFinal) {
            latestFinalChunk = latestFinalChunk ? `${latestFinalChunk} ${rawPiece}` : rawPiece;
            this.finalTranscript = this.finalTranscript
              ? `${this.finalTranscript.trim()} ${rawPiece}`
              : rawPiece;
            this.emitTelemetry({ finalResultsCount: this.telemetry.finalResultsCount + 1 });
            this.devLog('final', { length: rawPiece.length });
          } else {
            interimChunk = interimChunk ? `${interimChunk} ${rawPiece}` : rawPiece;
            this.emitTelemetry({ interimResultsCount: this.telemetry.interimResultsCount + 1 });
            this.devLog('interim', { length: rawPiece.length });
          }
        }

        this.interimTranscript = interimChunk.trim();
        const finalText = this.finalTranscript.trim();
        const interimText = this.interimTranscript;
        const combinedText = [finalText, interimText].filter(Boolean).join(' ').trim();

        this.emitTelemetry({
          totalResultsCount: this.telemetry.totalResultsCount + 1,
          lastResultAt: new Date().toLocaleTimeString(),
          lastRecognizedWords: (interimText || latestFinalChunk || combinedText).slice(-80),
        });

        this.callbacks.onTranscriptChange?.({
          finalText,
          interimText,
          combinedText,
        });
      };

      rec.onerror = (event: SpeechRecognitionErrorEventLike) => {
        if (this.isDestroyed) return;
        this.isActive = false;
        this.callbacks.onAudioActivity?.(false);
        this.callbacks.onSpeechActivity?.(false);
        this.devLog('error', { error: event.error, message: event.message });

        if ((this.intentionalStop || this.pauseRequested) && event.error === 'aborted') {
          this.emitTelemetry({ lastEndReason: 'intentional-stop' });
          return;
        }

        // In continuous mode, 'no-speech' during a pause should allow controlled restart instead of aborting
        if (event.error === 'no-speech' && this.shouldContinue && options.continuous) {
          this.emitTelemetry({ lastEndReason: 'no-speech-pause' });
          return;
        }

        this.hadFatalError = true;
        this.shouldContinue = false;
        const mapped = mapSpeechError(event.error);
        this.callbacks.onStateChange?.('error');
        this.callbacks.onStatusMessage?.(mapped.message);
        this.emitTelemetry({
          instanceStatus: 'error',
          lastEndReason: `error:${event.error}`,
        });
        this.callbacks.onError?.(mapped);
      };

      rec.onend = () => {
        if (this.isDestroyed) return;
        this.isActive = false;
        this.callbacks.onAudioActivity?.(false);
        this.callbacks.onSpeechActivity?.(false);
        this.devLog('end', {
          shouldContinue: this.shouldContinue,
          intentionalStop: this.intentionalStop,
          pauseRequested: this.pauseRequested,
          hadFatalError: this.hadFatalError,
          restarts: this.consecutiveRestarts,
        });

        // Promote any unfinalized interim words so pauses/restarts never drop spoken words
        if (this.interimTranscript) {
          this.finalTranscript = this.finalTranscript
            ? `${this.finalTranscript.trim()} ${this.interimTranscript}`
            : this.interimTranscript;
          this.interimTranscript = '';
          const promoted = this.finalTranscript.trim();
          this.callbacks.onTranscriptChange?.({
            finalText: promoted,
            interimText: '',
            combinedText: promoted,
          });
        }

        const currentFinal = this.finalTranscript.trim();

        // Controlled restart when user has NOT stopped/paused and browser ended session on its own
        if (
          this.shouldContinue &&
          !this.intentionalStop &&
          !this.pauseRequested &&
          !this.hadFatalError &&
          this.consecutiveRestarts < this.maxConsecutiveRestarts
        ) {
          this.consecutiveRestarts += 1;
          this.devLog('restart', { attempt: this.consecutiveRestarts, delayMs: this.restartDelayMs });
          this.emitTelemetry({
            instanceStatus: `restarting (${this.consecutiveRestarts}/${this.maxConsecutiveRestarts})`,
            lastEndReason: 'browser-auto-restart',
          });
          this.clearRestartTimer();
          this.restartTimer = setTimeout(() => {
            if (!this.isDestroyed && this.shouldContinue && !this.intentionalStop && !this.pauseRequested) {
              this.launchInstance(SR, options);
            }
          }, this.restartDelayMs);
          return;
        }

        if (this.pauseRequested) {
          this.emitTelemetry({ instanceStatus: 'paused', lastEndReason: 'paused' });
          this.callbacks.onStateChange?.('paused');
          this.callbacks.onStatusMessage?.('Listening paused. Existing transcript preserved — click Resume to continue.');
          return;
        }

        if (!this.hadFatalError) {
          const reason = this.intentionalStop ? 'user-stopped' : 'session-ended';
          this.emitTelemetry({ instanceStatus: 'idle', lastEndReason: reason });
          this.callbacks.onSessionEnd?.(currentFinal);
        }
      };

      this.recognition = rec;
      rec.start();
      return true;
    } catch (err: unknown) {
      this.isActive = false;
      this.hadFatalError = true;
      this.shouldContinue = false;
      const errName = (err as { name?: string })?.name || '';
      const code = errName === 'NotAllowedError' ? 'not-allowed' : 'audio-capture';
      const mapped = mapSpeechError(code);
      this.devLog('launch-exception', { errName });
      this.callbacks.onStateChange?.('error');
      this.callbacks.onStatusMessage?.(mapped.message);
      this.emitTelemetry({ instanceStatus: 'error', lastEndReason: `exception:${errName}` });
      this.callbacks.onError?.(mapped);
      return false;
    }
  }

  public stop(): void {
    this.shouldContinue = false;
    this.intentionalStop = true;
    this.pauseRequested = false;
    this.clearRestartTimer();

    if (this.recognition && this.isActive) {
      try {
        this.recognition.stop();
        return;
      } catch {
        // fall through
      }
    }

    // If not currently active (e.g., between restart delay or paused), finalize immediately
    this.isActive = false;
    if (this.interimTranscript) {
      this.finalTranscript = this.finalTranscript
        ? `${this.finalTranscript.trim()} ${this.interimTranscript}`
        : this.interimTranscript;
      this.interimTranscript = '';
    }
    const text = this.finalTranscript.trim();
    this.emitTelemetry({ instanceStatus: 'idle', lastEndReason: 'user-stopped' });
    this.callbacks.onTranscriptChange?.({ finalText: text, interimText: '', combinedText: text });
    this.callbacks.onSessionEnd?.(text);
  }

  public pause(): void {
    if (!this.isActive && this.restartTimer === null) return;
    this.shouldContinue = false;
    this.pauseRequested = true;
    this.intentionalStop = false;
    this.clearRestartTimer();

    if (this.recognition && this.isActive) {
      try {
        this.recognition.stop();
        return;
      } catch {
        // fall through
      }
    }
    this.isActive = false;
    this.emitTelemetry({ instanceStatus: 'paused', lastEndReason: 'paused' });
    this.callbacks.onStateChange?.('paused');
    this.callbacks.onStatusMessage?.('Listening paused. Click Resume to continue speaking.');
  }

  public async resume(): Promise<boolean> {
    if (!this.currentOptions) return false;
    return this.start({ ...this.currentOptions, preserveTranscript: true });
  }

  public cancel(): void {
    this.shouldContinue = false;
    this.intentionalStop = true;
    this.pauseRequested = false;
    this.clearRestartTimer();
    this.isActive = false;
    this.finalTranscript = '';
    this.interimTranscript = '';
    this.cleanupInstance();
    this.emitTelemetry({ instanceStatus: 'idle', audioCaptureActive: false, lastEndReason: 'cancelled' });
    this.callbacks.onTranscriptChange?.({ finalText: '', interimText: '', combinedText: '' });
    this.callbacks.onStateChange?.('idle');
    this.callbacks.onStatusMessage?.('Cancelled. Tap the microphone or type a command.');
  }

  private cleanupInstance(): void {
    const rec = this.recognition;
    if (!rec) return;
    this.recognition = null;
    rec.onstart = null;
    rec.onaudiostart = null;
    rec.onaudioend = null;
    rec.onspeechstart = null;
    rec.onspeechend = null;
    rec.onresult = null;
    rec.onerror = null;
    rec.onend = null;
    try {
      rec.abort();
    } catch {
      // ignore
    }
  }

  public destroy(): void {
    this.devLog('destroy');
    this.isDestroyed = true;
    this.shouldContinue = false;
    this.intentionalStop = true;
    this.pauseRequested = false;
    this.clearRestartTimer();
    this.isActive = false;
    this.cleanupInstance();
  }
}

export class SpeechSynthesisService {
  static isSupported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
  }

  static hasVoiceForLang(langPrefix: string): boolean {
    if (!this.isSupported()) return false;
    const voices = window.speechSynthesis.getVoices();
    return voices.some((v) => v.lang.toLowerCase().startsWith(langPrefix.toLowerCase()));
  }

  static stop(): void {
    if (!this.isSupported()) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }

  static speak(
    text: string,
    options: { lang?: string; rate?: number; onStart?: () => void; onEnd?: () => void } = {}
  ): void {
    if (!this.isSupported() || !text.trim()) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      const voices = window.speechSynthesis.getVoices();
      const targetLang = options.lang || 'en-PK';
      const prefix = targetLang.split('-')[0].toLowerCase();

      const exactVoice = voices.find((v) => v.lang.toLowerCase() === targetLang.toLowerCase());
      const prefixVoice = voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
      const fallbackEn = voices.find((v) => v.lang.toLowerCase().startsWith('en'));

      const chosen = exactVoice || prefixVoice || fallbackEn || null;
      if (chosen) {
        utter.voice = chosen;
        utter.lang = chosen.lang;
      } else {
        utter.lang = 'en-US';
      }
      utter.rate = options.rate ?? 1.0;
      utter.onstart = () => options.onStart?.();
      utter.onend = () => options.onEnd?.();
      utter.onerror = () => options.onEnd?.();
      window.speechSynthesis.speak(utter);
    } catch {
      options.onEnd?.();
    }
  }
}
