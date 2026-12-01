import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db/connection';
import { hashPassword } from '@/lib/db/migrations';
import { withAuth } from '@/lib/api/handler';
import { logAudit } from '@/lib/accounting/audit';

const createUserSchema = z.object({
  username: z.string().min(3),
  fullName: z.string().min(1),
  password: z.string().min(6),
  roleId: z.number().int().positive(),
});

export async function GET() {
  return withAuth('settings.manage', () => {
    const db = getDb();
    const users = db
      .prepare(
        `SELECT u.id, u.username, u.full_name, u.role_id, r.name as role_name, u.is_active, u.last_login_at, u.created_at
         FROM users u JOIN roles r ON r.id = u.role_id ORDER BY u.id ASC`
      )
      .all();
    const roles = db.prepare(`SELECT * FROM roles ORDER BY id ASC`).all();
    return NextResponse.json({ users, roles });
  });
}

export async function POST(req: NextRequest) {
  return withAuth('settings.manage', async (user) => {
    const body = createUserSchema.parse(await req.json());
    const db = getDb();
    const res = db
      .prepare(`INSERT INTO users (username, full_name, password_hash, role_id) VALUES (?, ?, ?, ?)`)
      .run(body.username.trim(), body.fullName.trim(), hashPassword(body.password), body.roleId);

    logAudit(db, {
      userId: user.id,
      username: user.username,
      action: 'CREATE',
      recordType: 'user',
      recordId: Number(res.lastInsertRowid),
      newValue: { username: body.username, roleId: body.roleId },
    });

    return NextResponse.json({ id: Number(res.lastInsertRowid) }, { status: 201 });
  });
}
