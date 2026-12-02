import { describe, it, expect } from 'vitest';
import { execSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  detectGlobalControl,
  detectWakeWord,
  extractCustomerFields,
  extractExpenseFields,
  isExplicitConfirmation,
  isExplicitRejection,
  matchDirectNavigation,
} from '../global-interpreter';
import { computeRms, downsampleTo16k, encodeWav16kMono } from '../offline-recorder';
import { getLocalWhisperStatus, transcribeAudioBuffer } from '../whisper-engine';

describe('Wake Word Detection ("SYSTEM") & Global Controls', () => {
  it('detects standalone wake word and one-shot commands starting with SYSTEM', () => {
    expect(detectWakeWord('System')).toEqual({ detected: true, commandAfterWakeWord: '' });
    expect(detectWakeWord('System, create a new customer.')).toEqual({
      detected: true,
      commandAfterWakeWord: 'create a new customer.',
    });
    expect(detectWakeWord('Hey system, receive 5000 rupees from Ali Raza')).toEqual({
      detected: true,
      commandAfterWakeWord: 'receive 5000 rupees from Ali Raza',
    });
    expect(detectWakeWord('سسٹم نیا کسٹمر بنائیں')).toEqual({
      detected: true,
      commandAfterWakeWord: 'نیا کسٹمر بنائیں',
    });
    expect(detectWakeWord('ambient shop noise without wake word')).toEqual({
      detected: false,
      commandAfterWakeWord: 'ambient shop noise without wake word',
    });
  });

  it('recognizes all global control & interruption commands', () => {
    expect(detectGlobalControl('stop')).toBe('STOP');
    expect(detectGlobalControl('pause listening')).toBe('PAUSE');
    expect(detectGlobalControl('resume')).toBe('RESUME');
    expect(detectGlobalControl('repeat')).toBe('REPEAT');
    expect(detectGlobalControl('cancel current task')).toBe('CANCEL');
    expect(detectGlobalControl('go back')).toBe('GO_BACK');
    expect(detectGlobalControl('open dashboard')).toBe('OPEN_DASHBOARD');
    expect(detectGlobalControl('turn voice off')).toBe('DISABLE_VOICE');
    expect(detectGlobalControl('help')).toBe('HELP');
  });

  it('requires explicit confirmation and rejects silence or ambiguous okay', () => {
    expect(isExplicitConfirmation('Confirm')).toBe(true);
    expect(isExplicitConfirmation('Yes, save')).toBe(true);
    expect(isExplicitConfirmation('Confirm sale')).toBe(true);
    expect(isExplicitConfirmation('')).toBe(false);
    expect(isExplicitConfirmation('okay')).toBe(false);
    expect(isExplicitRejection('cancel')).toBe(true);
  });
});

describe('Global Page Navigation & Field Extraction', () => {
  it('maps navigation commands to real ERP routes', () => {
    expect(matchDirectNavigation('open customers')?.path).toBe('/customers');
    expect(matchDirectNavigation('open vendors')?.path).toBe('/vendors');
    expect(matchDirectNavigation('open sales invoices')?.path).toBe('/sales');
    expect(matchDirectNavigation('open purchases')?.path).toBe('/purchases');
    expect(matchDirectNavigation('open expenses')?.path).toBe('/finance/expenses');
    expect(matchDirectNavigation('open inventory')?.path).toBe('/items');
    expect(matchDirectNavigation('open cash book')?.path).toBe('/finance/cash');
    expect(matchDirectNavigation('open reports')?.path).toBe('/reports');
    expect(matchDirectNavigation('show low-stock products')?.path).toBe('/items?lowStock=1');
  });

  it('extracts customer details and detects missing debit/credit direction', () => {
    const ambiguousDir = extractCustomerFields('Ali Raza, phone 03001234567, address Hub, opening balance twenty thousand');
    expect(ambiguousDir.name).toBe('Ali Raza');
    expect(ambiguousDir.phone).toBe('03001234567');
    expect(ambiguousDir.address).toBe('Hub');
    expect(ambiguousDir.openingBalancePkr).toBe(20000);
    expect(ambiguousDir.openingBalanceType).toBeNull();

    const explicitDebit = extractCustomerFields('opening debit balance twenty thousand', ambiguousDir);
    expect(explicitDebit.openingBalanceType).toBe('due');
  });

  it('matches Diesel expense to Fuel category without creating duplicates', () => {
    const cats = [
      { id: 1, name: 'Transport' },
      { id: 2, name: 'Fuel' },
      { id: 3, name: 'Electricity' },
    ];
    const ok = extractExpenseFields('Diesel expense three thousand rupees, paid in cash', cats);
    expect(ok.draft.categoryId).toBe(2);
    expect(ok.draft.amountPkr).toBe(3000);
    expect(ok.draft.method).toBe('cash');
    expect(ok.unmatchedCategoryName).toBeNull();
  });
});

describe('Offline PCM Audio & RIFF WAV Encoder', () => {
  it('downsamples 48kHz to 16kHz and writes a valid RIFF WAVE PCM header', () => {
    const fake48k = new Float32Array(4800).fill(0.25); // 100ms
    const pcm16k = downsampleTo16k(fake48k, 48000);
    expect(pcm16k.length).toBe(1600);
    expect(computeRms(pcm16k)).toBeCloseTo(0.25, 2);

    const wav = encodeWav16kMono(pcm16k, 16000);
    expect(wav.byteLength).toBe(44 + 1600 * 2);
    const view = new DataView(wav);
    const riff = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
    const wave = String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11));
    expect(riff).toBe('RIFF');
    expect(wave).toBe('WAVE');
    expect(view.getUint32(24, true)).toBe(16000);
  });
});

describe('Local Offline whisper.cpp End-to-End Transcription', () => {
  it('transcribes spoken WAV speech completely offline via local whisper.cpp', async () => {
    const status = await getLocalWhisperStatus();
    expect(status.available).toBe(true);
    expect(status.modelName).toBe('ggml-base-q5_1.bin');

    if (process.platform === 'win32') {
      const tmpWav = path.join(os.tmpdir(), `vitest-whisper-${Date.now()}.wav`);
      try {
        execSync(
          `powershell -NoProfile -Command "Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile('${tmpWav.replace(/'/g, "''")}'); $s.Speak('System, create a new customer Ali Raza.'); $s.Dispose()"`,
          { windowsHide: true }
        );
        const wavBuf = fs.readFileSync(tmpWav);
        const result = await transcribeAudioBuffer(wavBuf, 'en');
        expect(result.text.toLowerCase()).toContain('system');
        expect(result.text.toLowerCase()).toContain('customer');
        expect(result.durationMs).toBeLessThan(15000);
      } finally {
        try {
          fs.unlinkSync(tmpWav);
        } catch {
          // ignore
        }
      }
    }
  }, 30000);
});
