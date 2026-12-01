import { describe, it, expect } from 'vitest';
import {
  detectSpeechRecognitionConstructor,
  mapSpeechError,
  VoiceRecognitionService,
  type SpeechRecognitionInstanceLike,
} from '../recognition';
import type { VoiceSessionState } from '../types';

class MockSpeechRecognition implements SpeechRecognitionInstanceLike {
  static instances: MockSpeechRecognition[] = [];
  static lastInstance: MockSpeechRecognition | null = null;
  static startCount = 0;
  static stopCount = 0;
  static abortCount = 0;

  lang = '';
  interimResults = false;
  continuous = false;
  maxAlternatives = 1;
  onstart: (() => void) | null = null;
  onaudiostart: (() => void) | null = null;
  onaudioend: (() => void) | null = null;
  onspeechstart: (() => void) | null = null;
  onspeechend: (() => void) | null = null;
  onresult: ((e: any) => void) | null = null;
  onerror: ((e: any) => void) | null = null;
  onend: (() => void) | null = null;

  constructor() {
    MockSpeechRecognition.lastInstance = this;
    MockSpeechRecognition.instances.push(this);
  }

  start() {
    MockSpeechRecognition.startCount += 1;
    this.onstart?.();
  }
  stop() {
    MockSpeechRecognition.stopCount += 1;
    this.onend?.();
  }
  abort() {
    MockSpeechRecognition.abortCount += 1;
  }

  emitResult(results: Array<{ transcript: string; isFinal: boolean }>, resultIndex = 0) {
    const list: any = { length: results.length };
    results.forEach((r, i) => {
      list[i] = { isFinal: r.isFinal, length: 1, 0: { transcript: r.transcript } };
    });
    this.onresult?.({ resultIndex, results: list });
  }

  emitError(error: string) {
    this.onerror?.({ error });
    this.onend?.();
  }

  emitUnexpectedEnd() {
    this.onend?.();
  }
}

describe('SpeechRecognition Integration Tests (Mocked Web Speech API)', () => {
  it('detects SpeechRecognition and webkitSpeechRecognition, and handles unsupported browsers', () => {
    expect(detectSpeechRecognitionConstructor({})).toBeNull();
    expect(detectSpeechRecognitionConstructor({ SpeechRecognition: MockSpeechRecognition })).toBe(MockSpeechRecognition);
    expect(detectSpeechRecognitionConstructor({ webkitSpeechRecognition: MockSpeechRecognition })).toBe(MockSpeechRecognition);
  });

  it('transitions to unsupported state when browser lacks Web Speech API', async () => {
    const states: VoiceSessionState[] = [];
    const errors: string[] = [];
    const svc = new VoiceRecognitionService(
      {
        onStateChange: (s) => states.push(s),
        onError: (e) => errors.push(e.code),
      },
      () => ({})
    );
    expect(svc.isSupported()).toBe(false);
    const ok = await svc.start({ lang: 'en-PK', continuous: true, skipPermissionPrecheck: true });
    expect(ok).toBe(false);
    expect(states).toContain('unsupported');
    expect(errors).toContain('unsupported');
  });

  it('accumulates complete multi-phrase sentences without overwriting or duplicating', async () => {
    let latestFinal = '';
    let latestInterim = '';
    let latestCombined = '';
    let endedText = '';

    const svc = new VoiceRecognitionService(
      {
        onTranscriptChange: (p) => {
          latestFinal = p.finalText;
          latestInterim = p.interimText;
          latestCombined = p.combinedText;
        },
        onSessionEnd: (t) => {
          endedText = t;
        },
      },
      () => ({ SpeechRecognition: MockSpeechRecognition })
    );

    await svc.start({
      lang: 'en-PK',
      continuous: true,
      maxAlternatives: 3,
      skipPermissionPrecheck: true,
    });

    const inst = MockSpeechRecognition.lastInstance!;
    expect(inst.continuous).toBe(true);
    expect(inst.interimResults).toBe(true);
    expect(inst.maxAlternatives).toBe(3);

    // Part 1: interim then final
    inst.emitResult([{ transcript: 'Ahmed ko paanch', isFinal: false }], 0);
    expect(latestInterim).toBe('Ahmed ko paanch');
    expect(latestCombined).toBe('Ahmed ko paanch');

    inst.emitResult([{ transcript: 'Ahmed ko paanch ton cement', isFinal: true }], 0);
    expect(latestFinal).toBe('Ahmed ko paanch ton cement');
    expect(latestInterim).toBe('');
    expect(latestCombined).toBe('Ahmed ko paanch ton cement');

    // Part 2: next phrase arrives at resultIndex = 1 — must NOT duplicate Part 1!
    inst.emitResult(
      [
        { transcript: 'Ahmed ko paanch ton cement', isFinal: true },
        { transcript: '25000 rupay per ton ke hisaab se sell karo', isFinal: true },
      ],
      1
    );
    expect(latestFinal).toBe('Ahmed ko paanch ton cement 25000 rupay per ton ke hisaab se sell karo');

    // Part 3: final phrase 3 arrives at resultIndex = 2
    inst.emitResult(
      [
        { transcript: 'Ahmed ko paanch ton cement', isFinal: true },
        { transcript: '25000 rupay per ton ke hisaab se sell karo', isFinal: true },
        { transcript: '50000 cash receive karo', isFinal: true },
      ],
      2
    );

    svc.stop();
    expect(endedText).toBe(
      'Ahmed ko paanch ton cement 25000 rupay per ton ke hisaab se sell karo 50000 cash receive karo'
    );
    svc.destroy();
  });

  it('preserves existing transcript across browser unexpected end & automatic restart, and promotes unfinalized interim', async () => {
    let latestCombined = '';
    const svc = new VoiceRecognitionService(
      {
        onTranscriptChange: (p) => {
          latestCombined = p.combinedText;
        },
      },
      () => ({ SpeechRecognition: MockSpeechRecognition })
    );

    await svc.start({
      lang: 'en-PK',
      continuous: true,
      restartDelayMs: 10,
      skipPermissionPrecheck: true,
    });

    const firstInst = MockSpeechRecognition.lastInstance!;
    firstInst.emitResult([{ transcript: 'Ahmed ko paanch ton cement', isFinal: true }], 0);
    // Simulate Chrome ending mid-phrase with an interim result
    firstInst.emitResult(
      [
        { transcript: 'Ahmed ko paanch ton cement', isFinal: true },
        { transcript: '25000 rupay', isFinal: false },
      ],
      1
    );

    firstInst.emitUnexpectedEnd();
    expect(latestCombined).toBe('Ahmed ko paanch ton cement 25000 rupay');

    // Wait for controlled auto-restart
    await new Promise((r) => setTimeout(r, 30));
    const secondInst = MockSpeechRecognition.lastInstance!;
    expect(secondInst).not.toBe(firstInst);

    // New recognition instance starts with fresh results[0], must APPEND rather than overwrite!
    secondInst.emitResult([{ transcript: '50000 cash receive karo', isFinal: true }], 0);
    expect(latestCombined).toBe('Ahmed ko paanch ton cement 25000 rupay 50000 cash receive karo');

    svc.destroy();
  });

  it('supports Pause, Resume, Stop (preserving text), and Clear Transcript', async () => {
    let latestCombined = '';
    const svc = new VoiceRecognitionService(
      {
        onTranscriptChange: (p) => {
          latestCombined = p.combinedText;
        },
      },
      () => ({ SpeechRecognition: MockSpeechRecognition })
    );

    await svc.start({ lang: 'en-PK', continuous: true, skipPermissionPrecheck: true });
    MockSpeechRecognition.lastInstance!.emitResult([{ transcript: 'First sentence.', isFinal: true }], 0);

    svc.pause();
    expect(latestCombined).toBe('First sentence.');

    await svc.resume();
    MockSpeechRecognition.lastInstance!.emitResult([{ transcript: 'Second sentence.', isFinal: true }], 0);
    expect(latestCombined).toBe('First sentence. Second sentence.');

    svc.stop();
    expect(latestCombined).toBe('First sentence. Second sentence.');

    svc.clearTranscript();
    expect(latestCombined).toBe('');
    svc.destroy();
  });

  it('preserves legitimate repeated words in a single phrase', async () => {
    let latestCombined = '';
    const svc = new VoiceRecognitionService(
      { onTranscriptChange: (p) => { latestCombined = p.combinedText; } },
      () => ({ SpeechRecognition: MockSpeechRecognition })
    );

    await svc.start({ lang: 'en-PK', continuous: true, skipPermissionPrecheck: true });
    MockSpeechRecognition.lastInstance!.emitResult([{ transcript: 'bag bag cement five five', isFinal: true }], 0);
    expect(latestCombined).toBe('bag bag cement five five');
    svc.destroy();
  });

  it('preserves error state when onerror is followed by onend', async () => {
    const states: VoiceSessionState[] = [];
    let endCalled = false;
    let lastErrCode = '';

    const svc = new VoiceRecognitionService(
      {
        onStateChange: (s) => states.push(s),
        onError: (e) => {
          lastErrCode = e.code;
        },
        onSessionEnd: () => {
          endCalled = true;
        },
      },
      () => ({ webkitSpeechRecognition: MockSpeechRecognition })
    );

    await svc.start({ lang: 'ur-PK', continuous: true, skipPermissionPrecheck: true });
    MockSpeechRecognition.lastInstance!.emitError('not-allowed');

    expect(lastErrCode).toBe('not-allowed');
    expect(states[states.length - 1]).toBe('error');
    expect(endCalled).toBe(false);
    svc.destroy();
  });

  it('cleans up duplicate instances on repeated start and on destroy()', async () => {
    MockSpeechRecognition.abortCount = 0;
    const svc = new VoiceRecognitionService({}, () => ({ SpeechRecognition: MockSpeechRecognition }));

    await svc.start({ lang: 'en-PK', continuous: true, skipPermissionPrecheck: true });
    await svc.start({ lang: 'en-PK', continuous: true, skipPermissionPrecheck: true });
    expect(MockSpeechRecognition.abortCount).toBeGreaterThanOrEqual(1);

    svc.destroy();
    expect(MockSpeechRecognition.abortCount).toBeGreaterThanOrEqual(2);
    expect(svc.getIsActive()).toBe(false);
  });

  it('maps all Web Speech error codes to human-readable messages', () => {
    for (const code of ['not-allowed', 'audio-capture', 'no-speech', 'network', 'language-not-supported', 'aborted']) {
      const mapped = mapSpeechError(code);
      expect(mapped.title.length).toBeGreaterThan(3);
      expect(mapped.message.length).toBeGreaterThan(10);
    }
  });
});
