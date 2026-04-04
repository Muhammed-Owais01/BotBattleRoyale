import { NextResponse } from 'next/server';
import { getBotTemplate } from '@/lib/bot-template';

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const round = Number(searchParams.get('round') || '1');
  return NextResponse.json({ template: getBotTemplate(round) });
}
