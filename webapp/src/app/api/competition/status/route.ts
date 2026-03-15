import { NextResponse } from 'next/server';
import { getActiveCompetition, phaseRoundNumber } from '@/lib/tournament';

export const dynamic = 'force-dynamic';

/** GET /api/competition/status — public competition status for timer/lock display */
export async function GET() {
  const competition = await getActiveCompetition();

  if (!competition) {
    return NextResponse.json({ active: false });
  }

  const phase = competition.competition_phase ?? 'setup';
  const roundNumber = phaseRoundNumber(phase);
  const isCoding = phase.endsWith('_coding');
  const isMatches = phase.endsWith('_matches');

  return NextResponse.json({
    active: true,
    tournament_id: competition.id,
    tournament_name: competition.name,
    phase,
    round_number: roundNumber,
    is_coding: isCoding,
    is_matches: isMatches,
    coding_deadline: competition.coding_deadline ?? null,
    submissions_locked: competition.submissions_locked ?? false,
  });
}
