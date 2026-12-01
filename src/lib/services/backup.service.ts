import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { closeDb, getBackupDir, getDb, getDbPath } from '@/lib/db/connection';
import { logAudit } from '@/lib/accounting/audit';

export async function createDatabaseBackup(
  backupType: 'manual' | 'auto' | 'pre_restore' = 'manual',
  userId?: number | null,
  username?: string,
  notes?: string
) {
  const db = getDb();
  const backupDir = getBackupDir();
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `erp-backup-${backupType}-${timestamp}.db`;
  const destPath = path.join(backupDir, fileName);

  // Flush WAL before/during backup and use better-sqlite3's native online backup API
  db.pragma('wal_checkpoint(PASSIVE)');
  await db.backup(destPath);

  // Verify backup integrity
  const checkDb = new Database(destPath, { readonly: true });
  try {
    const res = checkDb.pragma('integrity_check', { simple: true }) as string;
    if (res !== 'ok') {
      throw new Error(`Backup integrity check failed: ${res}`);
    }
  } finally {
    checkDb.close();
  }

  const stat = fs.statSync(destPath);

  db.prepare(
    `INSERT INTO backup_history (file_name, file_path, size_bytes, backup_type, status, created_by, notes)
     VALUES (?, ?, ?, ?, 'completed', ?, ?)`
  ).run(fileName, destPath, stat.size, backupType, userId ?? null, notes ?? '');

  logAudit(db, {
    userId,
    username,
    action: 'BACKUP',
    recordType: 'database',
    referenceNo: fileName,
    details: `${backupType} backup (${stat.size} bytes)`,
  });

  return { fileName, filePath: destPath, sizeBytes: stat.size };
}

export function validateBackupFile(filePath: string): { valid: boolean; error?: string } {
  if (!fs.existsSync(filePath)) {
    return { valid: false, error: 'Backup file does not exist' };
  }
  const header = Buffer.alloc(16);
  const fd = fs.openSync(filePath, 'r');
  try {
    fs.readSync(fd, header, 0, 16, 0);
  } finally {
    fs.closeSync(fd);
  }
  if (!header.toString('utf8', 0, 15).startsWith('SQLite format 3')) {
    return { valid: false, error: 'File is not a valid SQLite 3 database' };
  }

  let testDb: Database.Database | null = null;
  try {
    testDb = new Database(filePath, { readonly: true });
    const integrity = testDb.pragma('integrity_check', { simple: true }) as string;
    if (integrity !== 'ok') {
      return { valid: false, error: `SQLite integrity check failed: ${integrity}` };
    }
    const tables = testDb
      .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name IN ('company_settings', 'users', 'accounts')`)
      .all() as { name: string }[];
    if (tables.length < 3) {
      return { valid: false, error: 'Backup file is missing required ERP schema tables' };
    }
    return { valid: true };
  } catch (err) {
    return { valid: false, error: err instanceof Error ? err.message : 'Invalid SQLite database' };
  } finally {
    testDb?.close();
  }
}

export async function restoreDatabaseFromBackup(
  backupFilePath: string,
  userId?: number | null,
  username?: string
) {
  // 1. Validate backup file before touching production DB
  const validation = validateBackupFile(backupFilePath);
  if (!validation.valid) {
    throw new Error(validation.error || 'Backup validation failed');
  }

  // 2. Create pre-restore safety backup of current database
  const preRestore = await createDatabaseBackup(
    'pre_restore',
    userId,
    username,
    `Pre-restore safety backup before restoring ${path.basename(backupFilePath)}`
  );

  // 3. Close active DB connection and remove stale WAL/SHM files
  const activeDbPath = getDbPath();
  closeDb();

  for (const suffix of ['-wal', '-shm']) {
    const sideFile = `${activeDbPath}${suffix}`;
    if (fs.existsSync(sideFile)) {
      fs.unlinkSync(sideFile);
    }
  }

  // 4. Copy validated backup over active DB
  fs.copyFileSync(backupFilePath, activeDbPath);

  // 5. Reopen DB, run any pending migrations, and verify integrity
  const restoredDb = getDb();
  const integrity = restoredDb.pragma('integrity_check', { simple: true }) as string;
  if (integrity !== 'ok') {
    throw new Error(`Restored database failed integrity check: ${integrity}`);
  }

  logAudit(restoredDb, {
    userId,
    username,
    action: 'RESTORE',
    recordType: 'database',
    referenceNo: path.basename(backupFilePath),
    details: `Restored from ${path.basename(backupFilePath)}. Pre-restore backup: ${preRestore.fileName}`,
  });

  return {
    success: true,
    restoredFrom: path.basename(backupFilePath),
    preRestoreBackup: preRestore.fileName,
  };
}
