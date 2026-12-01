import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { getBackupDir } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';

export async function GET(req: NextRequest) {
  return withAuth('backup.manage', () => {
    const { searchParams } = new URL(req.url);
    const fileName = path.basename(searchParams.get('file') || '');
    if (!fileName) return NextResponse.json({ error: 'File parameter required' }, { status: 400 });

    const filePath = path.join(getBackupDir(), fileName);
    if (!fs.existsSync(filePath)) {
      return NextResponse.json({ error: 'Backup file not found' }, { status: 404 });
    }

    const buf = fs.readFileSync(filePath);
    return new NextResponse(buf, {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${fileName}"`,
      },
    });
  });
}
