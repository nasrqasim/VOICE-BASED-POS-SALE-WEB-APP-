import { NextResponse } from 'next/server';
import { AuthError, requireAuth, type SessionUser } from '@/lib/auth/session';
import { ZodError } from 'zod';

export function handleApiError(err: unknown) {
  if (err instanceof AuthError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  if (err instanceof ZodError) {
    return NextResponse.json(
      { error: 'Validation failed', details: err.errors.map((e) => `${e.path.join('.')}: ${e.message}`) },
      { status: 400 }
    );
  }
  if (err instanceof Error) {
    console.error('[API Error]', err.message);
    return NextResponse.json({ error: err.message }, { status: 400 });
  }
  console.error('[API Unknown Error]', err);
  return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
}

export async function withAuth(
  permission: string | undefined,
  fn: (user: SessionUser) => Promise<NextResponse> | NextResponse
): Promise<NextResponse> {
  try {
    const user = await requireAuth(permission);
    return await fn(user);
  } catch (err) {
    return handleApiError(err);
  }
}
