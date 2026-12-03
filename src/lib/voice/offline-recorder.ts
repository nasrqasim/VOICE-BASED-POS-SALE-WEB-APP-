/**
 * 100% Offline Browser Audio Capture + Energy VAD + 16kHz Mono WAV Encoder.
 * Captures speech segments locally using Web Audio API and sends audio only
 * to the local localhost /api/voice/transcribe (whisper.cpp) endpoint.
 */

export function downsampleTo16k(input: Float32Array, inputSampleRate: number): Float32Array {
  if (inputSampleRate === 16000) return input;
  const ratio = inputSampleRate / 16000;
  const newLength = Math.max(1, Math.round(input.length / ratio));
  const result = new Float32Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;

  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.min(input.length, Math.round((offsetResult + 1) * ratio));
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer; i++) {
      accum += input[i];
      count += 1;
    }
    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult += 1;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

export function encodeWav16kMono(samples: Float32Array, sampleRate = 16000): ArrayBuffer {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return buffer;
}

export function computeRms(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i] * samples[i];
  }
  return Math.sqrt(sum / Math.max(1, samples.length));
}

export interface OfflineRecorderCallbacks {
  onLevel?: (rmsNormalized: number, isSpeaking: boolean) => void;
  onSpeechStart?: () => void;
  onUtteranceReady?: (wavBlob: Blob, durationMs: number) => void;
  onError?: (code: string, message: string) => void;
  onStateChange?: (active: boolean) => void;
}

export class OfflineAudioVadRecorder {
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private silentGain: GainNode | null = null;

  private isRunning = false;
  private mutedForTts = false;
  private callbacks: OfflineRecorderCallbacks;

  // VAD & buffering state at 16kHz
  private preRollChunks: Float32Array[] = [];
  private activeChunks: Float32Array[] = [];
  private isSpeaking = false;
  private noiseFloor = 0.008;
  private lastSpeechAt = 0;
  private utteranceStartedAt = 0;
  private readonly preRollMaxChunks = 6; // ~0.5s
  private readonly silenceHangoverMs = 1350;
  private readonly maxUtteranceMs = 25000;
  private readonly minUtteranceSamples = 16000 * 0.35; // 350ms
  private restartCount = 0;

  constructor(callbacks: OfflineRecorderCallbacks = {}) {
    this.callbacks = callbacks;
  }

  public getRestartCount(): number {
    return this.restartCount;
  }

  public setMutedForTTS(muted: boolean): void {
    this.mutedForTts = muted;
    if (muted && this.isSpeaking) {
      // Discard half-captured TTS bleed cleanly
      this.isSpeaking = false;
      this.activeChunks = [];
      this.preRollChunks = [];
    }
  }

  public getIsRunning(): boolean {
    return this.isRunning;
  }

  public async start(): Promise<boolean> {
    if (this.isRunning) return true;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.callbacks.onError?.('unsupported', 'Microphone capture API is not available in this browser.');
      return false;
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new AudioCtx();
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume();
      }

      this.sourceNode = this.audioCtx.createMediaStreamSource(this.stream);
      this.processorNode = this.audioCtx.createScriptProcessor(4096, 1, 1);
      // Connect via 0-gain node so ScriptProcessor runs without speaker feedback
      this.silentGain = this.audioCtx.createGain();
      this.silentGain.gain.value = 0;

      this.processorNode.onaudioprocess = (ev) => {
        if (!this.isRunning || this.mutedForTts || !this.audioCtx) {
          this.callbacks.onLevel?.(0, false);
          return;
        }
        const raw = ev.inputBuffer.getChannelData(0);
        const resampled = downsampleTo16k(raw, this.audioCtx.sampleRate);
        this.processFrame(resampled);
      };

      this.sourceNode.connect(this.processorNode);
      this.processorNode.connect(this.silentGain);
      this.silentGain.connect(this.audioCtx.destination);

      // Monitor OS audio track or AudioContext interruptions and surface recoverable error
      const tracks = this.stream.getAudioTracks();
      if (tracks[0]) {
        tracks[0].onended = () => {
          if (this.isRunning) {
            this.restartCount += 1;
            this.callbacks.onError?.('track-ended', 'Microphone audio stream disconnected. Attempting recovery…');
          }
        };
      }
      this.audioCtx.onstatechange = () => {
        if (this.isRunning && this.audioCtx?.state === 'suspended') {
          this.audioCtx.resume().catch(() => {});
        }
      };

      this.isRunning = true;
      this.callbacks.onStateChange?.(true);
      return true;
    } catch (err: unknown) {
      const name = (err as { name?: string })?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        this.callbacks.onError?.(
          'not-allowed',
          'Microphone permission was denied. Allow Microphone access for localhost and retry.'
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        this.callbacks.onError?.('audio-capture', 'No microphone device found. Connect a microphone and retry.');
      } else {
        this.callbacks.onError?.('audio-capture', `Could not start microphone capture (${name || 'error'}).`);
      }
      this.stop();
      return false;
    }
  }

  private processFrame(frame16k: Float32Array): void {
    const rms = computeRms(frame16k);
    const now = Date.now();
    const threshold = Math.max(0.013, this.noiseFloor * 2.4);

    if (!this.isSpeaking) {
      // Smoothly adapt ambient shop noise floor while idle
      this.noiseFloor = this.noiseFloor * 0.94 + Math.min(rms, 0.04) * 0.06;
      this.preRollChunks.push(frame16k);
      if (this.preRollChunks.length > this.preRollMaxChunks) {
        this.preRollChunks.shift();
      }

      if (rms >= threshold) {
        this.isSpeaking = true;
        this.utteranceStartedAt = now;
        this.lastSpeechAt = now;
        this.activeChunks = [...this.preRollChunks];
        this.preRollChunks = [];
        this.callbacks.onSpeechStart?.();
      }
    } else {
      this.activeChunks.push(frame16k);
      if (rms >= threshold * 0.75) {
        this.lastSpeechAt = now;
      }

      const elapsed = now - this.utteranceStartedAt;
      const silenceFor = now - this.lastSpeechAt;

      if (silenceFor >= this.silenceHangoverMs || elapsed >= this.maxUtteranceMs) {
        this.flushUtterance();
      }
    }

    const levelNorm = Math.min(1, rms / 0.12);
    this.callbacks.onLevel?.(levelNorm, this.isSpeaking);
  }

  public flushUtterance(): void {
    if (!this.isSpeaking && this.activeChunks.length === 0) return;
    const chunks = this.activeChunks;
    this.isSpeaking = false;
    this.activeChunks = [];

    let totalLen = 0;
    for (const c of chunks) totalLen += c.length;
    if (totalLen < this.minUtteranceSamples) return;

    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.length;
    }

    const wavBuf = encodeWav16kMono(merged, 16000);
    const blob = new Blob([wavBuf], { type: 'audio/wav' });
    const durationMs = Math.round((totalLen / 16000) * 1000);
    this.callbacks.onUtteranceReady?.(blob, durationMs);
  }

  public stop(): void {
    this.isRunning = false;
    this.isSpeaking = false;
    this.activeChunks = [];
    this.preRollChunks = [];

    if (this.processorNode) {
      this.processorNode.onaudioprocess = null;
      try {
        this.processorNode.disconnect();
      } catch {
        // ignore
      }
      this.processorNode = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }
    if (this.silentGain) {
      try {
        this.silentGain.disconnect();
      } catch {
        // ignore
      }
      this.silentGain = null;
    }
    if (this.audioCtx) {
      try {
        this.audioCtx.close();
      } catch {
        // ignore
      }
      this.audioCtx = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      this.stream = null;
    }

    this.callbacks.onLevel?.(0, false);
    this.callbacks.onStateChange?.(false);
  }
}
