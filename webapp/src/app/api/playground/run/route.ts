import { NextResponse } from 'next/server';
import { findUserById } from '@/lib/models';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { HeadlessGame } from '@/lib/game-engine';

export async function POST(req: Request) {
  const token = getTokenFromHeaders(req.headers);
  if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const payload = await verifyToken(token);
  if (!payload) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const user = await findUserById(payload.user_id);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { code } = await req.json();
  if (!code) return NextResponse.json({ error: 'Missing code' }, { status: 400 });

  try {
    const game = new HeadlessGame();
    game.addBotFromCode(code, `${user.username}_bot`);
    game.addDefaultBots(4);
    const result = game.runFull(2);
    return NextResponse.json(result);
  } catch (e: any) {
    return NextResponse.json({ error: `Game failed: ${e.message}` }, { status: 500 });
  }
}
