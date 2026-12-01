import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';

export async function GET() {
  return withAuth('settings.manage', () => {
    const db = getDb();
    const rows = db.prepare(`SELECT * FROM audit_logs ORDER BY id DESC LIMIT 200`).all();
    return NextResponse.json({ rows });
  });
}
