import { NextResponse } from 'next/server';
import { findUserById, getActiveSubmissions, submissionToDict } from '@/lib/models';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';

export async function GET(req: Request) {
  const token = getTokenFromHeaders(req.headers);
  if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const payload = await verifyToken(token);
  if (!payload) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const user = await findUserById(payload.user_id);
  if (!user?.is_admin) return NextResponse.json({ error: 'Admin required' }, { status: 403 });

  const submissions = await getActiveSubmissions();
  const dicts = await Promise.all(submissions.map(submissionToDict));
  return NextResponse.json({ submissions: dicts });
}
