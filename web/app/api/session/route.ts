import { NextResponse, type NextRequest } from 'next/server';
import { API_URL, clearSession, readSession, writeSession } from '@/lib/session';
import type { SessionUser } from '@/lib/types';

export async function GET() {
  const session = await readSession();
  if (!session) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not signed in' } }, { status: 401 });
  }
  return NextResponse.json({ data: session.user });
}

export async function POST(request: NextRequest) {
  const { mode, ...payload } = (await request.json().catch(() => ({}))) as { mode?: string };
  if (mode !== 'login' && mode !== 'signup') {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'Unknown session mode' } }, { status: 400 });
  }

  const upstream = await fetch(`${API_URL}/auth/${mode}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': request.headers.get('x-forwarded-for') ?? '' },
    body: JSON.stringify(payload),
    cache: 'no-store',
  });
  const body = await upstream.json().catch(() => null);

  if (!upstream.ok) {
    return NextResponse.json(body ?? { error: { code: 'UPSTREAM', message: 'Sign in failed' } }, { status: upstream.status });
  }

  const { token, user } = body.data as { token: string; user: SessionUser };
  await writeSession(token, user);
  return NextResponse.json({ data: user }, { status: mode === 'signup' ? 201 : 200 });
}

export async function DELETE() {
  await clearSession();
  return new NextResponse(null, { status: 204 });
}
