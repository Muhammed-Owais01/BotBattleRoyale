import { NextResponse } from 'next/server';
import { findUserById } from '@/lib/models';
import { verifyToken, getTokenFromHeaders } from '@/lib/auth';
import { HeadlessGame, loadBotFromCode, AETHER_BOLT_ACTIONS, playbackSecondsToMaxTurns, getLevelBonuses, SPAWN_MAX_TURNS } from '@/lib/game-engine';
import { buildRoundGameConfig, normalizeRoundNumber } from '@/lib/round-rules';
import { getFixedMapsConfig, getLayoutForRound } from '@/lib/fixed-maps';

const PLAYGROUND_MAX_SECONDS = 120;
const PLAYGROUND_MAX_TURNS = playbackSecondsToMaxTurns(PLAYGROUND_MAX_SECONDS);
const ROUND3_PRACTICE_START_LEVEL = 3;
const ROUND3_PRACTICE_START_XP = 120;
const ROUND3_PRACTICE_START_SKILL_POINTS = 4;

type PlaygroundMapMode = 'battle' | 'spawn';

function normalizeMapMode(mode: unknown): PlaygroundMapMode {
  if (typeof mode === 'string' && mode.toLowerCase() === 'spawn') return 'spawn';
  return 'battle';
}

function seedRound3PracticeProgress(game: HeadlessGame) {
  const levelBonuses = getLevelBonuses(ROUND3_PRACTICE_START_LEVEL);
  for (const bot of game.getBots() as any[]) {
    bot.level = ROUND3_PRACTICE_START_LEVEL;
    bot.xp = ROUND3_PRACTICE_START_XP;
    bot.skillPoints = ROUND3_PRACTICE_START_SKILL_POINTS;
    bot.armorReduction = levelBonuses.armorReduction;
    bot.pushDmgMult = levelBonuses.pushDmgMult;
  }
}

export async function POST(req: Request) {
  let botId = 'local_bot';

  // Try to authenticate; if DB is unreachable fall back to anonymous local mode
  const token = getTokenFromHeaders(req.headers);
  if (token) {
    const payload = await verifyToken(token);
    if (payload) {
      try {
        const user = await findUserById(payload.user_id);
        if (user) {
          botId = user.username;
        }
      } catch {
        // DB unreachable — continue with default botId for local dev
      }
    }
  }

  const { code, round_number, map_mode, tnt_event_active, lava_event_active } = await req.json();
  if (!code) return NextResponse.json({ error: 'Missing code' }, { status: 400 });

  const roundNumber = normalizeRoundNumber(round_number);
  const mapMode = normalizeMapMode(map_mode);

  // Step 1: Validate bot code compiles and can be instantiated
  try {
    loadBotFromCode(code, botId);
  } catch (e: any) {
    return NextResponse.json({
      error: `Syntax/load error in your bot code: ${e.message}`,
      errorType: 'syntax',
    }, { status: 400 });
  }

  // Step 2: Validate bot returns a valid action on a mock state
  try {
    const brain = loadBotFromCode(code, botId);
    const mockState = {
      turn: 1, arenaSize: [59, 39], walls: [],
      obstacles: {}, items: {},
      arenaBounds: { minX: 0, maxX: 59, minY: 0, maxY: 39 },
      pulse: { active: false, radius: 0, speed: 0.8, damage: 0.5 },
      phase: mapMode,
      tunnel: mapMode === 'spawn' ? { x: 57, y: 19 } : undefined,
      myBot: {
        id: botId, position: [10, 10], health: 100, buffs: {}, shieldHp: 0, stunned: false, itemsCollected: 0, xp: 0, level: 1, armor: 0, skillPoints: 1, skills: {},
        hasAetherRelic: false,
      },
      otherBots: [{ id: 'test_enemy', position: [15, 15], health: 100, buffs: {}, shieldHp: 0 }],
      creepers: [],
      unlockSkill: (id: string) => true,
    };
    const action = brain.takeTurn(mockState);
    const valid = [
      'MOVE_UP', 'MOVE_DOWN', 'MOVE_LEFT', 'MOVE_RIGHT',
      'PUSH_UP', 'PUSH_DOWN', 'PUSH_LEFT', 'PUSH_RIGHT',
      'STAY',
      ...AETHER_BOLT_ACTIONS,
      // Skill actions
      'EMBER_UP', 'EMBER_DOWN', 'EMBER_LEFT', 'EMBER_RIGHT',
      'FIREBALL_UP', 'FIREBALL_DOWN', 'FIREBALL_LEFT', 'FIREBALL_RIGHT',
      'INFERNO_UP', 'INFERNO_DOWN', 'INFERNO_LEFT', 'INFERNO_RIGHT',
      'SHOCK_UP', 'SHOCK_DOWN', 'SHOCK_LEFT', 'SHOCK_RIGHT',
      'LIGHTNING',
      'TEMPEST',
      'STONE_SKIN',
      'BARRIER_UP', 'BARRIER_DOWN', 'BARRIER_LEFT', 'BARRIER_RIGHT',
      'IRON_GOLEM',
      'DASH_UP', 'DASH_DOWN', 'DASH_LEFT', 'DASH_RIGHT',
      'PHASE_SHIFT',
      'SHADOW_STRIKE',
    ];
    if (!valid.includes(action)) {
      return NextResponse.json({
        error: `Your bot returned an invalid action: "${action}". Valid actions are: ${valid.join(', ')}`,
        errorType: 'invalid_action',
      }, { status: 400 });
    }
  } catch (e: any) {
    return NextResponse.json({
      error: `Runtime error in takeTurn(): ${e.message}`,
      errorType: 'runtime',
    }, { status: 400 });
  }

  // Step 3: Run the full simulation
  try {
    const fixedMaps = await getFixedMapsConfig();
    if (mapMode === 'spawn') {
      const spawnLayout = getLayoutForRound(fixedMaps, roundNumber, 'spawn');
      const spawnPoint = spawnLayout.tunnelPos ?? spawnLayout.spawnPoints?.[0];
      const game = new HeadlessGame({
        ...buildRoundGameConfig(roundNumber, { includeLiveEvents: false }),
        spawnMode: true,
        tunnelPos: spawnPoint,
        maxTurns: SPAWN_MAX_TURNS,
        fixedLayout: spawnLayout,
      });
      game.addBotFromCode(code, botId, spawnPoint);
      const result = game.runFull(2);
      return NextResponse.json({ ...result, round_number: roundNumber, map_mode: mapMode });
    }

    const battleLayout = getLayoutForRound(fixedMaps, roundNumber, 'battle');
    const battleSpawnPoints = battleLayout.spawnPoints ?? [];
    const playerSpawnPoint = battleSpawnPoints.length > 0
      ? battleSpawnPoints[Math.floor(Math.random() * battleSpawnPoints.length)]
      : battleLayout.tunnelPos;
    const remainingSpawnPoints = battleSpawnPoints
      .filter((p) => !(playerSpawnPoint && p.x === playerSpawnPoint.x && p.y === playerSpawnPoint.y))
      .sort(() => Math.random() - 0.5);

    const game = new HeadlessGame({
      ...buildRoundGameConfig(roundNumber, { includeLiveEvents: true }),
      maxTurns: PLAYGROUND_MAX_TURNS,
      fixedLayout: battleLayout,
      // Allow playground toggles to override live-event activation when requested
      ...(typeof tnt_event_active === 'boolean' ? { bombEventActive: tnt_event_active } : {}),
      ...(typeof lava_event_active === 'boolean' ? { lavaEventActive: lava_event_active } : {}),
      // Practice round 2: no TNT in the playground (overrides client toggles)
      ...(roundNumber === 2 ? { bombEventActive: false } : {}),
      // Practice round 3: several chests (one relic), no floor-is-lava
      ...(roundNumber === 3
        ? { practiceChestCount: 6, lavaEventActive: false, lavaEventDurationTurns: 0 }
        : {}),
      // Start immediately in playground when a live event is enabled (e.g. round 1 pulse)
      liveEventStartDelayTurns: 0,
      liveEventStartLatestTurn: 0,
    });
    game.addBotFromCode(code, botId, playerSpawnPoint);
    game.addDefaultBots(4, { spawnPositions: remainingSpawnPoints });
    if (roundNumber === 3) {
      seedRound3PracticeProgress(game);
    }
    const result = game.runFull(2);
    return NextResponse.json({ ...result, round_number: roundNumber, map_mode: mapMode });
  } catch (e: any) {
    return NextResponse.json({
      error: `Simulation crashed: ${e.message}`,
      errorType: 'simulation',
    }, { status: 500 });
  }
}
