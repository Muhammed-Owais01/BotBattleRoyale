import { SPAWN_MAX_TURNS, type EnemyType, type HeadlessGameConfig } from './game-engine';

const LIVE_EVENT_MIN_AFTER_MAIN_SPAWN = 100;
const LIVE_EVENT_RANDOM_WINDOW = 120;
const LIVE_EVENT_START_BASE_TURN = SPAWN_MAX_TURNS + LIVE_EVENT_MIN_AFTER_MAIN_SPAWN;
const LIVE_EVENT_START_LATEST_TURN = LIVE_EVENT_START_BASE_TURN + LIVE_EVENT_RANDOM_WINDOW;

export type RoundLiveEvent = 'pulse' | 'bomb' | 'lava' | 'none';

export interface RoundGameplayRules {
  roundNumber: 1 | 2 | 3;
  allowSkillUnlock: boolean;
  enabledEnemyTypes: EnemyType[];
  liveEvent: RoundLiveEvent;
  liveEventStartDelayTurns: number;
  liveEventStartLatestTurn?: number;
  pulseBurstMinCount?: number;
  pulseBurstMaxCount?: number;
  maxBombSpawns?: number;
  bombSpawnIntervalTurns?: number;
  bombMaxActive?: number;
  lavaEventDurationTurns?: number;
  /** Vision radius for fog of war on enemy bots. Infinity = no fog. */
  visionRadius?: number;
}

const ROUND_RULES: Record<1 | 2 | 3, RoundGameplayRules> = {
  1: {
    roundNumber: 1,
    allowSkillUnlock: false,
    enabledEnemyTypes: ['creeper', 'spider'],
    liveEvent: 'pulse',
    liveEventStartDelayTurns: 20,
    pulseBurstMinCount: 2,
    pulseBurstMaxCount: 3,
    visionRadius: 15, // Limited vision in round 1
  },
  2: {
    roundNumber: 2,
    allowSkillUnlock: false,
    enabledEnemyTypes: ['creeper', 'ghast'],
    liveEvent: 'bomb',
    liveEventStartDelayTurns: LIVE_EVENT_START_BASE_TURN,
    liveEventStartLatestTurn: LIVE_EVENT_START_LATEST_TURN,
    maxBombSpawns: 10,
    bombSpawnIntervalTurns: 10,
    bombMaxActive: 10,
    visionRadius: 12, // Tighter vision in round 2 (bombs make it chaotic)
  },
  3: {
    roundNumber: 3,
    allowSkillUnlock: true,
    enabledEnemyTypes: ['creeper', 'ghast', 'spider'],
    liveEvent: 'lava',
    liveEventStartDelayTurns: LIVE_EVENT_START_BASE_TURN,
    liveEventStartLatestTurn: LIVE_EVENT_START_LATEST_TURN,
    lavaEventDurationTurns: 45,
    visionRadius: 10, // Tightest vision in final round
  },
};

export function normalizeRoundNumber(roundNumber?: number): 1 | 2 | 3 {
  if (roundNumber === 2) return 2;
  if (roundNumber === 3) return 3;
  return 1;
}

export function getRoundGameplayRules(roundNumber?: number): RoundGameplayRules {
  return ROUND_RULES[normalizeRoundNumber(roundNumber)];
}

export function buildRoundGameConfig(
  roundNumber?: number,
  options?: { includeLiveEvents?: boolean },
): Partial<HeadlessGameConfig> {
  const rules = getRoundGameplayRules(roundNumber);
  const includeLiveEvents = options?.includeLiveEvents ?? true;

  const noPulse = includeLiveEvents ? rules.liveEvent !== 'pulse' : true;
  const bombEventActive = includeLiveEvents && rules.liveEvent === 'bomb';
  const lavaEventActive = includeLiveEvents && rules.liveEvent === 'lava';

  return {
    allowSkillUnlock: rules.allowSkillUnlock,
    enabledEnemyTypes: rules.enabledEnemyTypes,
    noPulse,
    bombEventActive,
    lavaEventActive,
    liveEventStartDelayTurns: rules.liveEventStartDelayTurns,
    liveEventStartLatestTurn: rules.liveEventStartLatestTurn,
    pulseBurstMinCount: rules.pulseBurstMinCount,
    pulseBurstMaxCount: rules.pulseBurstMaxCount,
    maxBombSpawns: rules.maxBombSpawns,
    bombSpawnIntervalTurns: rules.bombSpawnIntervalTurns,
    bombMaxActive: rules.bombMaxActive,
    lavaEventDurationTurns: rules.lavaEventDurationTurns,
    visionRadius: rules.visionRadius,
    roundNumber: rules.roundNumber,
  };
}
