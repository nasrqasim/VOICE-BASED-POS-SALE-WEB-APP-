import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';
import { createDatabaseBackup } from '@/lib/services/backup.service';

export async function GET() {
  return withAuth('backup.manage', () => {
    const db = getDb();
    const rows = db.prepare(`SELECT * FROM backup_history ORDER BY id DESC LIMIT 100`).all();
    return NextResponse.json({ rows });
  });
}

export async function POST() {
  return withAuth('backup.manage', async (user) => {
    const res = await createDatabaseBackup('manual', user.id, user.username, 'Manual backup from ERP');
    return NextResponse.json(res, { status: 201 });
  });
}
