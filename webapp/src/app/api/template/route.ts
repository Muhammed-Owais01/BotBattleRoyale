import { NextResponse } from 'next/server';
import { BOT_TEMPLATE } from '@/lib/bot-template';

export async function GET() {
  return NextResponse.json({ template: BOT_TEMPLATE });
}
