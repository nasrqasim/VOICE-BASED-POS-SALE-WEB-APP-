import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import { runMigrations } from '@/lib/db/migrations';
import { createCustomer, getCustomerBalancePaisa } from '@/lib/services/party.service';
import { toPaisa } from '@/lib/utils/money';
import { VOICE_FORM_SCHEMAS, getApplicableFields } from '../form-schemas';
import {
  detectLanguageAndScript,
  normalizeMultilingualPronunciation,
  resolveNameConfidence,
  translateUrduCommandVocabulary,
} from '../multilingual-normalizer';
import {
  detectFieldNavigationCommand,
  extractCustomerFields,
  extractVendorFields,
} from '../global-interpreter';
import { transcribeAudioBuffer } from '../whisper-engine';

describe('Field-by-Field Form Schemas, Urdu/Roman Urdu Normalization & Offline Whisper Verification', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(db);
  });

  afterEach(() => {
    db.close();
  });

  it('dynamically discovers all audited forms, required/optional/conditional fields & mandatory accounting explanations', () => {
    const formIds = Object.keys(VOICE_FORM_SCHEMAS);
    expect(formIds).toEqual(
      expect.arrayContaining([
        'customer_form',
        'vendor_form',
        'sale_form',
        'purchase_form',
        'item_form',
        'expense_form',
        'voucher_form',
        'transfer_form',
        'stock_adjust_form',
        'staff_form',
        'bank_account_form',
      ])
    );

    // Customer form conditional field check: openingBalanceType only applicable when openingBalancePkr > 0
    const withoutBal = getApplicableFields('customer_form', { openingBalancePkr: 0 });
    expect(withoutBal.map((f) => f.key)).toEqual(['name', 'phone', 'cnic', 'address', 'openingBalancePkr', 'notes']);

    const withBal = getApplicableFields('customer_form', { openingBalancePkr: 20000 });
    expect(withBal.map((f) => f.key)).toEqual([
      'name',
      'phone',
      'cnic',
      'address',
      'openingBalancePkr',
      'openingBalanceType',
      'notes',
    ]);

    const openBalField = withBal.find((f) => f.key === 'openingBalancePkr');
    expect(openBalField?.financialExplanation).toMatch(/Debit.*IN DUE.*Credit.*IN ADVANCE/i);
  });

  it('preserves Urdu script names, resolves Roman Urdu phonetics, and catches Ibrahim vs Prime ambiguity', () => {
    expect(detectLanguageAndScript('ابراہیم')).toBe('urdu');
    expect(detectLanguageAndScript('Customer ka naam ابراہیم لکھو')).toBe('mixed');
    expect(detectLanguageAndScript('Customer page par jao')).toBe('roman_urdu');
    expect(detectLanguageAndScript('Confirm and Save')).toBe('english');

    // Never auto-corrupt "ابراہیم" to an English word
    const urduNamed = extractCustomerFields('Customer ka naam ابراہیم لکھو');
    expect(urduNamed.name).toBe('ابراہیم');

    // Phonetic ambiguity check: expecting person name + hearing "Prime" triggers clarification instead of saving "Prime"
    const ambig = resolveNameConfidence('Prime', true);
    expect(ambig.status).toBe('ambiguous');
    expect(ambig.candidates).toEqual(['Ibrahim', 'Prime']);
    expect(ambig.clarificationPrompt).toBe('Did you say Ibrahim or Prime? Please repeat the name.');

    // Direct variants resolve accurately
    expect(resolveNameConfidence('Ibraheem', true).value).toBe('Ibrahim');
    expect(resolveNameConfidence('ابراہیم', true).value).toBe('ابراہیم');
    expect(resolveNameConfidence('محمد', true).value).toBe('محمد');
    expect(resolveNameConfidence('احمد', true).value).toBe('احمد');
    expect(resolveNameConfidence('عبداللہ', true).value).toBe('عبداللہ');
    expect(resolveNameConfidence('کریم بخش', true).value).toBe('کریم بخش');
    expect(resolveNameConfidence('رحمت اللہ', true).value).toBe('رحmat اللہ'.replace('mat', 'مت'));
    expect(resolveNameConfidence('حبیب', true).value).toBe('حبیب');
    expect(resolveNameConfidence('علی', true).value).toBe('علی');

    // Whisper English-mode artifact normalization
    expect(normalizeMultilingualPronunciation('Customer kanam-i-brahim-lek-ho')).toBe(
      'Customer ka naam Ibrahim likho'
    );
    expect(normalizeMultilingualPronunciation('Karim Bakhshir')).toBe('Karim Bakhsh');
    expect(normalizeMultilingualPronunciation('Ahmad, ????,')).toBe('Ahmad');

    // Urdu accounting vocabulary translation
    expect(translateUrduCommandVocabulary('Opening balance بیس ہزار ادھار')).toContain('20000 udhaar');
    expect(translateUrduCommandVocabulary('ایڈوانس نقد بینک محفوظ کرو')).toContain('advance cash bank save');
  });

  it('extracts full 7-field customer data including CNIC, Notes, Urdu opening balance & Debit/Credit switching', () => {
    let draft = extractCustomerFields('Name mein Ibrahim likho');
    expect(draft.name).toBe('Ibrahim');

    draft = extractCustomerFields('Phone number 03001234567', draft);
    expect(draft.phone).toBe('03001234567');

    draft = extractCustomerFields('CNIC 42101-1234567-1', draft);
    expect(draft.cnic).toBe('42101-1234567-1');

    draft = extractCustomerFields('Address Hub likho', draft);
    expect(draft.address).toBe('Hub');

    draft = extractCustomerFields('Opening balance بیس ہزار credit rakho', draft);
    expect(draft.openingBalancePkr).toBe(20000);
    expect(draft.openingBalanceType).toBe('advance');

    // Change direction from Credit to Debit cleanly
    draft = extractCustomerFields('Credit ki jagah debit select karo', draft);
    expect(draft.openingBalanceType).toBe('due');

    draft = extractCustomerFields('Notes mein Regular cement client likho', draft);
    expect(draft.notes).toBe('Regular cement client');

    // Field guide controls
    expect(detectFieldNavigationCommand('Skip')).toBe('skip');
    expect(detectFieldNavigationCommand('Previous field')).toBe('previous_field');
    expect(detectFieldNavigationCommand('Ab balance explain karo')).toBe('explain_balance');
    expect(detectFieldNavigationCommand('Explain this field')).toBe('explain_field');

    // Persist complete customer & verify accounting entries
    const cDebit = createCustomer(db, {
      name: draft.name,
      phone: draft.phone,
      cnic: draft.cnic,
      address: draft.address,
      openingBalancePaisa: toPaisa(draft.openingBalancePkr),
      openingBalanceType: draft.openingBalanceType!,
      notes: draft.notes,
      userId: 1,
      username: 'admin',
    }) as { id: number; cnic: string; notes: string };

    expect(cDebit.cnic).toBe('42101-1234567-1');
    expect(cDebit.notes).toBe('Regular cement client');
    expect(getCustomerBalancePaisa(db, cDebit.id)).toBe(2000000); // +20,000 PKR receivable (due)

    // Test B: Advance/Credit customer balance scenario (-15,000 PKR)
    const cAdvance = createCustomer(db, {
      name: 'ابراہیم',
      openingBalancePaisa: toPaisa(15000),
      openingBalanceType: 'advance',
      userId: 1,
      username: 'admin',
    }) as { id: number; name: string };
    expect(cAdvance.name).toBe('ابراہیم');
    expect(getCustomerBalancePaisa(db, cAdvance.id)).toBe(-1500000); // -15,000 PKR advance

    // Vendor extraction also preserves cnic/notes
    const vend = extractVendorFields('Create vendor named Habib, cnic 42201-7654321-9, notes Main supplier');
    expect(vend.name).toBe('Habib');
    expect(vend.cnic).toBe('42201-7654321-9');
    expect(vend.notes).toBe('Main supplier');
  });

  it('transcribes Pakistani names and mixed Roman Urdu speech offline using whisper.cpp (-l auto)', async () => {
    if (process.platform !== 'win32') return;
    const tmpWav = path.join(os.tmpdir(), `whisper-urdu-multitest-${Date.now()}.wav`);
    try {
      const cmd = `powershell -NoProfile -Command "Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono); $s.SetOutputToWaveFile('${tmpWav.replace(/'/g, "''")}', $f); $s.Speak('Customer ka naam Ibrahim likho'); $s.Dispose()"`;
      execSync(cmd, { windowsHide: true });

      const buf = fs.readFileSync(tmpWav);
      const res = await transcribeAudioBuffer(buf, 'auto', 'name');
      expect(res.text.toLowerCase()).toContain('ibrahim');
      const extracted = extractCustomerFields(res.text);
      expect(extracted.name).toBe('Ibrahim');
    } finally {
      if (fs.existsSync(tmpWav)) fs.unlinkSync(tmpWav);
    }
  }, 25000);
});
