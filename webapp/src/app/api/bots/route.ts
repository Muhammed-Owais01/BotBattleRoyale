import { NextResponse } from 'next/server';
import { findUserById, getUserSubmissions, createSubmission, deactivateUserBots, submissionToDict } from '@/lib/models';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { loadBotFromCode } from '@/lib/game-engine';
import { getActiveCompetition, phaseRoundNumber } from '@/lib/tournament';
import { ALL_SKILL_ACTIONS } from '@/lib/skill-tree';

async function getUser(req: Request) {
  const token = getTokenFromHeaders(req.headers);
  if (!token) return null;
  const payload = await verifyToken(token);
  if (!payload) return null;
  return findUserById(payload.user_id);
}

export async function GET(req: Request) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bots = await getUserSubmissions(user.id);
  const dicts = await Promise.all(bots.map(submissionToDict));
  return NextResponse.json({ bots: dicts });
}

export async function POST(req: Request) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  // Check if submissions are locked for an active competition
  const activeComp = await getActiveCompetition();
  if (activeComp?.submissions_locked) {
    return NextResponse.json(
      { error: 'Submissions are locked for the current competition round. Please wait for the next coding phase.' },
      { status: 423 },
    );
  }

  const { code } = await req.json();
  if (!code) {
    return NextResponse.json({ error: 'Missing code' }, { status: 400 });
  }

  const botName = user.username;
  const roundNumber = activeComp ? phaseRoundNumber(activeComp.competition_phase ?? 'setup') : undefined;
  const tournamentId = activeComp?.id;

  // Validate
  try {
    const brain = loadBotFromCode(code, 'test_validation');
    const mockState = {
      turn: 1, arenaSize: [59, 39], walls: [],
      obstacles: {}, items: {},
      arenaBounds: { minX: 0, maxX: 59, minY: 0, maxY: 39 },
      dangerZone: { cx: 29, cy: 19, safeRadius: 30 },
      pulse: { active: false, radius: 0, speed: 0.8, damage: 0.5 },
      phase: 'battle' as const,
      tunnel: undefined,
      myBot: { id: 'test', position: [10, 10], health: 100, buffs: {}, shieldHp: 0, stunned: false, itemsCollected: 0, xp: 0, level: 1, armor: 0, skillPoints: 1, skills: {} },
      otherBots: [],
      creepers: [],
      unlockSkill: (id: string) => true,
    };
    const action = brain.takeTurn(mockState);
    const valid = ['MOVE_UP', 'MOVE_DOWN', 'MOVE_LEFT', 'MOVE_RIGHT', 'PUSH_UP', 'PUSH_DOWN', 'PUSH_LEFT', 'PUSH_RIGHT', 'STAY', ...ALL_SKILL_ACTIONS];
    if (!valid.includes(action)) {
      return NextResponse.json({ error: `Bot returned invalid action: ${action}` }, { status: 400 });
    }
  } catch (e: any) {
    return NextResponse.json({ error: `Bot validation failed: ${e.message}` }, { status: 400 });
  }

  await deactivateUserBots(user.id);
  const submission = await createSubmission(user.id, botName, code, {
    tournament_id: tournamentId,
    round_number: roundNumber,
    submission_source: 'user',
  });
  const dict = await submissionToDict(submission);
  return NextResponse.json({ bot: dict, message: 'Bot submitted successfully!' }, { status: 201 });
}
