/**
 * Local Voice Command Parser & Entity Matcher for English, Urdu, Roman Urdu, and Mixed Speech.
 * Runs 100% locally in JavaScript with zero external API calls.
 */
import type {
  AmbiguityPrompt,
  EntityMatchOption,
  ParsedLineItem,
  ParsedVoiceCommand,
  VoiceEntityCandidate,
  VoiceIntent,
} from './types';

export type { VoiceEntityCandidate, ParsedVoiceCommand };

const URDU_DIGITS: Record<string, string> = {
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

const WORD_NUMBERS: Record<string, number> = {
  // English
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  hundred: 100,
  thousand: 1000,
  lac: 100000,
  lakh: 100000,
  million: 1000000,
  half: 0.5,
  // Roman Urdu
  aik: 1,
  ek: 1,
  do: 2,
  teen: 3,
  char: 4,
  chaar: 4,
  paanch: 5,
  panch: 5,
  chay: 6,
  che: 6,
  chhe: 6,
  saat: 7,
  aath: 8,
  ath: 8,
  nau: 9,
  das: 10,
  gyarah: 11,
  barah: 12,
  terah: 13,
  chaudah: 14,
  pandrah: 15,
  solah: 16,
  satrah: 17,
  atharah: 18,
  unnees: 19,
  bees: 20,
  pachees: 25,
  pachis: 25,
  tees: 30,
  paintees: 35,
  chalees: 40,
  chalis: 40,
  pachaas: 50,
  pachas: 50,
  saath: 60,
  sattar: 70,
  assi: 80,
  naway: 90,
  nabbe: 90,
  sau: 100,
  so: 100,
  hazaar: 1000,
  hazar: 1000,
  aadha: 0.5,
  adha: 0.5,
  dedh: 1.5,
  dhai: 2.5,
  // Urdu script
  'صفر': 0,
  'سفر': 0,
  'زیرو': 0,
  'ایک': 1,
  'دو': 2,
  'تین': 3,
  'چار': 4,
  'پانچ': 5,
  'چھ': 6,
  'سات': 7,
  'آٹھ': 8,
  'نو': 9,
  'دس': 10,
  'گیارہ': 11,
  'بارہ': 12,
  'تیرہ': 13,
  'چودہ': 14,
  'پندرہ': 15,
  'سولہ': 16,
  'سترہ': 17,
  'اٹھارہ': 18,
  'انیس': 19,
  'بیس': 20,
  'پچیس': 25,
  'تیس': 30,
  'چالیس': 40,
  'پچاس': 50,
  'ساٹھ': 60,
  'ستر': 70,
  'اسی': 80,
  'نوے': 90,
  'سو': 100,
  'ہزار': 1000,
  'لاکھ': 100000,
};

const UNIT_SYNONYMS: Record<string, string> = {
  ton: 'Ton',
  tons: 'Ton',
  tonne: 'Ton',
  tonnes: 'Ton',
  'ٹن': 'Ton',
  bag: 'Bag',
  bags: 'Bag',
  bori: 'Bag',
  boriyan: 'Bag',
  'بوری': 'Bag',
  'بیگ': 'Bag',
  'بیگز': 'Bag',
  kg: 'KG',
  kilo: 'KG',
  kilos: 'KG',
  kilogram: 'KG',
  kilograms: 'KG',
  'کلو': 'KG',
  gram: 'Gram',
  grams: 'Gram',
  g: 'Gram',
  'گرام': 'Gram',
  piece: 'Piece',
  pieces: 'Piece',
  pcs: 'Piece',
  pc: 'Piece',
  dana: 'Piece',
  adad: 'Piece',
  'عدد': 'Piece',
  litre: 'Litre',
  liter: 'Litre',
  litres: 'Litre',
  liters: 'Litre',
  ltr: 'Litre',
  'لیٹر': 'Litre',
  meter: 'Meter',
  meters: 'Meter',
  metre: 'Meter',
  'میٹر': 'Meter',
  feet: 'Feet',
  foot: 'Feet',
  ft: 'Feet',
  'فٹ': 'Feet',
  box: 'Box',
  boxes: 'Box',
  carton: 'Box',
  cartons: 'Box',
  'ڈبہ': 'Box',
};

const BUILTIN_PRODUCT_ALIASES: Record<string, string[]> = {
  cement: ['cement', 'seement', 'simint', 'سیمنٹ'],
  sugar: ['sugar', 'cheeni', 'chini', 'چینی'],
  rice: ['rice', 'chawal', 'چاول'],
  oil: ['oil', 'tail', 'tel', 'تیل', 'آئل'],
  sand: ['sand', 'rait', 'ret', 'ریت'],
  crush: ['crush', 'bajri', 'بجری'],
  steel: ['steel', 'sariya', 'sarya', 'سریا'],
  flour: ['flour', 'atta', 'aata', 'آٹا'],
};

const ROMAN_URDU_MARKERS =
  /\b(karo|kardo|kar do|banao|bhej|bech|khareed|khareeda|rupay|rupees|ke|ko|ka|ki|se|mein|par|pe|hisaab|hisab|diya|diye|udhar|udhaar|naqad|paanch|panch|das|bees|hazar|hazaar|kiraya|choot|riayat|shamil|mahfooz|haai|hai)\b/i;

export function normalizeDigits(text: string): string {
  // Replace Urdu digits and remove thousand-separator commas inside numbers (e.g. 25,000 -> 25000)
  return text
    .replace(/[۰-۹]/g, (ch) => URDU_DIGITS[ch] ?? ch)
    .replace(/(\d),(?=\d{3}\b)/g, '$1');
}

export function replaceWordNumbers(text: string): string {
  // Split hyphenated compound numbers like "twenty-five" into "twenty five" first
  const prepped = text.replace(/([a-zA-Z]+)-([a-zA-Z]+)/g, '$1 $2');
  const tokens = prepped.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let i = 0;

  while (i < tokens.length) {
    const clean = tokens[i].toLowerCase().replace(/[.,،۔!?]/g, '');

    if (clean in WORD_NUMBERS) {
      let current = WORD_NUMBERS[clean];
      let j = i + 1;
      let usedLowPart = current > 0 && current % 100 !== 0 && current % 10 !== 0;

      // Combine compound numbers e.g. "twenty five thousand" -> (20 + 5) * 1000 = 25000
      // or "one hundred twenty five" -> 125 without absorbing subsequent phone digits (e.g. "300 12 3 4" != 315)
      let total = 0;
      while (j < tokens.length) {
        const nextClean = tokens[j].toLowerCase().replace(/[.,،۔!?]/g, '');
        if (!(nextClean in WORD_NUMBERS)) break;
        const nextVal = WORD_NUMBERS[nextClean];
        if (nextVal >= 1000) {
          current = (current === 0 ? 1 : current) * nextVal;
          total += current;
          current = 0;
          usedLowPart = false;
        } else if (nextVal === 100) {
          if (current === 0 || current >= 100) break;
          current = current * 100;
          usedLowPart = false;
        } else if (current >= 20 && current < 100 && current % 10 === 0 && nextVal > 0 && nextVal < 10) {
          current += nextVal;
          usedLowPart = true;
        } else if (current >= 100 && !usedLowPart && nextVal > 0 && nextVal < 100) {
          if (current % 100 === 0) {
            current += nextVal;
            if (nextVal < 20 || nextVal % 10 !== 0) usedLowPart = true;
          } else if (current % 10 === 0 && nextVal < 10) {
            current += nextVal;
            usedLowPart = true;
          } else {
            break;
          }
        } else {
          break;
        }
        j++;
      }

      out.push(String(total + current));
      i = j;
      continue;
    }

    // Handle numeric followed by scale word e.g. "25 thousand" or "25 hazar"
    if (/^\d+(?:\.\d+)?$/.test(clean) && i + 1 < tokens.length) {
      const nextClean = tokens[i + 1].toLowerCase().replace(/[.,،۔!?]/g, '');
      if (nextClean in WORD_NUMBERS && WORD_NUMBERS[nextClean] >= 100) {
        const scaled = parseFloat(clean) * WORD_NUMBERS[nextClean];
        out.push(String(scaled));
        i += 2;
        continue;
      }
    }

    out.push(tokens[i]);
    i++;
  }

  return out.join(' ');
}

export function detectSpokenLanguage(rawInput: string): ParsedVoiceCommand['detectedLanguage'] {
  const hasUrduScript = /[\u0600-\u06FF]/.test(rawInput);
  const hasRomanUrdu = ROMAN_URDU_MARKERS.test(rawInput);
  const hasLatin = /[a-zA-Z]/.test(rawInput);
  if (hasUrduScript && hasLatin) return 'Mixed';
  if (hasUrduScript) return 'Urdu';
  if (hasRomanUrdu) return 'Roman Urdu';
  return 'English';
}

export function similarityScore(a: string, b: string): number {
  const s1 = a.toLowerCase().trim();
  const s2 = b.toLowerCase().trim();
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s2.includes(s1) || s1.includes(s2)) {
    const ratio = Math.min(s1.length, s2.length) / Math.max(s1.length, s2.length);
    return 0.78 + ratio * 0.17;
  }

  const bigrams = (str: string) => {
    const set = new Set<string>();
    for (let i = 0; i < str.length - 1; i++) set.add(str.slice(i, i + 2));
    return set;
  };
  const b1 = bigrams(s1);
  const b2 = bigrams(s2);
  if (b1.size === 0 || b2.size === 0) return 0;
  let inter = 0;
  for (const bg of b1) if (b2.has(bg)) inter++;
  return (2 * inter) / (b1.size + b2.size);
}

function expandCandidateAliases(candidate: VoiceEntityCandidate): string[] {
  const baseNames = [
    candidate.name,
    ...(candidate.synonyms ? candidate.synonyms.split(',').map((s) => s.trim()) : []),
  ].filter(Boolean);

  const expanded = new Set<string>(baseNames);
  const lowerName = candidate.name.toLowerCase();
  for (const [key, aliases] of Object.entries(BUILTIN_PRODUCT_ALIASES)) {
    if (lowerName.includes(key) || aliases.some((al) => lowerName.includes(al.toLowerCase()))) {
      for (const al of aliases) expanded.add(al);
    }
  }
  return Array.from(expanded);
}

export function rankEntityCandidates(
  text: string,
  candidates: VoiceEntityCandidate[],
  priceMode: 'sale' | 'purchase' = 'sale'
): EntityMatchOption[] {
  const cleanText = text.toLowerCase().replace(/[.,،۔!?]/g, ' ').replace(/\s+/g, ' ').trim();
  const words = cleanText.split(/\s+/).filter((w) => w.length >= 2);
  const scored: EntityMatchOption[] = [];

  for (const c of candidates) {
    const aliases = expandCandidateAliases(c);
    let bestScore = 0;

    for (const alias of aliases) {
      const nl = alias.toLowerCase().trim();
      if (!nl) continue;

      // Exact phrase/word containment
      const escaped = nl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const wordBoundaryRe = new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`, 'i');
      if (wordBoundaryRe.test(cleanText)) {
        bestScore = Math.max(bestScore, nl === c.name.toLowerCase() ? 0.99 : 0.95);
        continue;
      }

      if (cleanText.includes(nl) && nl.length >= 3) {
        bestScore = Math.max(bestScore, 0.88);
        continue;
      }

      // Token-level match (e.g. spoken "Ahmed" against candidate "Ahmed Khan")
      const aliasTokens = nl.split(/\s+/).filter((t) => t.length >= 3);
      for (const tok of aliasTokens) {
        if (words.includes(tok)) {
          bestScore = Math.max(bestScore, 0.86);
        }
      }

      // Fuzzy bigram match per spoken word
      for (const w of words) {
        if (w.length < 3) continue;
        const sim = similarityScore(w, nl);
        if (sim >= 0.72) {
          bestScore = Math.max(bestScore, sim * 0.9);
        }
        for (const tok of aliasTokens) {
          const tokSim = similarityScore(w, tok);
          if (tokSim >= 0.78) {
            bestScore = Math.max(bestScore, tokSim * 0.85);
          }
        }
      }
    }

    if (bestScore >= 0.68) {
      scored.push({
        id: c.id,
        name: c.name,
        confidence: Number(bestScore.toFixed(2)),
        unitName: c.unitName,
        ratePaisa: priceMode === 'purchase' ? c.purchasePricePaisa : c.salePricePaisa,
        currentStockMilli: c.currentStockMilli,
        phone: c.phone,
      });
    }
  }

  scored.sort((a, b) => b.confidence - a.confidence);
  return scored.slice(0, 5);
}

function extractAmountWithSpan(
  text: string,
  patterns: RegExp[]
): { amountPaisa: number; matchedSpan: string | null } {
  for (const re of patterns) {
    const m = text.match(re);
    if (m && m[1]) {
      const val = parseFloat(m[1]);
      if (!Number.isNaN(val) && val >= 0) {
        return { amountPaisa: Math.round(val * 100), matchedSpan: m[0] };
      }
    }
  }
  return { amountPaisa: 0, matchedSpan: null };
}

function detectIntent(lower: string): VoiceIntent {
  if (/^(confirm|yes|save|save it|haan|ji haan|theek hai|sale save|confirm sale|محفوظ کریں|سیل محفوظ)/.test(lower) ||
      /\b(save this sale|sale save kar|confirm transaction|confirm sale|save it|haan save)\b/.test(lower)) {
    // Only treat as pure CONFIRM if there is no item/quantity/customer payload
    if (!/\d+/.test(lower) && !/\b(ton|bag|kg|liter|litre|piece|cement|sugar|rice|oil)\b/.test(lower)) {
      return 'CONFIRM_TRANSACTION';
    }
  }
  if (/\b(cancel|abort|discard|band karo|khatam karo|mansookh)\b|منسوخ/.test(lower) && !/\d+/.test(lower)) {
    return 'CANCEL_TRANSACTION';
  }
  if (/\b(clear cart|clear all|saaf karo|khali karo|reset cart)\b/.test(lower)) {
    return 'CLEAR_CURRENT_CART';
  }
  if (/\b(show total|total kitna|kitna hua|kitna bana|total batao)\b/.test(lower)) {
    return 'SHOW_TOTAL';
  }
  if (/\b(show balance|balance kitna|khata dikhao|baqaya|remaining balance)\b/.test(lower) && !/\b(sell|sale|add|banao|receive)\b/.test(lower)) {
    return 'SHOW_BALANCE';
  }
  if (/\b(search product|find product|item dhundo|product dikhao|check stock)\b/.test(lower)) {
    return 'SEARCH_PRODUCT';
  }
  if (/\b(search customer|find customer|customer dhundo)\b/.test(lower)) {
    return 'SEARCH_CUSTOMER';
  }
  if (/\b(search vendor|find vendor|vendor dhundo|supplier dhundo)\b/.test(lower)) {
    return 'SEARCH_VENDOR';
  }
  if (/\b(remove|delete|hatao|nikalo)\b|ہٹائیں/.test(lower)) {
    return 'REMOVE_ITEM';
  }
  if (/\b(khareed|khareeda|kharid|purchase|bought|buy)\b|خرید|خریدا/.test(lower)) {
    return 'CREATE_PURCHASE';
  }
  if (/\b(set quantity|change quantity|quantity|qty)\b/.test(lower) && !/\b(sell|sale|banao|create)\b/.test(lower)) {
    return 'SET_QUANTITY';
  }
  if (/\b(set price|change price|set rate|change rate|rate is|price is|qeemat)\b|قیمت/.test(lower) && !/\b(sell|sale|banao|add|shamil)\b/.test(lower)) {
    return 'SET_UNIT_PRICE';
  }
  if (/\b(discount|riayat|choot)\b|رعایت/.test(lower) && !/\b(sell|sale|banao|add)\b/.test(lower)) {
    return 'SET_DISCOUNT';
  }
  if (/\b(freight|kiraya|bhada)\b|کرایہ/.test(lower) && !/\b(sell|sale|banao|add item)\b/.test(lower)) {
    return 'ADD_FREIGHT';
  }
  if (/\b(other charge|mazdoori|labour|loading)\b/.test(lower) && !/\b(sell|sale|banao)\b/.test(lower)) {
    return 'ADD_OTHER_CHARGE';
  }
  if (/\b(payment method|pay by|method)\b/.test(lower) && !/\d+/.test(lower)) {
    return 'SET_PAYMENT_METHOD';
  }
  if (
    (/\b(cash diya|paise diye|payment received|receipt|jama|wasool|wusool|receive)\b|وصول/.test(lower)) &&
    !/\b(sell|sale|bhej|bech|banao|add|shamil|ton|bag|kg|liter|litre|piece|box)\b|شامل|بیچ/.test(lower)
  ) {
    return 'RECORD_PAYMENT';
  }
  if (/\b(customer|grahak)\b/.test(lower) && !/\d+/.test(lower) && !/\b(sell|sale|banao|add)\b/.test(lower)) {
    return 'SET_CUSTOMER';
  }
  if (/\b(vendor|supplier)\b/.test(lower) && !/\d+/.test(lower) && !/\b(purchase|khareed)\b/.test(lower)) {
    return 'SET_VENDOR';
  }
  if (/\b(add|shamil|daal|dal)\b|شامل/.test(lower) && !/\b(sale banao|sell|receive)\b/.test(lower)) {
    return 'ADD_ITEM';
  }
  return 'CREATE_SALE';
}

function parseLineItemsFromText(
  normalized: string,
  maskedForQty: string,
  itemsCatalog: VoiceEntityCandidate[],
  priceMode: 'sale' | 'purchase',
  explicitUnitRatePaisa: number
): ParsedLineItem[] {
  const unitKeys = Object.keys(UNIT_SYNONYMS).join('|');
  // Split into potential item clauses on "and", "aur", "اور", or "," when multiple qty+unit exist
  const qtyUnitGlobal = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(${unitKeys})(?:\\s+(?:of|ka|ki|ke))?`, 'gi');
  const allQtyMatches = Array.from(maskedForQty.matchAll(qtyUnitGlobal));

  if (allQtyMatches.length > 1) {
    // Multi-item command: split around each qty+unit or conjunction
    const clauses = normalized.split(/\s*(?:,|\band\b|\baur\b|اور)\s*/i).filter(Boolean);
    const parsedItems: ParsedLineItem[] = [];
    for (const clause of clauses) {
      const clauseMasked = clause; // keep clause local
      const qm = clauseMasked.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(${unitKeys})`, 'i'));
      const ranked = rankEntityCandidates(clause, itemsCatalog, priceMode);
      if (!qm && ranked.length === 0) continue;

      const topItem = ranked[0] ?? null;
      const qty = qm ? parseFloat(qm[1]) : 1;
      const unit = qm ? UNIT_SYNONYMS[qm[2].toLowerCase()] || qm[2] : topItem?.unitName ?? 'Piece';
      const clauseRate = extractAmountWithSpan(clause, [
        /(?:rate|price|qeemat|@|ریٹ|قیمت)\s*(?:is|hai|rs|pkr|:|=)?\s*(\d+(?:\.\d+)?)/i,
        /(\d+(?:\.\d+)?)\s*(?:rs|pkr|rupees|rupay|روپے)?\s*(?:per|fi|فی)\s*(?:ton|bag|kg|liter|litre|piece|unit|box)/i,
        /(\d+(?:\.\d+)?)\s*(?:rs|pkr|rupees|rupay|روپے)\s*(?:ke hisaab se|ke hisab se|ke rate se)/i,
      ]);
      const ratePaisa = clauseRate.amountPaisa > 0 ? clauseRate.amountPaisa : topItem?.ratePaisa ?? null;

      let stockWarning: string | null = null;
      if (topItem && typeof topItem.currentStockMilli === 'number' && qty > 0) {
        const reqMilli = Math.round(qty * 1000);
        if (topItem.currentStockMilli < reqMilli) {
          stockWarning = `Insufficient stock for ${topItem.name}: available ${(topItem.currentStockMilli / 1000).toFixed(2)} ${topItem.unitName || ''}, requested ${qty}.`;
        }
      }

      parsedItems.push({
        itemMatch: topItem,
        itemAlternatives: ranked,
        itemQuery: topItem ? null : clause.trim(),
        quantity: qty,
        unit,
        ratePaisa,
        stockWarning,
      });
    }
    if (parsedItems.length > 0) return parsedItems;
  }

  // Single-item path
  const rankedItems = rankEntityCandidates(normalized, itemsCatalog, priceMode);
  const topItem = rankedItems[0] ?? null;

  let quantity: number | null = null;
  let unit: string | null = topItem?.unitName ?? null;

  const qtyUnitRegex = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(${unitKeys})(?:\\b|\\s|$)`, 'i');
  const qtyMatch = maskedForQty.match(qtyUnitRegex);
  if (qtyMatch) {
    quantity = parseFloat(qtyMatch[1]);
    unit = UNIT_SYNONYMS[qtyMatch[2].toLowerCase()] || qtyMatch[2];
  } else {
    // Fallback: look for standalone number in masked text (prices/payments already removed!)
    const numMatch = maskedForQty.match(/\b(\d+(?:\.\d+)?)\b/);
    if (numMatch) {
      quantity = parseFloat(numMatch[1]);
    }
  }

  const ratePaisa = explicitUnitRatePaisa > 0 ? explicitUnitRatePaisa : topItem?.ratePaisa ?? null;

  let stockWarning: string | null = null;
  if (topItem && typeof topItem.currentStockMilli === 'number' && quantity && quantity > 0) {
    const reqMilli = Math.round(quantity * 1000);
    if (topItem.currentStockMilli < reqMilli) {
      stockWarning = `Insufficient stock for ${topItem.name}: available ${(topItem.currentStockMilli / 1000).toFixed(2)} ${topItem.unitName || ''}, requested ${quantity}.`;
    }
  }

  return [
    {
      itemMatch: topItem,
      itemAlternatives: rankedItems,
      itemQuery: topItem ? null : normalized,
      quantity,
      unit,
      ratePaisa,
      stockWarning,
    },
  ];
}

export function parseVoiceCommand(
  rawInput: string,
  context: {
    customers: VoiceEntityCandidate[];
    vendors: VoiceEntityCandidate[];
    items: VoiceEntityCandidate[];
  }
): ParsedVoiceCommand {
  const warnings: string[] = [];
  const ambiguities: AmbiguityPrompt[] = [];

  const detectedLanguage = detectSpokenLanguage(rawInput);
  const normalized = replaceWordNumbers(normalizeDigits(rawInput)).trim();
  const lower = normalized.toLowerCase();

  const intent = detectIntent(lower);
  const transactionType: ParsedVoiceCommand['transactionType'] =
    intent === 'CREATE_PURCHASE'
      ? 'purchase'
      : intent === 'RECORD_PAYMENT'
        ? 'receipt'
        : 'sale';

  // Extract charges, rate, and payment BEFORE quantity fallback, and mask matched spans
  let maskedForQty = normalized;

  const freightRes = extractAmountWithSpan(normalized, [
    /(?:freight|kiraya|bhada|کرایہ)\s*(?:is|hai|rs|pkr|:|=)?\s*(\d+(?:\.\d+)?)/i,
    /(\d+(?:\.\d+)?)\s*(?:rs|pkr|rupees|rupay)?\s*(?:freight|kiraya|bhada|کرایہ)/i,
  ]);
  if (freightRes.matchedSpan) maskedForQty = maskedForQty.replace(freightRes.matchedSpan, ' ');

  const rentRes = extractAmountWithSpan(normalized, [
    /(?:rent|کرایا)\s*(?:is|hai|rs|pkr|:|=)?\s*(\d+(?:\.\d+)?)/i,
    /(\d+(?:\.\d+)?)\s*(?:rs|pkr|rupees|rupay)?\s*(?:rent|کرایا)/i,
  ]);
  if (rentRes.matchedSpan) maskedForQty = maskedForQty.replace(rentRes.matchedSpan, ' ');

  const dieselRes = extractAmountWithSpan(normalized, [
    /(?:diesel|petrol|fuel|ڈیزل)\s*(?:is|hai|rs|pkr|:|=)?\s*(\d+(?:\.\d+)?)/i,
    /(\d+(?:\.\d+)?)\s*(?:rs|pkr|rupees|rupay)?\s*(?:diesel|petrol|fuel|ڈیزل)/i,
  ]);
  if (dieselRes.matchedSpan) maskedForQty = maskedForQty.replace(dieselRes.matchedSpan, ' ');

  const otherRes = extractAmountWithSpan(normalized, [
    /(?:other|mazdoori|labour|loading)\s*(?:charges?)?\s*(?:is|hai|rs|pkr|:|=)?\s*(\d+(?:\.\d+)?)/i,
    /(\d+(?:\.\d+)?)\s*(?:rs|pkr|rupees|rupay)?\s*(?:other|mazdoori|labour|loading)/i,
  ]);
  if (otherRes.matchedSpan) maskedForQty = maskedForQty.replace(otherRes.matchedSpan, ' ');

  const discountRes = extractAmountWithSpan(normalized, [
    /(?:discount|riayat|choot|رعایت)\s*(?:is|hai|rs|pkr|:|=)?\s*(\d+(?:\.\d+)?)/i,
    /(\d+(?:\.\d+)?)\s*(?:rs|pkr|rupees|rupay)?\s*(?:discount|riayat|choot|رعایت)/i,
  ]);
  if (discountRes.matchedSpan) maskedForQty = maskedForQty.replace(discountRes.matchedSpan, ' ');

  const rateRes = extractAmountWithSpan(normalized, [
    /(?:rate|price|qeemat|@|ریٹ|قیمت)\s*(?:is|hai|rs|pkr|:|=)?\s*(\d+(?:\.\d+)?)/i,
    /(\d+(?:\.\d+)?)\s*(?:rs|pkr|rupees|rupay|روپے)?\s*(?:per|fi|فی)\s*(?:ton|tons|bag|bags|kg|kilo|liter|litre|piece|unit|box)/i,
    /(\d+(?:\.\d+)?)\s*(?:rs|pkr|rupees|rupay|روپے)\s*(?:ke hisaab se|ke hisab se|ke rate se|hisaab se|hisab se)/i,
    /(\d+(?:\.\d+)?)\s*(?:rs|pkr|rupees|rupay|روپے)\s*(?:each|hai)/i,
    /(\d+(?:\.\d+)?)\s*\/\s*(?:ton|bag|kg|liter|litre|piece|box)/i,
  ]);
  if (rateRes.matchedSpan) maskedForQty = maskedForQty.replace(rateRes.matchedSpan, ' ');

  const paidRes = extractAmountWithSpan(normalized, [
    /(?:received|receive|paid|payment|diya|diye|jama|wasool|wusool|دیا|وصول)\s*(?:cash|bank)?\s*(?:is|hai|rs|pkr|:|=)?\s*(\d+(?:\.\d+)?)/i,
    /(\d+(?:\.\d+)?)\s*(?:rs|pkr|rupees|rupay|روپے)?\s*(?:cash|bank|online)?\s*(?:received|receive karo|receive|paid|diya|diye|jama|wasool|wusool|karo|وصول)/i,
    /(?:نقد)\s*(\d+(?:\.\d+)?)/i,
  ]);
  if (paidRes.matchedSpan) maskedForQty = maskedForQty.replace(paidRes.matchedSpan, ' ');

  // Payment method detection
  let paymentMethod: ParsedVoiceCommand['paymentMethod'] = 'cash';
  if (/\b(udhar|udhaar|credit|baad mein|khata)\b|ادھار/.test(lower)) {
    paymentMethod = 'credit';
  } else if (/\b(bank|online|transfer|jazzcash|easypaisa|cheque)\b|بینک/.test(lower)) {
    paymentMethod = 'bank';
  } else if (/\b(cash|naqad)\b|نقد/.test(lower)) {
    paymentMethod = 'cash';
  }

  let paidPaisa: number | null = null;
  if (paidRes.amountPaisa > 0) {
    paidPaisa = paidRes.amountPaisa;
    if (paymentMethod === 'credit') paymentMethod = 'partial';
  } else if (transactionType === 'receipt') {
    const anyNum = normalized.match(/\b(\d{2,})\b/);
    if (anyNum) paidPaisa = Math.round(parseFloat(anyNum[1]) * 100);
  } else if (paymentMethod === 'credit') {
    paidPaisa = 0;
  }

  // Match Customer or Vendor
  let customerMatch: EntityMatchOption | null = null;
  let customerAlternatives: EntityMatchOption[] = [];
  let vendorMatch: EntityMatchOption | null = null;
  let vendorAlternatives: EntityMatchOption[] = [];

  if (transactionType === 'purchase' || intent === 'SET_VENDOR' || intent === 'SEARCH_VENDOR') {
    vendorAlternatives = rankEntityCandidates(normalized, context.vendors, 'purchase');
    vendorMatch = vendorAlternatives[0] ?? null;
    if (!vendorMatch && (transactionType === 'purchase' || intent === 'SET_VENDOR')) {
      warnings.push('Vendor not recognized. Please select or create a vendor.');
      ambiguities.push({ field: 'vendor', message: 'Vendor not found in database. Please select a vendor.' });
    } else if (
      vendorAlternatives.length > 1 &&
      vendorAlternatives[0].confidence - vendorAlternatives[1].confidence <= 0.1
    ) {
      ambiguities.push({
        field: 'vendor',
        message: `Multiple vendors match "${vendorMatch?.name}". Please choose one:`,
        options: vendorAlternatives,
      });
    }
  } else if (
    transactionType === 'sale' ||
    transactionType === 'receipt' ||
    intent === 'SET_CUSTOMER' ||
    intent === 'SEARCH_CUSTOMER' ||
    intent === 'SHOW_BALANCE'
  ) {
    customerAlternatives = rankEntityCandidates(normalized, context.customers, 'sale');
    customerMatch = customerAlternatives[0] ?? null;
    if (!customerMatch && (transactionType === 'sale' || transactionType === 'receipt' || intent === 'SET_CUSTOMER')) {
      warnings.push('Customer not recognized. Please select an existing customer or Walk-in Customer.');
      ambiguities.push({
        field: 'customer',
        message: 'Customer not recognized. Please select a customer:',
        options: context.customers.slice(0, 5).map((c) => ({ id: c.id, name: c.name, confidence: 0.5, phone: c.phone })),
      });
    } else if (
      customerAlternatives.length > 1 &&
      customerAlternatives[0].confidence - customerAlternatives[1].confidence <= 0.1
    ) {
      ambiguities.push({
        field: 'customer',
        message: `Multiple customers match. Please confirm which customer:`,
        options: customerAlternatives,
      });
    }
  }

  // Match Items
  const isItemIntent =
    transactionType === 'sale' ||
    transactionType === 'purchase' ||
    intent === 'ADD_ITEM' ||
    intent === 'REMOVE_ITEM' ||
    intent === 'SET_QUANTITY' ||
    intent === 'SET_UNIT_PRICE' ||
    intent === 'SEARCH_PRODUCT';

  const priceMode = transactionType === 'purchase' ? 'purchase' : 'sale';
  let parsedItems: ParsedLineItem[] = [];
  if (isItemIntent && intent !== 'RECORD_PAYMENT') {
    parsedItems = parseLineItemsFromText(normalized, maskedForQty, context.items, priceMode, rateRes.amountPaisa);

    parsedItems.forEach((line, idx) => {
      if (!line.itemMatch) {
        if (transactionType === 'sale' || transactionType === 'purchase' || intent === 'ADD_ITEM') {
          warnings.push('Product not recognized in database. Please select an item.');
          ambiguities.push({
            field: 'item',
            lineIndex: idx,
            message: 'Product not recognized. Please choose from catalog:',
            options: context.items.slice(0, 5).map((it) => ({
              id: it.id,
              name: it.name,
              confidence: 0.5,
              unitName: it.unitName,
              ratePaisa: priceMode === 'purchase' ? it.purchasePricePaisa : it.salePricePaisa,
              currentStockMilli: it.currentStockMilli,
            })),
          });
        }
      } else {
        if (
          line.itemAlternatives.length > 1 &&
          line.itemAlternatives[0].confidence - line.itemAlternatives[1].confidence <= 0.1
        ) {
          ambiguities.push({
            field: 'item',
            lineIndex: idx,
            message: `Multiple products match "${line.itemMatch.name}". Please confirm:`,
            options: line.itemAlternatives,
          });
        }
        if (line.stockWarning && transactionType === 'sale') {
          warnings.push(line.stockWarning);
        }
      }
      if ((transactionType === 'sale' || transactionType === 'purchase') && (!line.quantity || line.quantity <= 0)) {
        ambiguities.push({
          field: 'quantity',
          lineIndex: idx,
          message: 'Quantity was not clearly detected. Please enter quantity.',
        });
      }
    });
  }

  const primary = parsedItems[0];
  const primaryItemMatch = primary?.itemMatch
    ? {
        id: primary.itemMatch.id,
        name: primary.itemMatch.name,
        unitName: primary.itemMatch.unitName || 'Piece',
        ratePaisa: primary.ratePaisa ?? primary.itemMatch.ratePaisa ?? 0,
        confidence: primary.itemMatch.confidence,
      }
    : null;

  // Vehicle & Driver
  let vehicleNo = '';
  const vehMatch = normalized.match(/\b([A-Z]{2,3}[-\s]?\d{3,4})\b/i);
  if (vehMatch) vehicleNo = vehMatch[1].toUpperCase();

  let driverName = '';
  const drvMatch = normalized.match(/(?:driver|ڈرائیور)\s+([a-zA-Z\u0600-\u06FF]+)/i);
  if (drvMatch) driverName = drvMatch[1];

  return {
    rawText: rawInput,
    normalizedText: normalized,
    intent,
    transactionType,
    detectedLanguage,
    customerMatch,
    customerAlternatives,
    customerQuery: customerMatch ? null : rawInput,
    vendorMatch,
    vendorAlternatives,
    vendorQuery: vendorMatch ? null : rawInput,
    items: parsedItems,
    itemMatch: primaryItemMatch,
    itemQuery: primary?.itemQuery ?? null,
    quantity: primary?.quantity ?? null,
    unit: primary?.unit ?? null,
    ratePaisa: primary?.ratePaisa ?? null,
    discountPaisa: discountRes.amountPaisa,
    freightPaisa: freightRes.amountPaisa,
    rentPaisa: rentRes.amountPaisa,
    dieselPaisa: dieselRes.amountPaisa,
    otherExpensesPaisa: otherRes.amountPaisa,
    paymentMethod,
    paidPaisa,
    vehicleNo,
    vehicleType: '',
    driverName,
    remarks: rawInput,
    searchQuery:
      intent === 'SEARCH_PRODUCT' || intent === 'SEARCH_CUSTOMER' || intent === 'SEARCH_VENDOR'
        ? normalized
        : null,
    requiresConfirmation: true,
    ambiguities,
    warnings,
  };
}
