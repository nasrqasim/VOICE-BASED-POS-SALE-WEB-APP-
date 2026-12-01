/**
 * Financial & Quantity Precision Utilities
 *
 * Monetary values are stored as integer paisa (1 PKR = 100 paisa) to eliminate
 * IEEE 754 floating-point rounding errors across invoices, ledgers, and reports.
 *
 * Quantities are stored as integer milli-units (1 unit = 1000 milli-units) to
 * support fractional weights/volumes (e.g., 2.5 Ton = 2500, 1.25 Kg = 1250).
 */

export const PAISA_PER_PKR = 100;
export const MILLI_PER_UNIT = 1000;

/** Convert a PKR amount (number or numeric string) to integer paisa. */
export function toPaisa(pkr: number | string): number {
  const num = typeof pkr === 'string' ? parseFloat(pkr) : pkr;
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * PAISA_PER_PKR);
}

/** Convert integer paisa to PKR number. */
export function fromPaisa(paisa: number): number {
  return paisa / PAISA_PER_PKR;
}

/** Format integer paisa as PKR currency string (e.g., "PKR 12,500" or "PKR 12,500.50"). */
export function formatPKR(paisa: number, showDecimals = false): string {
  const pkr = fromPaisa(paisa);
  const abs = Math.abs(pkr);
  const hasFraction = paisa % 100 !== 0;
  const formatted = abs.toLocaleString('en-PK', {
    minimumFractionDigits: showDecimals || hasFraction ? 2 : 0,
    maximumFractionDigits: showDecimals || hasFraction ? 2 : 0,
  });
  return paisa < 0 ? `-PKR ${formatted}` : `PKR ${formatted}`;
}

/** Format integer paisa as plain numeric string without currency prefix. */
export function formatAmount(paisa: number, showDecimals = false): string {
  const pkr = fromPaisa(paisa);
  const hasFraction = paisa % 100 !== 0;
  return pkr.toLocaleString('en-PK', {
    minimumFractionDigits: showDecimals || hasFraction ? 2 : 0,
    maximumFractionDigits: showDecimals || hasFraction ? 2 : 0,
  });
}

/** Convert a display quantity (e.g. 5.5) to integer milli-units (5500). */
export function toMilliQty(qty: number | string): number {
  const num = typeof qty === 'string' ? parseFloat(qty) : qty;
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * MILLI_PER_UNIT);
}

/** Convert integer milli-units (5500) to display quantity (5.5). */
export function fromMilliQty(milli: number): number {
  return milli / MILLI_PER_UNIT;
}

/** Format milli-unit quantity cleanly (e.g. 5000 -> "5", 5250 -> "5.25"). */
export function formatQty(milli: number): string {
  const val = fromMilliQty(milli);
  return Number.isInteger(val) ? val.toLocaleString('en-PK') : val.toLocaleString('en-PK', { maximumFractionDigits: 3 });
}

/**
 * Compute line total in paisa from milliQty and unit rate in paisa.
 * lineTotal = round((milliQty * ratePaisa) / 1000)
 */
export function calcLineTotalPaisa(milliQty: number, ratePaisa: number, discountPaisa = 0): number {
  const gross = Math.round((milliQty * ratePaisa) / MILLI_PER_UNIT);
  return Math.max(0, gross - discountPaisa);
}

/**
 * Normalize Pakistani phone numbers into E.164 digits without '+' for wa.me links.
 * Examples:
 * - "03001234567" -> "923001234567"
 * - "+92 300 1234567" -> "923001234567"
 * - "00923001234567" -> "923001234567"
 * - "3001234567" -> "923001234567"
 */
export function normalizePKPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('0092')) return digits.slice(2);
  if (digits.startsWith('92') && digits.length >= 11) return digits;
  if (digits.startsWith('0') && digits.length >= 10) return '92' + digits.slice(1);
  if (digits.length === 10 && digits.startsWith('3')) return '92' + digits;
  return digits;
}

/** Today's local date in YYYY-MM-DD format. */
export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Current local ISO timestamp YYYY-MM-DDTHH:mm:ss */
export function nowISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}:${ss}`;
}
