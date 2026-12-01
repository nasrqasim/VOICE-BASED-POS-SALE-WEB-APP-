import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { getBackupDir } from '@/lib/db/connection';
import { withAuth } from '@/lib/api/handler';
import { restoreDatabaseFromBackup } from '@/lib/services/backup.service';

export async function POST(req: NextRequest) {
  return withAuth('backup.manage', async (user) => {
    const contentType = req.headers.get('content-type') || '';

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const file = formData.get('file') as File | null;
      if (!file) return NextResponse.json({ error: 'Backup file is required' }, { status: 400 });

      const tempPath = path.join(getBackupDir(), `upload-restore-${Date.now()}.db`);
      const buf = Buffer.from(await file.arrayBuffer());
      fs.writeFileSync(tempPath, buf);

      try {
        const res = await restoreDatabaseFromBackup(tempPath, user.id, user.username);
        return NextResponse.json(res);
      } finally {
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      }
    }

    const body = await req.json();
    const fileName = path.basename(body.fileName || '');
    if (!fileName) return NextResponse.json({ error: 'Backup fileName is required' }, { status: 400 });

    const targetPath = path.join(getBackupDir(), fileName);
    const res = await restoreDatabaseFromBackup(targetPath, user.id, user.username);
    return NextResponse.json(res);
  });
}
