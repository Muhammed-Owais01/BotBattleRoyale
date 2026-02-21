import { NextResponse } from 'next/server';
import { findUserById, userToSafe } from '@/lib/models';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';

export async function GET(req: Request) {
  const token = getTokenFromHeaders(req.headers);
  if (!token) return NextResponse.json({ error: 'Token missing' }, { status: 401 });

  const payload = await verifyToken(token);
  if (!payload) return NextResponse.json({ error: 'Invalid token' }, { status: 401 });

  const user = await findUserById(payload.user_id);
  if (!user) return NextResponse.json({ error: 'User not found' }, { status: 401 });

  return NextResponse.json({ user: userToSafe(user) });
}
