import type Database from 'better-sqlite3';

/**
 * Generates an atomic, gap-free sequential reference number inside the active SQLite transaction.
 * Example: nextSequence(db, 'INV', 'INV') -> 'INV-2026-00001'
 */
export function nextSequence(db: Database.Database, seqKey: string, prefixOverride?: string, pad = 5): string {
  const year = new Date().getFullYear();
  const key = `${seqKey}-${year}`;
  const prefix = prefixOverride || seqKey;

  const existing = db
    .prepare(`SELECT last_number FROM invoice_sequences WHERE seq_key = ?`)
    .get(key) as { last_number: number } | undefined;

  let nextNum = 1;
  if (existing) {
    nextNum = existing.last_number + 1;
    db.prepare(`UPDATE invoice_sequences SET last_number = ?, updated_at = datetime('now') WHERE seq_key = ?`).run(
      nextNum,
      key
    );
  } else {
    db.prepare(`INSERT INTO invoice_sequences (seq_key, prefix, year, last_number) VALUES (?, ?, ?, ?)`).run(
      key,
      prefix,
      year,
      nextNum
    );
  }

  return `${prefix}-${year}-${String(nextNum).padStart(pad, '0')}`;
}
