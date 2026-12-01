import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { cookies } from 'next/headers';
import { getDataDir, getDb } from '@/lib/db/connection';

const COOKIE_NAME = 'erp_session';

function getSessionSecret(): string {
  if (process.env.ERP_SESSION_SECRET) return process.env.ERP_SESSION_SECRET;
  const secretFile = path.join(getDataDir(), '.session_secret');
  if (fs.existsSync(secretFile)) {
    return fs.readFileSync(secretFile, 'utf8').trim();
  }
  const secret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(secretFile, secret, 'utf8');
  return secret;
}

export interface SessionUser {
  id: number;
  username: string;
  fullName: string;
  roleId: number;
  roleName: string;
  permissions: string[];
}

export function createSessionToken(userId: number): string {
  const payload = JSON.stringify({
    uid: userId,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7 days
  });
  const encoded = Buffer.from(payload).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): { uid: number } | null {
  try {
    const [encoded, sig] = token.split('.');
    if (!encoded || !sig) return null;
    const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const data = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!data.uid || typeof data.exp !== 'number' || Date.now() > data.exp) return null;
    return { uid: data.uid };
  } catch {
    return null;
  }
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(COOKIE_NAME)?.value;
    if (!token) return null;
    const verified = verifySessionToken(token);
    if (!verified) return null;

    const db = getDb();
    const user = db
      .prepare(
        `SELECT u.id, u.username, u.full_name, u.role_id, r.name as role_name, u.is_active
         FROM users u
         JOIN roles r ON r.id = u.role_id
         WHERE u.id = ?`
      )
      .get(verified.uid) as
      | { id: number; username: string; full_name: string; role_id: number; role_name: string; is_active: number }
      | undefined;

    if (!user || !user.is_active) return null;

    const rolePerms = db
      .prepare(
        `SELECT p.code FROM role_permissions rp
         JOIN permissions p ON p.id = rp.permission_id
         WHERE rp.role_id = ?`
      )
      .all(user.role_id) as { code: string }[];

    const permSet = new Set(rolePerms.map((p) => p.code));

    const overrides = db
      .prepare(
        `SELECT p.code, up.granted FROM user_permissions up
         JOIN permissions p ON p.id = up.permission_id
         WHERE up.user_id = ?`
      )
      .all(user.id) as { code: string; granted: number }[];

    for (const ov of overrides) {
      if (ov.granted) permSet.add(ov.code);
      else permSet.delete(ov.code);
    }

    return {
      id: user.id,
      username: user.username,
      fullName: user.full_name,
      roleId: user.role_id,
      roleName: user.role_name,
      permissions: Array.from(permSet),
    };
  } catch {
    return null;
  }
}

export async function requireAuth(permission?: string): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) {
    throw new AuthError('Authentication required', 401);
  }
  if (permission && user.roleName !== 'Admin' && !user.permissions.includes(permission)) {
    throw new AuthError(`Permission denied: ${permission}`, 403);
  }
  return user;
}

export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.status = status;
  }
}

export const SESSION_COOKIE_NAME = COOKIE_NAME;
