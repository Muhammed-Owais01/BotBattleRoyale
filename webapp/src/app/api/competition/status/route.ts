import { NextResponse } from 'next/server';
import { getActiveCompetition, phaseRoundNumber } from '@/lib/tournament';
import { getSetting, getTestingPhaseEnabled } from '@/lib/models';

export const dynamic = 'force-dynamic';

const STATUS_CACHE_TTL_MS = 2000;
let cachedAt = 0;
let cachedPayload: Record<string, unknown> | null = null;

export async function GET() {
  const now = Date.now();
  if (cachedPayload && now - cachedAt < STATUS_CACHE_TTL_MS) {
    return NextResponse.json(cachedPayload);
  }

  const globalDay = await getSetting<boolean>('competition_day');
  const testingPhaseEnabled = await getTestingPhaseEnabled();
  const competition = await getActiveCompetition();

  if (!competition) {
    const payload = { active: globalDay === true, testing_phase_enabled: testingPhaseEnabled };
    cachedPayload = payload;
    cachedAt = now;
    return NextResponse.json(payload);
  }

  const phase = competition.competition_phase ?? 'setup';
  const roundNumber = phaseRoundNumber(phase);
  const isCoding = phase.endsWith('_coding');
  const isMatches = phase.endsWith('_matches');

  const payload = {
    active: globalDay === true || (phase !== 'setup' && phase !== 'completed'),
    tournament_id: competition.id,
    tournament_name: competition.name,
    phase,
    round_number: roundNumber,
    is_coding: isCoding,
    is_matches: isMatches,
    coding_deadline: competition.coding_deadline ?? null,
    submissions_locked: competition.submissions_locked ?? false,
    testing_phase_enabled: testingPhaseEnabled,
  };

  cachedPayload = payload;
  cachedAt = now;
  return NextResponse.json(payload);
}

