import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db/connection';
import { verifyPassword } from '@/lib/db/migrations';
import { createSessionToken, SESSION_COOKIE_NAME } from '@/lib/auth/session';
import { logAudit } from '@/lib/accounting/audit';
import { handleApiError } from '@/lib/api/handler';

const loginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

export async function POST(req: NextRequest) {
  try {
    const body = loginSchema.parse(await req.json());
    const db = getDb();

    const user = db
      .prepare(
        `SELECT u.id, u.username, u.full_name, u.password_hash, u.is_active, r.name as role_name
         FROM users u
         JOIN roles r ON r.id = u.role_id
         WHERE u.username = ?`
      )
      .get(body.username.trim()) as
      | {
          id: number;
          username: string;
          full_name: string;
          password_hash: string;
          is_active: number;
          role_name: string;
        }
      | undefined;

    if (!user || !user.is_active || !verifyPassword(body.password, user.password_hash)) {
      return NextResponse.json({ error: 'Invalid username or password' }, { status: 401 });
    }

    db.prepare(`UPDATE users SET last_login_at = datetime('now') WHERE id = ?`).run(user.id);
    logAudit(db, {
      userId: user.id,
      username: user.username,
      action: 'LOGIN',
      recordType: 'user',
      recordId: user.id,
    });

    const token = createSessionToken(user.id);
    const res = NextResponse.json({
      user: { id: user.id, username: user.username, fullName: user.full_name, roleName: user.role_name },
    });
    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 7,
    });
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
