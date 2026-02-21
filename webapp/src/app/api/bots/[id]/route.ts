import { NextResponse } from 'next/server';
import { findUserById, findSubmissionById, deleteSubmission } from '@/lib/models';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const token = getTokenFromHeaders(req.headers);
  if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const payload = await verifyToken(token);
  if (!payload) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const user = await findUserById(payload.user_id);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const bot = await findSubmissionById(id);
  if (!bot || bot.user_id !== user.id) {
    return NextResponse.json({ error: 'Bot not found' }, { status: 404 });
  }
  await deleteSubmission(id);
  return NextResponse.json({ message: 'Bot deleted' });
}
