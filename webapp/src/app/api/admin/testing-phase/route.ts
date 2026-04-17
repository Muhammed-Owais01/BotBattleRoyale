import { NextResponse } from 'next/server';
import { findUserById, getTestingPhaseEnabled, setTestingPhaseEnabled } from '@/lib/models';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';

async function requireAdmin(req: Request) {
  const token = getTokenFromHeaders(req.headers);
  if (!token) return null;
  const payload = await verifyToken(token);
  if (!payload) return null;
  const user = await findUserById(payload.user_id);
  if (!user?.is_admin) return null;
  return user;
}

export async function GET(req: Request) {
  const admin = await requireAdmin(req);
  if (!admin) return NextResponse.json({ error: 'Admin required' }, { status: 403 });

  const enabled = await getTestingPhaseEnabled();
  return NextResponse.json({ testing_phase_enabled: enabled });
}

export async function POST(req: Request) {
  const admin = await requireAdmin(req);
  if (!admin) return NextResponse.json({ error: 'Admin required' }, { status: 403 });

  const body = await req.json().catch(() => null);
  const enabled = body?.testing_phase_enabled;
  if (typeof enabled !== 'boolean') {
    return NextResponse.json({ error: 'testing_phase_enabled must be a boolean' }, { status: 400 });
  }

  await setTestingPhaseEnabled(enabled);
  return NextResponse.json({ testing_phase_enabled: enabled, message: 'Testing phase updated' });
}
