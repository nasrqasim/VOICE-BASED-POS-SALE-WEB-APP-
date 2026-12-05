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
    variants: ['nasr', 'nasar', 'nasir', 'nasrullah'],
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
  // Commands
  'محفوظ کرو': 'save',
  'محفوظ کریں': 'save',
  'سیو کرو': 'save',
  'تصدیق کرو': 'confirm',
  'تصدیق کریں': 'confirm',
  'منسوخ کرو': 'cancel',
  'چھوڑ دو': 'skip',
  'چھوڑ دیں': 'skip',
  'اگلا': 'next',
  'پچھلا': 'previous',
  'لکھو': 'likho',
  'دکھاؤ': 'show',
  'کھولو': 'kholo',
  'نیچے': 'neeche',
  'اوپر': 'upar',
  'نام': 'naam',
  'فون': 'phone',
  'پتہ': 'address',
  'نوٹس': 'notes',
  'شناختی کارڈ': 'cnic',
  'ڈیبٹ': 'debit',
  'کریڈٹ': 'credit',
  'ہاں': 'yes',
  'جی ہاں': 'yes',
  'نہیں': 'no',
  // Urdu number words
  'صفر': '0',
  'ایک': '1',
  'دو': '2',
  'تین': '3',
  'چار': '4',
  'پانچ': '5',
  'چھ': '6',
  'سات': '7',
  'آٹھ': '8',
  'نو': '9',
  'دس': '10',
  'بیس': '20',
  'پچاس': '50',
  'سو': '100',
  'ہزار': '1000',
  'لاکھ': '100000',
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
  let out = rawText;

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
    const tokenRe = new RegExp(`(^|\\s)${escaped}(?=\\s|$|[.,!?۔])`, 'g');
    out = out.replace(tokenRe, `$1${URDU_ACCOUNTING_VOCAB[k]}`);
  }
  return out.replace(/\s+/g, ' ').trim();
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
