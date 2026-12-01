import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { runMigrations } from './migrations';

const globalForDb = globalThis as unknown as {
  __erpDb?: Database.Database;
  __erpDbPath?: string;
};

export function getDataDir(): string {
  const dir = process.env.ERP_DATA_DIR || path.join(process.cwd(), 'data');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function getBackupDir(): string {
  const dir = path.join(getDataDir(), 'backups');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function getUploadsDir(): string {
  const dir = path.join(getDataDir(), 'uploads');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function getDbPath(): string {
  if (process.env.ERP_DB_PATH) {
    const dir = path.dirname(process.env.ERP_DB_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return process.env.ERP_DB_PATH;
  }
  return path.join(getDataDir(), 'erp.db');
}

export function getDb(): Database.Database {
  const targetPath = getDbPath();

  if (globalForDb.__erpDb && globalForDb.__erpDbPath === targetPath && globalForDb.__erpDb.open) {
    return globalForDb.__erpDb;
  }

  if (globalForDb.__erpDb && globalForDb.__erpDb.open) {
    globalForDb.__erpDb.close();
  }

  const db = new Database(targetPath);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  runMigrations(db);

  globalForDb.__erpDb = db;
  globalForDb.__erpDbPath = targetPath;
  return db;
}

export function closeDb(): void {
  if (globalForDb.__erpDb && globalForDb.__erpDb.open) {
    try {
      globalForDb.__erpDb.pragma('wal_checkpoint(TRUNCATE)');
    } catch {
      // Ignore checkpoint error if read-only or closing
    }
    globalForDb.__erpDb.close();
  }
  globalForDb.__erpDb = undefined;
  globalForDb.__erpDbPath = undefined;
}
