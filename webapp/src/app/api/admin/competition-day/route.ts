import { NextResponse } from 'next/server';
import { findUserById, getSetting, setSetting, setWhitelistForAllNonAdmins } from '@/lib/models';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { publishRealtimeEvent } from '@/lib/realtime-publisher';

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

  const enabled = (await getSetting<boolean>('competition_day')) === true;
  return NextResponse.json({ competition_day_enabled: enabled });
}

export async function POST(req: Request) {
  const admin = await requireAdmin(req);
  if (!admin) return NextResponse.json({ error: 'Admin required' }, { status: 403 });

  const body = await req.json().catch(() => null);
  const enabled = body?.competition_day_enabled;
  if (typeof enabled !== 'boolean') {
    return NextResponse.json({ error: 'competition_day_enabled must be a boolean' }, { status: 400 });
  }

  const result = await setWhitelistForAllNonAdmins(enabled);
  await setSetting('competition_day', enabled);
  
  // Broadcast tournament-start event to all connected clients so they reload
  if (enabled) {
    await publishRealtimeEvent({
      event: 'competition:update',
      data: { tournament_started: true },
    });
  }
  
  return NextResponse.json({
    competition_day_enabled: enabled,
    users_updated: result.modifiedCount,
    message: enabled
      ? 'Competition day updated and all non-admin users whitelisted.'
      : 'Competition day updated and all non-admin users removed from whitelist.',
  });
}
