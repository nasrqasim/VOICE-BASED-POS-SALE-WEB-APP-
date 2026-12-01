import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';
import { getDashboardSummary } from '@/lib/services/reports.service';

export async function GET() {
  return withAuth(undefined, () => {
    const db = getDb();
    const summary = getDashboardSummary(db);
    return NextResponse.json(summary);
  });
}
