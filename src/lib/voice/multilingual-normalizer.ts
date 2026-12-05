/**
 * Modular Multilingual Speech Pipeline Helpers:
 * 1. Script & Language Detection (Urdu Unicode vs Roman Urdu vs English vs Mixed)
 * 2. Pronunciation Normalization & Whisper Artifact Cleanup
 * 3. Name Confidence & Ambiguity Detection ("Ibrahim" vs "Prime" guard)
 * 4. Urdu Business / Accounting Vocabulary Translation & Preservation
 * 5. Context-Aware Whisper Prompt Generator per Active Form & Field
 */

export type DetectedScriptLanguage = 'urdu' | 'roman_urdu' | 'english' | 'mixed';

export interface NameVocabularyEntry {
  canonicalEn: string;
  urduScript: string;
  variants: string[];
  /** Phonetic words Whisper sometimes hallucinates in English mode for this Urdu name */
  confusedWith?: string[];
}

export const PAKISTANI_NAMES_VOCAB: NameVocabularyEntry[] = [
  {
    canonicalEn: 'Ibrahim',
    urduScript: 'ابراہیم',
    variants: ['ibrahim', 'ibraheem', 'ebrahim', 'i-brahim', 'brahim', 'abraham'],
    confusedWith: ['prime', 'bryan', 'brian', 'crime'],
  },
  {
    canonicalEn: 'Muhammad',
    urduScript: 'محمد',
    variants: ['muhammad', 'mohammad', 'mohammed', 'muhammed'],
    confusedWith: ['mohammedan'],
  },
  {
    canonicalEn: 'Ahmad',
    urduScript: 'احمد',
    variants: ['ahmad', 'ahmed', 'ehmad'],
  },
  {
    canonicalEn: 'Abdullah',
    urduScript: 'عبداللہ',
    variants: ['abdullah', 'abdulla', 'abdul lah'],
  },
  {
    canonicalEn: 'Karim Bakhsh',
    urduScript: 'کریم بخش',
    variants: ['karim bakhsh', 'kareem bakhsh', 'karim bakhshir', 'kareem baksh', 'karim baksh'],
    confusedWith: ['karim bakhshir'],
  },
  {
    canonicalEn: 'Rahmatullah',
    urduScript: 'رحمت اللہ',
    variants: ['rahmatullah', 'rehmatullah', 'rahmat ullah', 'rehmat ullah'],
  },
  {
    canonicalEn: 'Habib',
    urduScript: 'حبیب',
    variants: ['habib', 'habeeb', 'habibullah'],
  },
  {
    canonicalEn: 'Ali Raza',
    urduScript: 'علی رضا',
    variants: ['ali raza', 'aliraza', 'ali'],
  },
  {
    canonicalEn: 'Nasr',
    urduScript: 'نصر',
    variants: ['nasr', 'nasar', 'naasar', 'nasir', 'nasrullah'],
  },
  {
    canonicalEn: 'Bilal',
    urduScript: 'بلال',
    variants: ['bilal', 'bilaal'],
  },
  {
    canonicalEn: 'Tariq',
    urduScript: 'طارق',
    variants: ['tariq', 'tarik'],
  },
  {
    canonicalEn: 'Haji',
    urduScript: 'حاجی',
    variants: ['haji', 'haaji'],
  },
];

export const URDU_ACCOUNTING_VOCAB: Record<string, string> = {
  // Multi-word UI & ERP commands (longest keys matched first)
  'ایڈ نیو کسٹمر': 'Add New Customer',
  'ایڈ نیو وینڈر': 'Add New Vendor',
  'شناختی کارڈ نمبر': 'cnic number',
  'شناختی کارڈ': 'cnic',
  'اوپننگ بیلنس': 'opening balance',
  'شروعاتی بیلنس': 'opening balance',
  'کانٹیکٹ نمبر': 'contact number',
  'موبائل نمبر': 'phone number',
  'فون نمبر': 'phone number',
  'پر کلک کرو': 'click',
  'محفوظ کر دو': 'confirm and save',
  'محفوظ کریں': 'confirm and save',
  'محفوظ کرو': 'save',
  'سیو کر دو': 'confirm and save',
  'تصدیق کر دو': 'confirm',
  'تصدیق کرو': 'confirm',
  'تصدیق کریں': 'confirm',
  'منسوخ کر دو': 'cancel',
  'منسوخ کرو': 'cancel',
  'ایڈ کرو': 'add karo',
  'چیک کرو': 'check karo',
  'چیک کریں': 'check karo',
  'ریویو کرو': 'review karo',
  'چھوڑ دو': 'skip',
  'چھوڑ دیں': 'skip',
  'بند کر دو': 'band karo',
  'بند کرو': 'band karo',
  'انٹر کرو': 'enter',
  'اس کا': 'iska',
  'ان کا': 'iska',
  // Pages & Entities
  'کسٹمرز': 'customers',
  'کسٹمر': 'customer',
  'وینڈرز': 'vendors',
  'وینڈر': 'vendor',
  'سیلز': 'sales',
  'سیل': 'sale',
  'اسٹاک': 'stock',
  'اسٹاف': 'staff',
  'رپورٹس': 'reports',
  'ڈیش بورڈ': 'dashboard',
  'آئٹم': 'item',
  'سیٹنگز': 'settings',
  'بیک اپ': 'backup',
  'پیج': 'page',
  'صفحہ': 'page',
  'فارم': 'form',
  // Financial / accounting concepts
  'ادھار': 'udhaar',
  'ادہار': 'udhaar',
  'ایڈوانس': 'advance',
  'پیشگی': 'advance',
  'جمع': 'jama',
  'وصولی': 'receive',
  'وصول': 'receive',
  'ادائیگی': 'payment',
  'ادا': 'paid',
  'بقایا': 'due',
  'بیلنس': 'balance',
  'نقد': 'cash',
  'کیش': 'cash',
  'بینک': 'bank',
  'فروخت': 'sale',
  'بیچنا': 'sell',
  'خریداری': 'purchase',
  'خرید': 'purchase',
  'خرچہ': 'expense',
  'اخراجات': 'expense',
  'کھاتہ': 'ledger',
  'انوائس': 'invoice',
  'پرچی': 'receipt',
  'رعایت': 'discount',
  // Action words & connectors
  'کھولو': 'kholo',
  'کھولیں': 'kholo',
  'بناؤ': 'banao',
  'رکھو': 'rakho',
  'ڈالو': 'enter',
  'دکھاؤ': 'show',
  'سمجھاؤ': 'explain',
  'پرنٹ': 'print',
  'اگلا': 'next',
  'پچھلا': 'previous',
  'لکھو': 'likho',
  'لکھ دیں': 'likho',
  'نیچے': 'neeche',
  'اوپر': 'upar',
  'نام': 'naam',
  'فون': 'phone',
  'نمبر': 'number',
  'پتہ': 'address',
  'ایڈریس': 'address',
  'نوٹس': 'notes',
  'نوٹ': 'notes',
  'ڈیبٹ': 'debit',
  'کریڈٹ': 'credit',
  'ہاں': 'yes',
  'جی ہاں': 'yes',
  'نہیں': 'no',
  'اب': 'ab',
  'اور': 'aur',
  'پھر': 'phir',
  'کرو': 'karo',
  'پر': 'par',
  'میں': 'mein',
  'کلک': 'click',
  'نیا': 'naya',
  'نئی': 'naya',
  'دوسرا': 'doosra',
  'واپس': 'wapas',
  'جاؤ': 'jao',
  'صفر': '0',
  'سفر': '0',
  'زیرو': '0',
};

const ROMAN_URDU_MARKERS =
  /\b(ka|ki|ke|ko|se|par|pe|mein|main|aur|phir|karo|karna|likho|kholo|jao|banao|rakho|batao|dikhao|samjhao|neeche|upar|pichla|agla|skip|naam|khata|udhaar|baqaya|naqad|jama|wasool|kharcha|kharidari|naya|doosra|isko|nahi|haan|ji)\b/i;

export function detectLanguageAndScript(rawText: string): DetectedScriptLanguage {
  const hasUrduScript = /[\u0600-\u06FF]/.test(rawText);
  const hasLatin = /[A-Za-z]/.test(rawText);
  if (hasUrduScript && hasLatin) return 'mixed';
  if (hasUrduScript) return 'urdu';
  if (ROMAN_URDU_MARKERS.test(rawText)) return 'roman_urdu';
  return 'english';
}

/**
 * Normalizes Whisper phonetic artifacts & Urdu-English pronunciation drift
 * WITHOUT corrupting genuine Urdu Unicode names like ابراہیم or محمد.
 */
export function normalizeMultilingualPronunciation(rawText: string): string {
  let out = rawText.trim();
  if (!out) return '';

  // Remove Whisper ASCII corruption tokens (e.g., "Ahmad, ????," -> "Ahmad")
  out = out.replace(/\?{2,}/g, ' ').replace(/,\s*,/g, ',').trim();

  // Fix hyphenated Whisper artifacts empirically observed under noise/English bias
  out = out
    .replace(/\bkanam-i-brahim-lek-ho\b/gi, 'ka naam Ibrahim likho')
    .replace(/\bi-brahim\b/gi, 'Ibrahim')
    .replace(/\bkhanam\b/gi, 'ka naam')
    .replace(/\bkanam\b/gi, 'ka naam')
    .replace(/\b([A-Za-z]+)lichho\b/gi, '$1 likho')
    .replace(/\b([A-Za-z]+)likho\b/gi, '$1 likho')
    .replace(/\bnaasar\b/gi, 'Nasr')
    .replace(/\bkarim\s+bakhshir\b/gi, 'Karim Bakhsh')
    .replace(/\bgskonam\b/gi, 'jiska naam')
    .replace(/\bgska\s+nam\b/gi, 'jiska naam')
    .replace(/\bnaam\s+ibraheem\b/gi, 'naam Ibrahim')
    .replace(/\bname\s+ibraheem\b/gi, 'name Ibrahim')
    .replace(/\bkareem\s+baksh\b/gi, 'Karim Bakhsh');

  return out.replace(/\s+/g, ' ').replace(/,\s*$/g, '').trim();
}

/**
 * Translates Urdu accounting/command tokens while preserving proper nouns written in Urdu script (e.g. ابراہیم).
 */
export function translateUrduCommandVocabulary(rawText: string): string {
  let out = rawText
    .replace(/نوٹ\s+میں\s+(?:یہ\s+)?لکھو\s+(?:کہ\s+)?/g, 'notes mein likho ke ')
    .replace(/جی[،,]?\s*نوٹ\s+میں\s+لکھو\s+(?:کہ\s+)?/g, 'notes mein likho ke ');

  // Compound Urdu numbers first (note: JS \b does NOT match Arabic/Urdu Unicode word boundaries)
  const compoundNumbers: Array<[RegExp, string]> = [
    [/پچاس\s+ہزار/g, '50000'],
    [/بیس\s+ہزار/g, '20000'],
    [/پندرہ\s+ہزار/g, '15000'],
    [/دس\s+ہزار/g, '10000'],
    [/پانچ\s+ہزار/g, '5000'],
    [/تین\s+ہزار/g, '3000'],
    [/دو\s+ہزار/g, '2000'],
    [/ایک\s+ہزار/g, '1000'],
    [/ایک\s+لاکھ/g, '100000'],
  ];
  for (const [re, val] of compoundNumbers) {
    out = out.replace(re, ` ${val} `);
  }

  // Replace standalone Urdu accounting/command tokens without corrupting substrings inside proper names
  const keys = Object.keys(URDU_ACCOUNTING_VOCAB).sort((a, b) => b.length - a.length);
  for (const k of keys) {
    const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const tokenRe = new RegExp(`(^|\\s)${escaped}(?=\\s|$|[.,!?۔،:;؛])`, 'g');
    out = out.replace(tokenRe, `$1${URDU_ACCOUNTING_VOCAB[k]}`);
  }
  return out.replace(/\s+/g, ' ').trim();
}

export type VoiceOutputMode = 'preserve' | 'english' | 'urdu';

const URDU_BUSINESS_NOTE_TRANSLATIONS: Array<[RegExp, string]> = [
  [/(?:customer\s+ko\s+)?udhaar\s+par\s+(?:saman|سامان)\s+(?:diya\s+gaya\s+hai|دیا\s+گیا\s+ہے)|ادھار\s+پر\s+سامان\s+دیا\s+گیا\s+ہے/i, 'Goods supplied on credit (udhaar)'],
  [/نقد\s+ادائیگی|cash\s+diya/i, 'Cash payment made'],
  [/ایڈوانس\s+(?:وصول|جمع)|advance\s+jama/i, 'Advance payment received'],
];

/**
 * Formats extracted text into the configured output language mode without ever losing
 * person-name identity (transliterates names, never translates names literally).
 */
export function formatOutputByMode(
  text: string,
  fieldType: 'name' | 'notes' | 'address',
  mode: VoiceOutputMode
): string {
  const clean = text.trim();
  if (!clean || mode === 'preserve') return clean;

  if (fieldType === 'name') {
    const lower = clean.toLowerCase();
    for (const entry of PAKISTANI_NAMES_VOCAB) {
      const matched =
        clean === entry.urduScript ||
        lower === entry.canonicalEn.toLowerCase() ||
        entry.variants.some((v) => v === lower);
      if (matched) {
        return mode === 'urdu' ? entry.urduScript : entry.canonicalEn;
      }
    }
    return clean;
  }

  if (fieldType === 'notes' && mode === 'english') {
    for (const [re, eng] of URDU_BUSINESS_NOTE_TRANSLATIONS) {
      if (re.test(clean)) return eng;
    }
  }
  return clean;
}

export interface NameResolutionResult {
  status: 'exact' | 'normalized' | 'ambiguous';
  value: string;
  candidates?: string[];
  clarificationPrompt?: string;
}

/**
 * Evaluates a candidate customer/vendor/staff name and detects phonetic English collisions
 * (such as "Prime" when the operator actually said "ابراہیم" / "Ibrahim").
 */
export function resolveNameConfidence(
  rawText: string,
  expectingPersonName: boolean
): NameResolutionResult {
  const cleaned = normalizeMultilingualPronunciation(rawText).replace(/[.,!?۔]+$/g, '').trim();
  const lower = cleaned.toLowerCase();

  // Direct Urdu script name match -> preserve Urdu script verbatim!
  for (const entry of PAKISTANI_NAMES_VOCAB) {
    if (cleaned === entry.urduScript || cleaned.includes(entry.urduScript)) {
      // If user ONLY spoke the Urdu name, preserve exact Urdu script
      if (cleaned === entry.urduScript) {
        return { status: 'exact', value: entry.urduScript };
      }
    }
  }

  // Known phonetic confusion words (only flagged as ambiguous when asking for a person/party name)
  if (expectingPersonName) {
    for (const entry of PAKISTANI_NAMES_VOCAB) {
      if (entry.confusedWith?.some((c) => lower === c || lower === `${c} customer`)) {
        return {
          status: 'ambiguous',
          value: cleaned,
          candidates: [entry.canonicalEn, cleaned],
          clarificationPrompt: `Did you say ${entry.canonicalEn} or ${cleaned}? Please repeat the name.`,
        };
      }
      if (entry.variants.some((v) => lower === v)) {
        // Normalize exact canonical English spelling unless Unicode Urdu was explicitly spoken
        return {
          status: cleaned === entry.canonicalEn ? 'exact' : 'normalized',
          value: entry.canonicalEn,
        };
      }
    }
  }

  return { status: 'exact', value: cleaned };
}

/**
 * Formats field-specific Whisper context hints to bias local transcription
 * toward the expected input type and Pakistani names / accounting vocabulary.
 */
export function buildContextualWhisperPrompt(
  baseCatalogNames: string[],
  fieldKey?: string | null
): string {
  const coreUrduAndRoman =
    'System, Ibrahim, ابراہیم, Muhammad, محمد, Ahmad, احمد, Abdullah, عبداللہ, Karim Bakhsh, کریم بخش, Rahmatullah, رحمت اللہ, Habib, حبیب, Ali Raza, Nasr, Bilal, Customer ka naam Ibrahim likho, Add New Customer, Skip, Previous field, Confirm and Save, Opening balance debit credit, Udhaar, Advance, Baqaya, Jama, Naqad, Bank, Frokht, Kharidari, Kharcha, Neeche scroll karo, Upar scroll karo';

  let fieldBias = '';
  if (fieldKey === 'name') {
    fieldBias = 'Name: Ibrahim, ابراہیم, Muhammad, Ahmad, Abdullah, Karim Bakhsh, Rahmatullah, Habib, Nasr, Bilal, Tariq.';
  } else if (fieldKey === 'phone' || fieldKey === 'cnic') {
    fieldBias = 'Numbers: 0300, 0321, 0333, 42101, zero, three, skip.';
  } else if (fieldKey === 'openingBalancePkr' || fieldKey === 'openingBalanceType') {
    fieldBias = 'Opening balance: debit, credit, due, advance, receivable, payable, twenty thousand, بیس ہزار, skip.';
  } else if (fieldKey === 'payment') {
    fieldBias = 'Payment: cash, bank, credit, udhaar, advance, full cash, full credit.';
  }

  return [fieldBias, coreUrduAndRoman, ...baseCatalogNames]
    .filter(Boolean)
    .join(', ')
    .slice(0, 920);
}
