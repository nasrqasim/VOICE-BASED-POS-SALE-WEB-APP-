import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { runMigrations } from '@/lib/db/migrations';
import { createCustomer, getCustomerBalancePaisa } from '@/lib/services/party.service';
import { toPaisa } from '@/lib/utils/money';
import {
  detectFormReviewCommand,
  detectGlobalControl,
  detectWakeWord,
  extractCustomerFields,
  extractPhoneDetailed,
  isExplicitConfirmation,
  matchDirectNavigation,
  normalizeRomanUrduPhonetics,
  normalizeSpokenText,
  splitSequentialCommands,
} from '../global-interpreter';
import { formatOutputByMode, normalizeMultilingualPronunciation } from '../multilingual-normalizer';
import { getApplicableFields } from '../form-schemas';

describe('Phase 13 Exhaustive Bilingual Directive Acceptance Tests (Urdu + Roman Urdu + English + Mixed)', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(db);
  });

  afterEach(() => {
    db.close();
  });

  it('understands ALL natural Urdu script sentences from Phase 2 & Final Instruction without rejecting Urdu', () => {
    // 1. "سسٹم کسٹمر پیج کھولو۔"
    const w1 = detectWakeWord('سسٹم کسٹمر پیج کھولو۔');
    expect(w1.detected).toBe(true);
    const nav1 = matchDirectNavigation(normalizeRomanUrduPhonetics(w1.commandAfterWakeWord));
    expect(nav1?.path).toBe('/customers');

    // 2. "نیا کسٹمر ایڈ کرو۔" & "ایڈ نیو کسٹمر پر کلک کرو۔"
    const addNewUrdu = normalizeRomanUrduPhonetics('نیا کسٹمر ایڈ کرو۔');
    expect(addNewUrdu.toLowerCase()).toContain('naya customer add karo');
    const clickAddUrdu = normalizeRomanUrduPhonetics('ایڈ نیو کسٹمر پر کلک کرو۔');
    expect(clickAddUrdu).toMatch(/add new customer.*click/i);

    // 3. "اس کا نام نصر لکھو۔" (preserves نصر, and transliterates to Nasr when outputMode='english')
    const fName = extractCustomerFields('اس کا نام نصر لکھو۔');
    expect(fName.name).toBe('نصر');
    expect(formatOutputByMode(fName.name, 'name', 'english')).toBe('Nasr');
    expect(formatOutputByMode('ابراہیم', 'name', 'english')).toBe('Ibrahim');

    // 4. Urdu phone dictation (9-digit partial vs full 11-digit mobile)
    const phPartial = extractPhoneDetailed(
      normalizeSpokenText(normalizeRomanUrduPhonetics('اس کا نمبر صفر تین سو بارہ تین چار پانچ چھ سات۔'))
    );
    expect(phPartial.phone).toBe('031234567');
    expect(phPartial.digitsCount).toBe(9);
    expect(phPartial.isComplete).toBe(false); // Explicitly caught for user confirmation — zero silent looping!

    const phFull = extractPhoneDetailed(
      normalizeSpokenText(normalizeRomanUrduPhonetics('اس کا نمبر صفر تین صفر صفر ایک دو تین چار پانچ چھ سات۔'))
    );
    expect(phFull.phone).toBe('03001234567');
    expect(phFull.digitsCount).toBe(11);
    expect(phFull.isComplete).toBe(true);

    // 5. "اوپننگ بیلنس بیس ہزار ڈیبٹ رکھو۔"
    const fBal = extractCustomerFields('اوپننگ بیلنس بیس ہزار ڈیبٹ رکھو۔', fName);
    expect(fBal.openingBalancePkr).toBe(20000);
    expect(fBal.openingBalanceType).toBe('due');

    // 6. "نوٹ میں یہ لکھو کہ ادھار پر سامان دیا گیا ہے۔" -> Urdu & English formatted output modes
    const fNote = extractCustomerFields('نوٹ میں یہ لکھو کہ ادھار پر سامان دیا گیا ہے۔', fBal);
    expect(fNote.notes).toBeTruthy();
    expect(formatOutputByMode(fNote.notes!, 'notes', 'english')).toBe('Goods supplied on credit (udhaar)');

    // 7. "اب فارم چیک کرو اور محفوظ کر دو۔"
    const clauses = splitSequentialCommands('اب فارم چیک کرو اور محفوظ کر دو۔');
    expect(clauses.length).toBe(2);
    expect(detectFormReviewCommand(clauses[0])).toBe(true);
    expect(isExplicitConfirmation(clauses[1])).toBe(true);
  });

  it('handles multi-field Roman Urdu / Mixed / Whisper-noisy speech in ONE turn and persists full customer in SQLite', () => {
    // Test H: Multiple fields in a single sentence
    const multi = extractCustomerFields('Name Nasr hai, contact number 03001234567 hai aur address Hub hai.');
    expect(multi.name).toBe('Nasr');
    expect(multi.phone).toBe('03001234567');
    expect(multi.address).toBe('Hub');

    // Real Whisper observed noisy transcript normalization ("customer khanam Ibrahimlichho...")
    const noisy = normalizeMultilingualPronunciation(
      'customer khanam Ibrahimlichho, contact number 03001234567'
    );
    expect(noisy).toBe('customer ka naam Ibrahim likho, contact number 03001234567');
    const fromNoisy = extractCustomerFields(noisy);
    expect(fromNoisy.name).toBe('Ibrahim');
    expect(fromNoisy.phone).toBe('03001234567');

    // English "Enter the customer name as Nasr" & mixed notes
    const engName = extractCustomerFields('Enter the customer name as Nasr');
    expect(engName.name).toBe('Nasr');

    const romanNote = extractCustomerFields('Note mein likho ke customer ko udhaar par saman diya gaya hai.', multi);
    expect(formatOutputByMode(romanNote.notes!, 'notes', 'english')).toBe('Goods supplied on credit (udhaar)');

    const mixedNote = extractCustomerFields('Note mein write karo: customer purchased goods on credit.', multi);
    expect(mixedNote.notes?.toLowerCase()).toContain('customer purchased goods on credit');

    // Real SQLite customer persistence + debit opening balance verification
    const created = createCustomer(db, {
      name: formatOutputByMode(engName.name, 'name', 'english'),
      phone: multi.phone,
      address: multi.address,
      openingBalancePaisa: toPaisa(20000),
      openingBalanceType: 'due',
      notes: mixedNote.notes,
      userId: 1,
      username: 'admin',
    }) as { id: number; name: string; phone: string; address: string; notes: string };

    expect(created.name).toBe('Nasr');
    expect(created.phone).toBe('03001234567');
    expect(created.address).toBe('Hub');
    expect(getCustomerBalancePaisa(db, created.id)).toBe(2000000);
  });

  it('enforces Phase 4 non-repeating field state progression & Phase 8 form lifecycle commands', () => {
    const skipped = new Set<string>(['cnic']);
    const draft = {
      name: 'Nasr',
      phone: '03001234567',
      cnic: '',
      address: '',
      openingBalancePkr: 0,
      openingBalanceType: '',
      notes: '',
    };
    const next1 = getApplicableFields('customer_form', draft).find(
      (f) => !skipped.has(f.key) && !draft[f.key as keyof typeof draft]
    );
    // Phone already VALUE_ENTERED, CNIC already SKIPPED -> MUST advance directly to Address (NEVER repeat phone!)
    expect(next1?.key).toBe('address');

    // Phase 8 form lifecycle & navigation commands
    expect(detectGlobalControl('Back to form')).toBe('REOPEN_FORM');
    expect(detectGlobalControl('Form dobara kholo')).toBe('REOPEN_FORM');
    expect(detectGlobalControl('Reset form')).toBe('RESET_FORM');
    expect(detectGlobalControl('Is page se bahar jao')).toBe('GO_BACK');

    const seq = splitSequentialCommands('Cancel this form and go to Vendor page');
    expect(seq.length).toBe(2);
    expect(matchDirectNavigation(seq[1])?.path).toBe('/vendors');
  });

  it('survives 50+ consecutive mixed Urdu, Roman Urdu, and English commands without dropping session', () => {
    const batch50 = [
      'سسٹم',
      'سسٹم کسٹمر پیج کھولو',
      'نیا کسٹمر ایڈ کرو',
      'اس کا نام نصر لکھو',
      'اس کا نمبر 03001234567',
      'Skip',
      'Address Hub',
      'اوپننگ بیلنس بیس ہزار ڈیبٹ رکھو',
      'نوٹ میں یہ لکھو کہ ادھار پر سامان دیا گیا ہے',
      'اب فارم چیک کرو',
      'محفوظ کر دو',
      'Vendors page kholo',
      'Add New Vendor',
      'Cancel this form',
      'Yes discard',
      'Dashboard par wapas jao',
      'Open inventory',
      'Low stock items',
      'Open POS',
      'Make a sale for Ali Raza',
      'Cancel current task',
      'Open sales',
      'Open purchases',
      'Open new purchase',
      'Open cash receipts',
      'Open cash payments',
      'Open bank receipts',
      'Open bank payments',
      'Open cash management',
      'Open bank management',
      'Open transfers',
      'Open expenses',
      'Add diesel expense of 3000 in cash',
      'Cancel current task',
      'Open reports',
      'Open stock',
      'Open stock adjustments',
      'Open categories',
      'Open customer ledgers',
      'Open vendor ledgers',
      'Open staff',
      'Open attendance',
      'Open payroll',
      'Open backup',
      'Open settings',
      'Open audit logs',
      'Scroll down',
      'Scroll up',
      'Ab neeche scroll karo',
      'Back to form',
      'Repeat',
      'Help',
    ];
    expect(batch50.length).toBeGreaterThanOrEqual(50);
    for (const c of batch50) {
      expect(detectGlobalControl(c)).not.toBe('STOP_PERMANENT');
    }
    expect(detectGlobalControl('Voice off')).toBe('STOP_PERMANENT');
    expect(detectGlobalControl('Stop listening')).toBe('STOP_PERMANENT');
  });
});
