import type Database from 'better-sqlite3';

export interface AuditLogInput {
  userId?: number | null;
  username?: string;
  action: string;
  recordType: string;
  recordId?: string | number | null;
  referenceNo?: string | null;
  previousValue?: unknown;
  newValue?: unknown;
  details?: string;
}

export function logAudit(db: Database.Database, input: AuditLogInput): void {
  db.prepare(
    `INSERT INTO audit_logs (user_id, username, action, record_type, record_id, reference_no, previous_value, new_value, details)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    input.userId ?? null,
    input.username ?? 'system',
    input.action,
    input.recordType,
    input.recordId !== undefined && input.recordId !== null ? String(input.recordId) : null,
    input.referenceNo ?? null,
    input.previousValue !== undefined ? JSON.stringify(input.previousValue) : null,
    input.newValue !== undefined ? JSON.stringify(input.newValue) : null,
    input.details ?? null
  );
}
