import { NextResponse } from 'next/server';
import { findUserById } from '@/lib/models';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { getFixedMapsConfig, normalizeFixedMapsConfig, saveFixedMapsConfig } from '@/lib/fixed-maps';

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

  const config = await getFixedMapsConfig();
  return NextResponse.json({ config });
}

export async function PUT(req: Request) {
  const admin = await requireAdmin(req);
  if (!admin) return NextResponse.json({ error: 'Admin required' }, { status: 403 });

  const body = await req.json().catch(() => null);
  if (!body?.config) {
    return NextResponse.json({ error: 'Missing config payload' }, { status: 400 });
  }

  const normalized = normalizeFixedMapsConfig(body.config, admin.username);
  normalized.updated_by = admin.username;
  normalized.updated_at = Date.now();

  await saveFixedMapsConfig(normalized);

  return NextResponse.json({
    ok: true,
    config: normalized,
    message: 'Fixed maps saved successfully',
  });
}
