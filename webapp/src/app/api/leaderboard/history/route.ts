import { NextResponse } from 'next/server';
import { getAllCompetitions, competitionToDict } from '@/lib/models';

export async function GET() {
  const competitions = await getAllCompetitions(10);
  return NextResponse.json({ competitions: competitions.map(competitionToDict) });
}
