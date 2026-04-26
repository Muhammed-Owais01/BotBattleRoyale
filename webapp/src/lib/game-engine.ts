/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 *  Headless Game Engine — TypeScript port (no Python, no pygame)
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */

import {
  SKILL_MAP, ALL_SKILL_ACTIONS, getSkillForAction, canUnlock, getUnlockDenyReason,
  parseSkillAction, SKILL_TREE_CLIENT, SKILL_POINTS_PER_LEVEL,
  type SkillDefinition,
} from './skill-tree';
import type { FixedMapLayout } from './map-layout-types';

// ── Constants ───────────────────────────────────────────────────
const GRID_W = 59;
const GRID_H = 39;
const MAX_TURNS = 300;
const START_HP = 170;
const BOT_SPAWN_MIN_RADIUS = 3;
const PUSH_DMG = 4;
const WALL_PUSH_DMG = 16;
const ROCK_PUSH_DMG = 12;
const LAVA_DMG = 3;  // Unified damage for both pit obstacles and floor-is-lava event tiles
const ZONE_DMG = 2;  // Lower zone pressure to keep matches closer to target duration
const BUFF_DURATION = 12;
const DAMAGE_BUFF_MULT = 1.6;
const SPEED_BUFF_MOVES = 2;

// ── No-Damage Speed Buff (Round 2 Only) ─────────────────────────
const NO_DAMAGE_SPEED_BUFF_THRESHOLD_TURNS = 60;   // 3 seconds at 20 turns/sec
const NO_DAMAGE_SPEED_BUFF_MULTIPLIER = 1.5;       // 50% speed boost (tunable)
const SHRINK_START = 180;
const SHRINK_INTERVAL = 70;
const PULSE_INTERVAL = 30;
const PULSE_SPEED = 0.8;
const PULSE_BASE_DMG = 0.5;

// ── XP & Level System ────────────────────────────────────────────
const XP_KILL_BASE = 25;
const XP_PUSH_HIT = 3;
const XP_SURVIVAL_INTERVAL = 10;
const XP_SURVIVAL_AMOUNT = 2;
const XP_TREASURE_MIN = 15;
const XP_TREASURE_MAX = 35;
const XP_BOTTLE_BUFF_DURATION = 10;
const XP_BOTTLE_MULTIPLIER = 2.0;
const TREASURE_SPAWN_INTERVAL = 30;
const EXP_BOTTLE_SPAWN_INTERVAL = 25;
const ITEM_SPAWN_INTERVAL = 24;
const ITEM_SPAWN_BATCH = 2;
const ITEM_DANGER_BASE_BIAS = 0.58;
const ITEM_DANGER_MAX_BIAS = 0.86;
const ITEM_MIN_SAFE_SIDE = 5;
const SHADOW_STRIKE_CHANNEL_TURNS = 4;
const SHADOW_STRIKE_CHANNEL_SECONDS = 2;
const SHADOW_STRIKE_INVULN_TURNS = 4;
const ENABLE_ENGINE_LOGS = false;
const debugLog = (...args: any[]) => { if (ENABLE_ENGINE_LOGS) console.log(...args); };

// ── Creeper System ─────────────────────────────────────────────
const CREEPER_HP = 5;  // dies in 1 push hit
const CREEPER_EXPLOSION_DMG = 15;  // BALANCED: reduced from 25 to 15
const CREEPER_EXPLOSION_RADIUS = 2;
const CREEPER_FUSE_TURNS = 5;       // BALANCED: increased from 3 to 5 for more escape time
const CREEPER_MOVE_INTERVAL = 2;    // moves every 2 turns (slow)
const CREEPER_AGGRO_RANGE = 5;         // idle creepers aggro when a bot is within 5 Manhattan distance
const CREEPER_PATROL_RADIUS = 4;       // how far from spawn a creeper patrols
const CREEPER_PATROL_MOVE_INTERVAL = 3; // patrol moves every 3 turns (slower than aggro)
const CREEPER_INITIAL_COUNT = 4;
const CREEPER_KILL_XP = 15;

// ── Ghast System ───────────────────────────────────────────────
const GHAST_HP = 60;
const GHAST_DETECT_RANGE = 99;        // effectively detect all bots on the map
const GHAST_ATTACK_RANGE = 6;         // stops at this distance to shoot fireballs
const GHAST_FIRE_RANGE_BUFFER = 2;    // can still shoot slightly outside stop radius
const GHAST_FIRE_RATE = 22;           // Slower fire cadence to reduce late-round burst deaths
const GHAST_FIREBALL_DAMAGE = 4;
const GHAST_FIREBALL_SPEED = 1.2;     // grid cells per turn (faster for better targeting)
const GHAST_KILL_REWARD = 25;         // HP restored to killer
const GHAST_KILL_XP = 25;
const GHAST_INITIAL_COUNT = 1;
const GHAST_RESPAWN_INTERVAL = 75;    // turns between respawns
const GHAST_MAX_COUNT = 1;
const GHAST_MOVE_INTERVAL = 3;        // moves every 3 turns (slower than bots)

// ── Practice chest + relic bolt (playground round 3) ─────────────
const AETHER_BOLT_DAMAGE = 18;
const AETHER_BOLT_SPEED = 1.35;
const AETHER_BOLT_COOLDOWN_TURNS = 5;
/** Manhattan distance: bots with the relic auto-fire at the nearest ghast within this range. */
const AETHER_AUTO_FIRE_RANGE = 16;

// ── Spirit Bomb (Round 3 Aether Bolt special) ───────────────────
const SPIRIT_BOMB_CHARGE_TURNS = 25;   // 3 seconds at 120ms/turn (renderer speed)
const SPIRIT_BOMB_THROW_TURNS = 5;    // Reduced to explode almost immediately visually
const SPIRIT_BOMB_HEALTH_FRACTION = 0.5; // remove 50% of each target's current HP

/** Valid bot actions after collecting the relic chest (ranged, special targeting). */
export const AETHER_BOLT_ACTIONS = [
  'AETHER_BOLT_UP',
  'AETHER_BOLT_DOWN',
  'AETHER_BOLT_LEFT',
  'AETHER_BOLT_RIGHT',
] as const;
const AETHER_BOLT_ACTION_SET = new Set<string>(AETHER_BOLT_ACTIONS);

// ── Skill lookup helpers (LLM-friendly unlocks) ─────────────────
function normalizeSkillToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

const SKILL_NAME_TO_ID: Record<string, string> = Object.fromEntries(
  SKILL_TREE_CLIENT.map((skill) => [skill.name, skill.id]),
);

const SKILL_ALIAS_TO_ID: Record<string, string> = (() => {
  const aliases: Record<string, string> = {};
  for (const skill of Object.values(SKILL_MAP)) {
    const id = skill.id;
    const name = skill.name;
    const idLower = id.toLowerCase();
    const nameLower = name.toLowerCase();

    aliases[id] = id;
    aliases[idLower] = id;
    aliases[normalizeSkillToken(id)] = id;

    aliases[name] = id;
    aliases[nameLower] = id;
    aliases[normalizeSkillToken(name)] = id;
  }
  return aliases;
})();

function resolveSkillId(input: string): string | null {
  const raw = String(input ?? '').trim();
  if (!raw) return null;
  if (SKILL_MAP[raw]) return raw;
  const lower = raw.toLowerCase();
  const normalized = normalizeSkillToken(raw);
  return SKILL_ALIAS_TO_ID[raw] ?? SKILL_ALIAS_TO_ID[lower] ?? SKILL_ALIAS_TO_ID[normalized] ?? null;
}

// ── Poisonous Spider System ────────────────────────────────────
const SPIDER_HP = 30;
const SPIDER_MELEE_DAMAGE = 3;
const SPIDER_MOVE_INTERVAL = 3;         // moves every 3 turns (slow creep)
const SPIDER_ATTACK_COOLDOWN = 10;      // turns between attacks
const SPIDER_POISON_DURATION = 25;      // turns poison lasts
const SPIDER_POISON_TICK_INTERVAL = 5;  // ticks every N turns
const SPIDER_POISON_DAMAGE = 1;         // HP per tick
const SPIDER_KILL_REWARD = 10;          // HP restored to killer
const SPIDER_KILL_XP = 15;
const SPIDER_INITIAL_COUNT = 3;
const SPIDER_RESPAWN_INTERVAL = 50;
const SPIDER_MAX_COUNT = 3;

// ── Bomb Live Event System ────────────────────────────────────
const BOMB_SPAWN_INTERVAL = 10;
const BOMB_FUSE_TURNS = 4;
const BOMB_MAX_ACTIVE = 10;
const BOMB_EXPLOSION_RADIUS = 2;
const BOMB_BASE_DAMAGE = 24;
const BLESSED_BOMB_COUNT = 2;           // Exactly 2 blessed TNTs per round
const BLESSED_BOMB_MIN_SPACING = 10;    // Minimum Manhattan distance between blessed TNTs
const TNT_IMMUNITY_DURATION = 100;      // ~20 seconds at 5 turns/sec

// ── Hot Zone System ────────────────────────────────────────────
const HOT_ZONE_RADIUS = 8;              // Radius to check for entity clustering
const HOT_ZONE_MIN_ENTITIES = 3;        // Minimum entities (bots + NPCs) to trigger hot zone
const HOT_ZONE_DISPLAY_RADIUS = 6;      // Visual radius for the hot zone indicator

interface Creeper {
  id: number;
  x: number;
  y: number;
  hp: number;
  alive: boolean;
  fuse: number;        // -1 = not triggered, 0+ = counting down
  targetBot: string | null;
  prevX: number;       // previous position to avoid oscillation
  prevY: number;
  state: 'idle' | 'aggro';   // idle = patrolling area, aggro = chasing a player
  // Patrol data
  spawnX: number;      // original spawn position
  spawnY: number;
  patrolWaypoints: [number, number][];  // waypoints forming a patrol loop
  patrolIndex: number; // current target waypoint index
}

export interface CreeperFrame {
  id: number;
  x: number;
  y: number;
  hp: number;
  fuse: number;    // -1 = idle, 0+ = countdown
  alive: boolean;
  state: 'idle' | 'aggro';
}

// ── Ghast Enemy ────────────────────────────────────────────────
interface Ghast {
  id: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  targetBot: string | null;
  fireCooldown: number;    // turns until next fireball
  patrolDirection: [number, number];
  moveTimer: number;       // cooldown for movement
  facing: 1 | -1;          // 1 right, -1 left
}

export interface GhastFrame {
  id: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  facing: 1 | -1;
}

// ── Arrow Projectile ────────────────────────────────────────────
interface Projectile {
  id: number;
  x: number;             // precise pixel position
  y: number;
  vx: number;            // velocity in grid cells per turn
  vy: number;
  damage: number;
  ownerId: string;       // ghast_N or bot id
  age: number;           // turns alive
  passThroughWalls?: boolean;
  /** Bot-fired relic bolt: only collides with ghasts, passes through walls. */
  hitsGhastsOnly?: boolean;
  /** Renderer: ghast fireball vs player relic bolt. */
  visualKind?: 'fireball' | 'aether_relic';
}

export interface ProjectileFrame {
  id: number;
  x: number;
  y: number;
  angle: number;         // rotation angle in degrees
  kind?: 'fireball' | 'aether_relic';
}

// ── Poisonous Spider Enemy ──────────────────────────────────────
interface Spider {
  id: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  targetBot: string | null;
  attackCooldown: number;
  patrolDirection: [number, number];
  moveTimer: number;
}

export interface SpiderFrame {
  id: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  alive: boolean;
}

interface Bomb {
  id: number;
  x: number;
  y: number;
  fuse: number;
  isBlessed?: boolean;  // Blessed TNTs grant immunity buff on hit
}

export interface BombFrame {
  id: number;
  x: number;
  y: number;
  fuse: number;
  isBlessed?: boolean;  // Visual indicator for blessed TNT (blue tint)
}

// ── Poison Status Effect ────────────────────────────────────────
interface PoisonEffect {
  duration: number;          // turns remaining
  tickInterval: number;      // ticks every N turns
  nextTick: number;          // countdown to next tick
  damage: number;            // HP per tick
  sourceId: string;          // spider_N
}

interface XPLevel {
  level: number;
  xpRequired: number;
  armorBonus: number;    // percentage of damage reduction (0.0 = 0%, 0.30 = 30%)
  damageBonus: number;   // percentage increase to push damage
}

const XP_LEVELS: XPLevel[] = [
  { level: 1,  xpRequired: 0,    armorBonus: 0,    damageBonus: 0 },
  { level: 2,  xpRequired: 50,   armorBonus: 0.05, damageBonus: 0.05 },
  { level: 3,  xpRequired: 120,  armorBonus: 0.10, damageBonus: 0.10 },
  { level: 4,  xpRequired: 200,  armorBonus: 0.15, damageBonus: 0.15 },
  { level: 5,  xpRequired: 300,  armorBonus: 0.20, damageBonus: 0.20 },
  { level: 6,  xpRequired: 420,  armorBonus: 0.25, damageBonus: 0.28 },
  { level: 7,  xpRequired: 560,  armorBonus: 0.30, damageBonus: 0.35 },
  { level: 8,  xpRequired: 720,  armorBonus: 0.35, damageBonus: 0.44 },
  { level: 9,  xpRequired: 900,  armorBonus: 0.40, damageBonus: 0.55 },
  { level: 10, xpRequired: 1100, armorBonus: 0.45, damageBonus: 0.65 },
];

/** Get armor & push damage bonuses for a given level */
export function getLevelBonuses(level: number): { armorReduction: number; pushDmgMult: number } {
  const entry = XP_LEVELS.find(l => l.level === level) ?? XP_LEVELS[0];
  return { armorReduction: entry.armorBonus, pushDmgMult: 1.0 + entry.damageBonus };
}

type Dir = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';
type Action = `MOVE_${Dir}` | `PUSH_${Dir}` | 'STAY';
const VALID_ACTIONS: Action[] = [
  'MOVE_UP', 'MOVE_DOWN', 'MOVE_LEFT', 'MOVE_RIGHT',
  'PUSH_UP', 'PUSH_DOWN', 'PUSH_LEFT', 'PUSH_RIGHT',
  'STAY',
];

const DIR_DELTA: Record<Dir, [number, number]> = {
  UP: [0, -1], DOWN: [0, 1], LEFT: [-1, 0], RIGHT: [1, 0],
};

const BOT_COLORS: [number, number, number][] = [
  [231, 76, 60], [46, 204, 113], [52, 152, 219], [241, 196, 15],
  [155, 89, 182], [230, 126, 34], [26, 188, 156], [236, 72, 153],
  [244, 114, 182], [168, 85, 247], [34, 211, 238], [251, 191, 36],
  [248, 113, 113], [74, 222, 128], [96, 165, 250], [253, 224, 71],
];

// ── Obstacle / Item types ───────────────────────────────────────
type ObstacleType = 'rock' | 'pit' | 'ramp' | 'mud' | 'ice';
interface Obstacle { type: ObstacleType; hp: number; direction?: Dir; }

type ItemType = 'speed' | 'damage' | 'health' | 'shield' | 'magnet' | 'treasure' | 'exp_bottle' | 'chest' | 'chest_empty';
interface Item { type: ItemType; }

export type EnemyType = 'creeper' | 'ghast' | 'spider';

interface TempestHitState {
  entryHits: number;
  secondHitApplied: boolean;
  wasInsideLastTurn: boolean;
  lastEntryTurn: number;
}

interface StormZoneState {
  cx: number;
  cy: number;
  radius: number;
  turnsLeft: number;
  owner: string;
  hitStateByBot: Record<string, TempestHitState>;
}

interface NoiseBeacon {
  x: number;
  y: number;
  strength: number;
  turnsLeft: number;
}

// ── Events (for renderer) ───────────────────────────────────────
export type GameEvent =
  | { type: 'damage'; attacker: string; target: string; amount: number; pos: [number, number] }
  | { type: 'kill'; killer: string; victim: string; pos: [number, number] }
  | { type: 'item_collect'; bot: string; itemType: string; pos: [number, number] }
  | { type: 'push'; pusher: string; target: string; direction: Dir }
  | { type: 'pulse_damage'; bot: string; amount: number }
  | { type: 'zone_damage'; bot: string; amount: number }
  | { type: 'obstacle_break'; pos: [number, number] }
  | { type: 'xp_gain'; bot: string; amount: number; source: string; pos: [number, number] }
  | { type: 'level_up'; bot: string; newLevel: number; pos: [number, number]; bonus: string }
  | { type: 'treasure_collect'; bot: string; xp: number; bonus: string; pos: [number, number] }
  | { type: 'creeper_spawn'; pos: [number, number]; id: number }
  | { type: 'creeper_fuse'; pos: [number, number]; id: number; turnsLeft: number }
  | { type: 'creeper_explode'; pos: [number, number]; id: number; hits: string[] }
  | { type: 'creeper_killed'; pos: [number, number]; id: number; killer: string }
  | { type: 'bomb_spawn'; id: number; pos: [number, number]; fuse: number; isBlessed?: boolean }
  | { type: 'bomb_explode'; id: number; pos: [number, number]; hits: string[]; isBlessed?: boolean }
  | { type: 'tnt_immunity_blocked'; target: string; pos: [number, number] }
  | { type: 'tnt_immunity_granted'; target: string; duration: number; pos: [number, number] }
  // Enemy system events
  | { type: 'enemy_spawn'; enemyType: 'ghast' | 'spider'; pos: [number, number]; id: number }
  | { type: 'enemy_killed'; enemyType: 'ghast' | 'spider'; pos: [number, number]; id: number; killer: string }
  | { type: 'fireball_shot'; ghastId: number; startPos: [number, number]; targetPos: [number, number] }
  | { type: 'fireball_hit'; projectileId: number; target: string; pos: [number, number]; damage: number }
  | { type: 'poison_applied'; spiderId: number; target: string; pos: [number, number] }
  // Skill system events
  | { type: 'skill_unlock'; bot: string; skillId: string; pos: [number, number] }
  | { type: 'skill_unlock_denied'; bot: string; attemptedSkill: string; reason: string; message: string; pos: [number, number] }
  | { type: 'skill_projectile'; bot: string; skillId: string; startPos: [number, number]; endPos: [number, number]; hitTarget?: string }
  | { type: 'skill_explosion'; pos: [number, number]; radius: number; skillId: string; hits: string[] }
  | { type: 'skill_bolt'; bot: string; skillId: string; startPos: [number, number]; endPos: [number, number]; hitTarget?: string }
  | { type: 'skill_lightning'; bot: string; sourcePos: [number, number]; targetPos: [number, number]; target: string }
  | { type: 'skill_zone'; bot: string; skillId: string; pos: [number, number]; radius: number; duration: number }
  | { type: 'skill_buff'; bot: string; skillId: string; pos: [number, number]; duration?: number }
  | { type: 'skill_barrier'; bot: string; positions: [number, number][]; duration: number }
  | { type: 'skill_transform'; bot: string; skillId: string; pos: [number, number]; duration: number }
  | { type: 'skill_channel'; bot: string; skillId: string; pos: [number, number]; duration: number; radius: number }
  | { type: 'skill_dash'; bot: string; startPos: [number, number]; endPos: [number, number] }
  | { type: 'skill_teleport'; bot: string; fromPos: [number, number]; toPos: [number, number]; target: string; skillId?: string }
  | { type: 'skill_cone'; bot: string; skillId: string; cells: [number, number][]; hits: string[] }
  | { type: 'skill_damage'; attacker: string; target: string; amount: number; skillId: string; pos: [number, number] }
  // No-damage speed buff events (Round 2 only)
  | { type: 'no_damage_speed_buff_gained'; bot: string; pos: [number, number] }
  | { type: 'no_damage_speed_buff_lost'; bot: string; pos: [number, number] }
  // Spirit Bomb events (Round 3)
  | { type: 'spirit_bomb_charge'; bot: string; pos: [number, number]; centerPos: [number, number] }
  | { type: 'spirit_bomb_throw'; bot: string; startPos: [number, number]; targetPos: [number, number] }
  | { type: 'spirit_bomb_explode'; bot: string; centerPos: [number, number]; hits: string[]; damage: number };

// ── Exported frame / result types ───────────────────────────────
export interface BotFrame {
  id: string; x: number; y: number; health: number; shieldHp: number;
  color: [number, number, number]; alive: boolean;
  buffs: Record<string, number>; kills: number; stunned: boolean;
  xp: number; level: number; armor: number;
  // Skill system
  skillPoints: number;
  unlockedSkills: string[];
  skillCooldowns: Record<string, number>;
  phaseShift: boolean;
  ironGolem: boolean;
  stoneSkin: boolean;
  // No-damage speed buff (Round 2 only)
  hasNoDamageSpeedBuff: boolean;
  /** Practice relic (round 3): unlocks AETHER_BOLT_* actions. */
  hasAetherRelic?: boolean;
}

export interface GameFrame {
  turn: number;
  bots: BotFrame[];
  obstacles: Record<string, { type: string; hp: number; direction?: string }>;
  items: Record<string, { type: string }>;
  walls: [number, number][];
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  dangerZone: { cx: number; cy: number; safeRadius: number };
  pulse: { active: boolean; radius: number };
  events: GameEvent[];
  creepers: CreeperFrame[];
  ghasts: GhastFrame[];
  spiders: SpiderFrame[];
  bombs: BombFrame[];
  projectiles: ProjectileFrame[];
  phase?: 'spawn' | 'battle';
  tunnel?: { x: number; y: number };
  // Skill system persistent visuals
  burningGround: { pos: string; turnsLeft: number }[];
  stormZones: { cx: number; cy: number; radius: number; turnsLeft: number }[];
  tempWalls: [number, number][];
  // Live event state for accurate sound/rendering
  lavaEventActive?: boolean;
  // Hot zone (area with most enemy concentration)
  hotZone: { x: number; y: number; radius: number } | null;
  // Noise fields used for replay visuals and hidden bot hints
  noiseBeacons?: { x: number; y: number; strength: number; turnsLeft: number }[];
  // Spirit Bomb state (Round 3)
  spiritBomb?: {
    active: boolean;
    phase: 'charging' | 'throwing' | 'done';
    chargeProgress: number;   // 0..1
    centerX: number;
    centerY: number;
    owner: string;
  };
}

export interface BotResult {
  id: string; placement: number; health: number; kills: number;
  damage_dealt: number; pushes: number; items_collected: number;
  elimination_turn: number | null; survived_turns: number;
  color: [number, number, number];
  xp: number; level: number;
}

export interface GameResult {
  frames: GameFrame[];
  results: BotResult[];
  total_turns: number;
  eliminations: { turn: number; bot: string; cause: string }[];
  botErrors?: { bot: string; turn: number; message: string }[];
  liveEventDebug?: LiveEventDebug;
}

export interface LiveEventDebug {
  type: 'none' | 'pulse' | 'bomb' | 'lava';
  startTurn: number | null;
  endTurn: number | null;
  pulseBurstLimit: number;
  pulseBurstsTriggered: number;
  pulseBurstStartTurns: number[];
  bombSpawnLimit: number;
  bombSpawnsTriggered: number;
  bombSpawnTurns: number[];
  lavaActivatedTurn: number | null;
  lavaEndedTurn: number | null;
}

/**
 * Strip walls from all frames except the first one.
 * Walls are static and never change during a match — the renderer
 * already reads them only from frame[0].  This typically saves 50%+
 * of frame storage.
 */
export function compactFrames(frames: GameFrame[]): GameFrame[] {
  if (frames.length <= 1) return frames;
  return frames.map((f, i) => (i === 0 ? f : { ...f, walls: [] }));
}

export interface HeadlessGameConfig {
  spawnMode?: boolean;
  tunnelPos?: { x: number; y: number };
  maxTurns?: number;
  itemCount?: number;
  treasureCount?: number;
  expBottleCount?: number;
  creeperCount?: number;
  shrinkStart?: number;
  shrinkInterval?: number;
  noPulse?: boolean;
  allowSkillUnlock?: boolean;
  enabledEnemyTypes?: EnemyType[];
  lavaEventActive?: boolean;
  bombEventActive?: boolean;
  liveEventStartDelayTurns?: number;
  liveEventStartLatestTurn?: number;
  pulseBurstMinCount?: number;
  pulseBurstMaxCount?: number;
  maxBombSpawns?: number;
  bombSpawnIntervalTurns?: number;
  bombMaxActive?: number;
  lavaEventDurationTurns?: number;
  /** Vision radius for fog of war on enemy bots. Infinity = no fog. */
  visionRadius?: number;
  /** Round number (1, 2, or 3) for round-specific mechanics like no-damage speed buff */
  roundNumber?: 1 | 2 | 3;
  /** Playground-only: total chest tiles; exactly one holds the relic. */
  practiceChestCount?: number;
  /** Optional deterministic map layout (used by admin map editor). */
  fixedLayout?: FixedMapLayout;
}

export interface SpawnPhaseResult {
  frames: GameFrame[];
  botXP: number;
  botLevel: number;
  botHealth: number;
  botShieldHp: number;
  botBuffs: Record<string, number>;
  botArmorReduction: number;
  botPushDmgMult: number;
  exitTurn: number;
  spawnPoint?: { x: number; y: number };
}

export interface TournamentGameResult {
  mainFrames: GameFrame[];
  spawnFrames: Record<string, GameFrame[]>;
  results: BotResult[];
  total_turns: number;
  eliminations: { turn: number; bot: string; cause: string }[];
  liveEventDebug?: LiveEventDebug;
}

// ── Bot wrapper ─────────────────────────────────────────────────
class BotWrapper {
  id: string;
  x = 0; y = 0;
  health = START_HP;
  alive = true;
  color: [number, number, number];
  brain: any;

  kills = 0;
  damage_dealt = 0;
  pushes = 0;
  items_collected = 0;
  placement: number | null = null;
  elimination_turn: number | null = null;

  buffs: Record<string, number> = {};
  shieldHp = 0;
  stunned = false;
  tookLavaDamage = false;
  lastDamagedBy: string | null = null;

  // XP & Level system
  xp = 0;
  level = 1;
  armorReduction = 0;   // percentage of incoming damage absorbed (0.0 – 0.45)
  pushDmgMult = 1.0;
  lastLevelUpBonus = '';  // tracks what bonus was given on last level-up

  // Skill system
  skillPoints = 0;
  unlockedSkills = new Set<string>();
  skillCooldowns: Record<string, number> = {};
  phaseShiftTurns = 0;
  ironGolemTurns = 0;
  stoneSkinTurns = 0;
  shadowStrikeChannelTurns = 0;
  shadowVeilTurns = 0;
  
  // Poison status effect
  poison: PoisonEffect | null = null;

  // No-damage speed buff (Round 2 only)
  noDamageTimer = 0;              // turns since last damage taken
  hasNoDamageSpeedBuff = false;   // whether the buff is currently active
  tookDamageThisTurn = false;
  noDamageSpeedBuffRemovedThisTurn = false;

  /** Practice round 3: unlocks AETHER_BOLT_* after the relic chest */
  hasAetherRelic = false;
  aetherBoltCooldown = 0;

  constructor(id: string, brain: any, color: [number, number, number]) {
    this.id = id;
    this.brain = brain;
    this.color = color;
  }

  /** Add XP, applying xp_boost multiplier if active. Returns actual XP added. */
  addXP(amount: number): number {
    if (!this.alive) return 0;
    const mult = this.buffs.xp_boost && this.buffs.xp_boost > 0 ? XP_BOTTLE_MULTIPLIER : 1.0;
    const actual = Math.round(amount * mult);
    this.xp += actual;
    this.checkLevelUp();
    return actual;
  }

  /** Check and apply level-ups based on current XP */
  private checkLevelUp(): boolean {
    let leveled = false;
    for (let i = XP_LEVELS.length - 1; i >= 0; i--) {
      if (this.xp >= XP_LEVELS[i].xpRequired && this.level < XP_LEVELS[i].level) {
        this.level = XP_LEVELS[i].level;
        // Grant skill point(s)
        this.skillPoints += SKILL_POINTS_PER_LEVEL;
        // Always apply armor & push damage
        this.armorReduction = XP_LEVELS[i].armorBonus;
        this.pushDmgMult = 1.0 + XP_LEVELS[i].damageBonus;

        // Health-based branching:
        if (this.health < START_HP) {
          // Not at full HP -> heal +20 HP (capped at START_HP)
          const heal = Math.min(20, START_HP - this.health);
          this.health += heal;
          this.lastLevelUpBonus = `+${heal} HP`;
        } else {
          // At full HP → grant alternative advantages instead
          // Cycle through bonuses based on level for variety
          const altBonuses = [
            () => { this.shieldHp = Math.min(50, this.shieldHp + 20); this.buffs.shield = BUFF_DURATION; return '+20 Shield'; },
            () => { this.buffs.damage = Math.max(this.buffs.damage ?? 0, BUFF_DURATION); return 'Damage Buff'; },
            () => { this.buffs.speed = Math.max(this.buffs.speed ?? 0, BUFF_DURATION); return 'Speed Buff'; },
            () => { this.shieldHp = Math.min(50, this.shieldHp + 25); this.buffs.shield = BUFF_DURATION; return '+25 Shield'; },
            () => { this.buffs.damage = Math.max(this.buffs.damage ?? 0, BUFF_DURATION + 6); return 'Extended Damage Buff'; },
          ];
          const pick = altBonuses[(this.level - 1) % altBonuses.length];
          this.lastLevelUpBonus = pick();
        }

        leveled = true;
        break;
      }
    }
    return leveled;
  }

  /** Returns true if a level-up just happened (call after addXP) */
  didLevelUp(prevLevel: number): boolean {
    return this.level > prevLevel;
  }

  tickBuffs() {
    for (const key of Object.keys(this.buffs)) {
      // Managed by no-damage mechanic; removed explicitly on damage.
      if (key === 'no_damage_speed') continue;
      this.buffs[key]--;
      if (this.buffs[key] <= 0) {
        // Clear shield when shield buff expires
        if (key === 'shield') this.shieldHp = 0;
        delete this.buffs[key];
      }
    }
  }

  tickSkillCooldowns() {
    for (const id of Object.keys(this.skillCooldowns)) {
      this.skillCooldowns[id]--;
      if (this.skillCooldowns[id] <= 0) delete this.skillCooldowns[id];
    }
  }

  tickSkillEffects() {
    if (this.stoneSkinTurns > 0) this.stoneSkinTurns--;
    if (this.phaseShiftTurns > 0) this.phaseShiftTurns--;
    if (this.shadowVeilTurns > 0) this.shadowVeilTurns--;
    if (this.ironGolemTurns > 0) {
      this.ironGolemTurns--;
      if (this.ironGolemTurns === 0) {
        // Revert push damage to level-based value
        const base = getLevelBonuses(this.level);
        this.pushDmgMult = base.pushDmgMult;
      }
    }
  }

  applyDamage(amount: number): number {
    const originalAmount = amount;
    // Phase Shift = invulnerable
    if (this.phaseShiftTurns > 0) {
      return 0;
    }
    // Shadow Veil (after Shadow Strike teleport) = invulnerable
    if (this.shadowVeilTurns > 0) {
      return 0;
    }
    // Apply armor reduction from level
    if (this.armorReduction > 0) {
      amount = Math.max(1, Math.round(amount * (1 - this.armorReduction)));
    }
    // Stone Skin = additional 40% DR
    if (this.stoneSkinTurns > 0) {
      amount = Math.max(1, Math.round(amount * 0.6));
    }
    const tookDamageFromSource = amount > 0;
    if (this.shieldHp > 0) {
      const absorbed = Math.min(this.shieldHp, amount);
      this.shieldHp -= absorbed;
      amount -= absorbed;
    }
    const healthBefore = this.health;
    this.health -= amount;
    if (this.health <= 0) { this.health = 0; this.alive = false; }
    
    // Reset no-damage speed buff on any actual damage taken
    if (tookDamageFromSource) {
      this.tookDamageThisTurn = true;
      this.noDamageTimer = 0;
      if (this.hasNoDamageSpeedBuff || this.buffs.no_damage_speed) {
        this.hasNoDamageSpeedBuff = false;
        this.noDamageSpeedBuffRemovedThisTurn = true;
        delete this.buffs.no_damage_speed;
      }
    }

    return amount;
  }

  frame(): BotFrame {
    return {
      id: this.id, x: this.x, y: this.y,
      health: this.health, shieldHp: this.shieldHp,
      color: this.color, alive: this.alive,
      buffs: { ...this.buffs }, kills: this.kills,
      stunned: this.stunned,
      xp: this.xp, level: this.level, armor: this.armorReduction,
      skillPoints: this.skillPoints,
      unlockedSkills: [...this.unlockedSkills],
      skillCooldowns: { ...this.skillCooldowns },
      phaseShift: this.phaseShiftTurns > 0,
      ironGolem: this.ironGolemTurns > 0,
      stoneSkin: this.stoneSkinTurns > 0,
      hasNoDamageSpeedBuff: this.hasNoDamageSpeedBuff,
      hasAetherRelic: this.hasAetherRelic,
    };
  }
}

// ── Random helpers ──────────────────────────────────────────────
function randInt(min: number, max: number) { return Math.floor(Math.random() * (max - min + 1)) + min; }
function pick<T>(arr: T[]): T { return arr[Math.floor(Math.random() * arr.length)]; }
function shuffled<T>(arr: T[]): T[] { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = randInt(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function dist(x1: number, y1: number, x2: number, y2: number) { return Math.sqrt((x1 - x2) ** 2 + (y1 - y2) ** 2); }

// ── Load bot from user JS code ──────────────────────────────────
export function loadBotFromCode(code: string, botId: string): any {
  const wrapped = `${code}\nreturn new Bot("${botId.replace(/"/g, '\\"')}");`;
  try {
    const factory = new Function(wrapped);
    return factory();
  } catch (e: any) {
    throw new Error(`Failed to load bot "${botId}": ${e.message}`);
  }
}

// ── Default opponent bots ───────────────────────────────────────
const DEFAULT_BOT_CODES: Record<string, string> = {
  Aggressive: `
class Bot {
  constructor(id) { this.botId = id; }
  takeTurn(gs) {
    const me = gs.myBot;
    if (gs.otherBots.length === 0) return "STAY";
    let closest = gs.otherBots[0], bd = Infinity;
    for (const b of gs.otherBots) {
      const d = Math.abs(b.position[0]-me.position[0])+Math.abs(b.position[1]-me.position[1]);
      if (d < bd) { bd = d; closest = b; }
    }
    const dx = closest.position[0]-me.position[0], dy = closest.position[1]-me.position[1];
    if (bd === 1) {
      if (dx===1) return "PUSH_RIGHT"; if (dx===-1) return "PUSH_LEFT";
      if (dy===1) return "PUSH_DOWN"; if (dy===-1) return "PUSH_UP";
    }
    if (Math.abs(dx) >= Math.abs(dy)) return dx>0?"MOVE_RIGHT":"MOVE_LEFT";
    return dy>0?"MOVE_DOWN":"MOVE_UP";
  }
}`,
  Defensive: `
class Bot {
  constructor(id) { this.botId = id; }
  takeTurn(gs) {
    const me = gs.myBot, b = gs.arenaBounds;
    const cx = Math.floor((b.minX+b.maxX)/2), cy = Math.floor((b.minY+b.maxY)/2);
    const dx = cx-me.position[0], dy = cy-me.position[1];
    for (const ob of gs.otherBots) {
      const d = Math.abs(ob.position[0]-me.position[0])+Math.abs(ob.position[1]-me.position[1]);
      if (d === 1) {
        const odx = ob.position[0]-me.position[0], ody = ob.position[1]-me.position[1];
        if (odx===1) return "PUSH_RIGHT"; if (odx===-1) return "PUSH_LEFT";
        if (ody===1) return "PUSH_DOWN"; return "PUSH_UP";
      }
    }
    if (Math.abs(dx)>2 || Math.abs(dy)>2) {
      if (Math.abs(dx)>=Math.abs(dy)) return dx>0?"MOVE_RIGHT":"MOVE_LEFT";
      return dy>0?"MOVE_DOWN":"MOVE_UP";
    }
    return "STAY";
  }
}`,
  Random: `
class Bot {
  constructor(id) { this.botId = id; }
  takeTurn(gs) {
    const actions = ["MOVE_UP","MOVE_DOWN","MOVE_LEFT","MOVE_RIGHT","STAY"];
    return actions[Math.floor(Math.random()*actions.length)];
  }
}`,
  Survivor: `
class Bot {
  constructor(id) { this.botId = id; }
  takeTurn(gs) {
    const me = gs.myBot;
    for (const item of Object.entries(gs.items)) {
      const [key, val] = item;
      if (val.type === "health" && me.health < 60) {
        const [ix,iy] = key.split(",").map(Number);
        const dx = ix-me.position[0], dy = iy-me.position[1];
        if (Math.abs(dx)>=Math.abs(dy)) return dx>0?"MOVE_RIGHT":"MOVE_LEFT";
        return dy>0?"MOVE_DOWN":"MOVE_UP";
      }
    }
    for (const ob of gs.otherBots) {
      const d = Math.abs(ob.position[0]-me.position[0])+Math.abs(ob.position[1]-me.position[1]);
      if (d <= 2) {
        const dx = ob.position[0]-me.position[0], dy = ob.position[1]-me.position[1];
        if (dx>0) return "MOVE_LEFT"; if (dx<0) return "MOVE_RIGHT";
        if (dy>0) return "MOVE_UP"; return "MOVE_DOWN";
      }
    }
    return "STAY";
  }
}`,
};

// ── Main Game Engine ────────────────────────────────────────────
export class HeadlessGame {
  private bots: BotWrapper[] = [];
  private walls = new Set<string>();
  private obstacles = new Map<string, Obstacle>();
  private items = new Map<string, Item>();
  private bounds = { minX: 0, maxX: GRID_W - 1, minY: 0, maxY: GRID_H - 1 };
  private turn = 0;
  private botsAlive = 0;
  private frames: GameFrame[] = [];
  private eliminations: { turn: number; bot: string; cause: string }[] = [];
  private events: GameEvent[] = [];
  private pulseActive = false;
  private pulseRadius = 0;
  private creepers: Creeper[] = [];
  private ghasts: Ghast[] = [];
  private spiders: Spider[] = [];
  private bombs: Bomb[] = [];
  private projectiles: Projectile[] = [];
  private nextGhastId = 1;
  private nextSpiderId = 1;
  private nextBombId = 1;
  private nextProjectileId = 1;
  private enemySpawnTimer = 0;
  private nextCreeperId = 1;

  public lavaEventActive = false;
  public tntEventActive = false;

  // ── Pulse burst state ──
  private pulseWaveCount = 0;
  private pulseBetweenTimer = 0;
  private pulseCooldownTimer = 0;
  private pulseBurstsTriggered = 0;
  private pulseBurstLimit = Number.MAX_SAFE_INTEGER;
  private pulseBurstStartTurns: number[] = [];
  private pulsePhase: 'waiting' | 'wave' | 'between' | 'cooldown' = 'waiting';
  private pulseInitialDelay = PULSE_INTERVAL;
  private liveEventType: 'none' | 'pulse' | 'bomb' | 'lava' = 'none';
  private scheduledLiveEventStartTurn = 0;
  private scheduledLiveEventEndTurn: number | null = null;
  private nextBombSpawnTurn: number | null = null;
  private bombSpawnTurns: number[] = [];

  private bombSpawnsTriggered = 0;
  private lastBombExplodeTurn: number | null = null;
  private blessedBombSpawnIndices = new Set<number>();  // Random spawn slots that will be blessed this round
  private lavaEventConsumed = false;
  private lavaEventTurnsLeft = 0;
  private lavaActivatedTurn: number | null = null;
  private lavaEndedTurn: number | null = null;

  // ── Spawn mode state ──
  private cfg: Omit<Required<HeadlessGameConfig>, 'fixedLayout'> & { fixedLayout?: FixedMapLayout };
  private tunnelPos: { x: number; y: number } | null = null;
  private botExitedTunnel = false;
  private botErrors: { bot: string; turn: number; message: string }[] = [];

  // ── Skill system persistent state ──
  private burningGround = new Map<string, { turnsLeft: number; owner: string }>();
  private stormZones: StormZoneState[] = [];
  private tempWalls = new Map<string, { turnsLeft: number; owner: string }>();
  private noiseBeacons: NoiseBeacon[] = [];

  // ── Hot Zone state ──
  private hotZone: { x: number; y: number; radius: number } | null = null;
  private dangerSafeRadius = Number.POSITIVE_INFINITY;

  // ── Spirit Bomb state (Round 3) ──
  private spiritBombPhase: 'inactive' | 'charging' | 'throwing' | 'done' = 'inactive';
  private spiritBombTurnsLeft = 0;
  private spiritBombOwner: string | null = null;

  constructor(config?: Partial<HeadlessGameConfig>) {
    this.cfg = {
      spawnMode: false,
      tunnelPos: undefined as any,
      maxTurns: MAX_TURNS,
      itemCount: 15,
      treasureCount: 3,
      expBottleCount: 2,
      creeperCount: CREEPER_INITIAL_COUNT,
      shrinkStart: SHRINK_START,
      shrinkInterval: SHRINK_INTERVAL,
      noPulse: false,
      allowSkillUnlock: true,
      enabledEnemyTypes: ['creeper', 'ghast', 'spider'],
      lavaEventActive: false,
      bombEventActive: false,
      liveEventStartDelayTurns: 0,
      liveEventStartLatestTurn: 60,
      pulseBurstMinCount: 999999,
      pulseBurstMaxCount: 999999,
      maxBombSpawns: 999999,
      bombSpawnIntervalTurns: BOMB_SPAWN_INTERVAL,
      bombMaxActive: BOMB_MAX_ACTIVE,
      lavaEventDurationTurns: 0,
      visionRadius: Infinity,
      roundNumber: 1,
      practiceChestCount: 0,
      ...config,
    };

    if (!this.cfg.enabledEnemyTypes.length) {
      this.cfg.enabledEnemyTypes = ['creeper', 'ghast', 'spider'];
    }

    this.lavaEventActive = this.cfg.lavaEventActive;
    this.tntEventActive = this.cfg.bombEventActive;
    
    debugLog(`🎮 GAME INIT: bombEventActive=${this.cfg.bombEventActive}, tntEventActive=${this.tntEventActive}`);

    if (this.cfg.bombEventActive) this.liveEventType = 'bomb';
    else if (this.cfg.lavaEventActive) this.liveEventType = 'lava';
    else if (this.cfg.noPulse) this.liveEventType = 'none';
    else this.liveEventType = 'pulse';

    const startMinTurn = Math.max(0, this.cfg.liveEventStartDelayTurns);
    let startMaxTurn = this.cfg.liveEventStartLatestTurn ?? (startMinTurn + 60);
    startMaxTurn = Math.max(startMinTurn, startMaxTurn);

    if (this.liveEventType === 'lava' && this.cfg.lavaEventDurationTurns > 0) {
      const latestForFullLavaWindow = Math.max(startMinTurn, this.cfg.maxTurns - this.cfg.lavaEventDurationTurns);
      startMaxTurn = Math.min(startMaxTurn, latestForFullLavaWindow);
    }

    if (this.liveEventType === 'bomb' && this.cfg.maxBombSpawns > 0) {
      const requiredBombWindow =
        Math.max(0, this.cfg.maxBombSpawns - 1) * this.cfg.bombSpawnIntervalTurns + BOMB_FUSE_TURNS;
      const latestForBombWindow = Math.max(startMinTurn, this.cfg.maxTurns - requiredBombWindow);
      startMaxTurn = Math.min(startMaxTurn, latestForBombWindow);

      const blessedCount = Math.min(BLESSED_BOMB_COUNT, this.cfg.maxBombSpawns);
      while (this.blessedBombSpawnIndices.size < blessedCount) {
        this.blessedBombSpawnIndices.add(randInt(0, this.cfg.maxBombSpawns - 1));
      }
    }

    this.scheduledLiveEventStartTurn = randInt(startMinTurn, startMaxTurn);
    
    debugLog(`🎮 LIVE EVENT: type=${this.liveEventType}, startTurn=${this.scheduledLiveEventStartTurn}, maxBombSpawns=${this.cfg.maxBombSpawns}`);

    const pulseMin = Math.max(1, this.cfg.pulseBurstMinCount);
    const pulseMax = Math.max(pulseMin, this.cfg.pulseBurstMaxCount);
    this.pulseBurstLimit = this.cfg.noPulse ? 0 : randInt(pulseMin, pulseMax);
    this.pulseInitialDelay = Math.max(PULSE_INTERVAL, this.scheduledLiveEventStartTurn);

    this.nextBombSpawnTurn = this.scheduledLiveEventStartTurn;

    if (this.cfg.lavaEventDurationTurns > 0) {
      this.lavaEventActive = false;
      this.lavaEventTurnsLeft = this.cfg.lavaEventDurationTurns;
      this.scheduledLiveEventEndTurn = this.scheduledLiveEventStartTurn + this.cfg.lavaEventDurationTurns;
    }

    if (this.cfg.spawnMode && this.cfg.tunnelPos) {
      this.tunnelPos = this.cfg.tunnelPos;
    }
    if (this.cfg.fixedLayout) {
      this.applyFixedLayout(this.cfg.fixedLayout);
    } else {
      this.generateWalls();
      this.generateObstacles();
      this.spawnItems(this.cfg.itemCount);
      this.spawnTreasures(this.cfg.treasureCount);
      this.spawnExpBottles(this.cfg.expBottleCount);
      if (this.isEnemyTypeEnabled('creeper')) this.spawnCreepers(this.cfg.creeperCount);
      if (this.isEnemyTypeEnabled('ghast')) this.spawnGhasts(GHAST_INITIAL_COUNT);
      if (this.isEnemyTypeEnabled('spider')) this.spawnSpiders(SPIDER_INITIAL_COUNT);
      const chestN = this.cfg.practiceChestCount ?? 0;
      if (chestN > 0) this.spawnPracticeChests(chestN);
    }
  }

  // ── Map generation ────────────────────────────────────────────
  private key(x: number, y: number) { return `${x},${y}`; }

  private isEnemyTypeEnabled(type: EnemyType): boolean {
    return this.cfg.enabledEnemyTypes.includes(type);
  }

  private generateWalls() {
    for (let x = 0; x < GRID_W; x++) { this.walls.add(this.key(x, 0)); this.walls.add(this.key(x, GRID_H - 1)); }
    for (let y = 0; y < GRID_H; y++) {
      this.walls.add(this.key(0, y));
      // In spawn mode, leave a 3-cell gap at the tunnel on the right wall
      if (this.tunnelPos && y >= this.tunnelPos.y - 1 && y <= this.tunnelPos.y + 1) {
        // Don't add right wall here — tunnel opening
      } else {
        this.walls.add(this.key(GRID_W - 1, y));
      }
    }
    // inner walls
    for (let i = 0; i < 30; i++) {
      const sx = randInt(5, GRID_W - 6), sy = randInt(5, GRID_H - 6);
      const horiz = Math.random() < 0.5;
      const len = randInt(3, 7);
      for (let j = 0; j < len; j++) {
        const wx = horiz ? sx + j : sx;
        const wy = horiz ? sy : sy + j;
        if (wx > 0 && wx < GRID_W - 1 && wy > 0 && wy < GRID_H - 1) {
          this.walls.add(this.key(wx, wy));
        }
      }
    }
  }

  private generateObstacles() {
    const types: ObstacleType[] = ['rock', 'pit', 'ramp', 'mud', 'ice'];
    // Generate obstacle ZONES — clusters of 3–7 cells of the same type
    const zoneCount = randInt(8, 12);
    for (let z = 0; z < zoneCount; z++) {
      const t = pick(types);
      const clusterSize = randInt(3, 7);
      // Pick a seed position well inside the grid
      let sx: number, sy: number;
      do { sx = randInt(4, GRID_W - 5); sy = randInt(4, GRID_H - 5); }
      while (this.walls.has(this.key(sx, sy)) || this.obstacles.has(this.key(sx, sy)));
      // Grow cluster organically from seed
      const cluster: [number, number][] = [[sx, sy]];
      const used = new Set<string>([this.key(sx, sy)]);
      for (let c = 1; c < clusterSize; c++) {
        // Pick a random neighbor of a random existing cluster cell
        const base = pick(cluster);
        const neighbors = shuffled([
          [base[0] + 1, base[1]], [base[0] - 1, base[1]],
          [base[0], base[1] + 1], [base[0], base[1] - 1],
        ] as [number, number][]);
        let placed = false;
        for (const [nx, ny] of neighbors) {
          const nk = this.key(nx, ny);
          if (nx < 3 || nx > GRID_W - 4 || ny < 3 || ny > GRID_H - 4) continue;
          if (this.walls.has(nk) || this.obstacles.has(nk) || used.has(nk)) continue;
          cluster.push([nx, ny]);
          used.add(nk);
          placed = true;
          break;
        }
        if (!placed) break;
      }
      // Place all cells of this cluster
      const dir = pick<Dir>(['UP', 'DOWN', 'LEFT', 'RIGHT']);
      for (const [cx, cy] of cluster) {
        const obs: Obstacle = { type: t, hp: t === 'rock' ? randInt(30, 60) : 0 };
        if (t === 'ramp') obs.direction = dir; // same direction for whole cluster
        this.obstacles.set(this.key(cx, cy), obs);
      }
    }
    // Add a few scattered single obstacles for variety
    for (let i = 0; i < 8; i++) {
      let x: number, y: number;
      do { x = randInt(3, GRID_W - 4); y = randInt(3, GRID_H - 4); }
      while (this.walls.has(this.key(x, y)) || this.obstacles.has(this.key(x, y)));
      const t = pick(types);
      const obs: Obstacle = { type: t, hp: t === 'rock' ? randInt(30, 60) : 0 };
      if (t === 'ramp') obs.direction = pick<Dir>(['UP', 'DOWN', 'LEFT', 'RIGHT']);
      this.obstacles.set(this.key(x, y), obs);
    }
  }

  private spawnItems(count: number) {
    const types: ItemType[] = ['speed', 'damage', 'health', 'health', 'shield', 'shield', 'magnet'];
    for (let i = 0; i < count; i++) {
      const preferDanger = Math.random() < this.currentDangerItemSpawnBias();
      const pos = this.findItemSpawnCell(preferDanger);
      if (!pos) continue;
      this.items.set(this.key(pos[0], pos[1]), { type: pick(types) });
    }
  }

  private spawnTreasures(count: number) {
    for (let i = 0; i < count; i++) {
      const preferDanger = Math.random() < this.currentDangerItemSpawnBias();
      const pos = this.findItemSpawnCell(preferDanger);
      if (!pos) continue;
      this.items.set(this.key(pos[0], pos[1]), { type: 'treasure' });
    }
  }

  private spawnExpBottles(count: number) {
    for (let i = 0; i < count; i++) {
      const preferDanger = Math.random() < this.currentDangerItemSpawnBias();
      const pos = this.findItemSpawnCell(preferDanger);
      if (!pos) continue;
      this.items.set(this.key(pos[0], pos[1]), { type: 'exp_bottle' });
    }
  }

  private canSpawnItemAt(x: number, y: number): boolean {
    const k = this.key(x, y);
    return !this.walls.has(k) && !this.obstacles.has(k) && !this.items.has(k);
  }

  private isInDangerCircle(x: number, y: number): boolean {
    const { x: centerX, y: centerY } = this.getDangerZoneCenter();
    const radius = this.getDangerSafeRadius();
    const dx = x - centerX;
    const dy = y - centerY;
    const dist = Math.sqrt(dx * dx + dy * dy);
    return dist > radius;
  }

  private getDangerZoneCenter(): { x: number; y: number } {
    // Keep center stable so danger never appears to "move" like a drifting donut.
    if (this.cfg.spawnMode && this.tunnelPos) {
      return { x: this.tunnelPos.x, y: this.tunnelPos.y };
    }
    return { x: (GRID_W - 1) / 2, y: (GRID_H - 1) / 2 };
  }

  private getDangerSafeRadius(): number {
    const side = this.bounds.maxX - this.bounds.minX + 1;
    const currentRadius = side / 2;
    if (currentRadius < this.dangerSafeRadius) {
      this.dangerSafeRadius = currentRadius;
    }
    return this.dangerSafeRadius;
  }

  private currentDangerItemSpawnBias(): number {
    const side = this.bounds.maxX - this.bounds.minX + 1;
    const shrinkProgress = Math.max(0, Math.min(1, (GRID_W - side) / (GRID_W - ITEM_MIN_SAFE_SIDE)));
    const startBoost = this.turn >= this.cfg.shrinkStart ? 0.1 : 0;
    return Math.max(
      ITEM_DANGER_BASE_BIAS,
      Math.min(ITEM_DANGER_MAX_BIAS, ITEM_DANGER_BASE_BIAS + shrinkProgress * 0.6 + startBoost),
    );
  }

  private findItemSpawnCell(preferDanger: boolean): [number, number] | null {
    for (let attempts = 0; attempts < 260; attempts++) {
      const x = randInt(2, GRID_W - 3);
      const y = randInt(2, GRID_H - 3);
      if (!this.canSpawnItemAt(x, y)) continue;

      const inDanger = this.isInDangerCircle(x, y);
      if (preferDanger && !inDanger) continue;

      // Keep center spawns possible but noticeably rarer when targeting safe area.
      if (!preferDanger && inDanger && Math.random() < 0.8) continue;

      return [x, y];
    }
    return null;
  }

  private canPlaceChestCell(x: number, y: number): boolean {
    const k = this.key(x, y);
    if (this.walls.has(k) || this.obstacles.has(k) || this.items.has(k)) return false;
    if (this.bots.some(b => b.alive && b.x === x && b.y === y)) return false;
    if (this.creepers.some(c => c.alive && c.x === x && c.y === y)) return false;
    if (this.ghasts.some(g => g.alive && g.x === x && g.y === y)) return false;
    if (this.spiders.some(s => s.alive && s.x === x && s.y === y)) return false;
    return true;
  }

  /** Several chests; exactly one holds the relic (playground round 3). */
  private spawnPracticeChests(totalChests: number) {
    if (totalChests <= 0) return;
    const placed: [number, number][] = [];
    let guard = 0;
    while (placed.length < totalChests && guard < 12000) {
      guard++;
      const x = randInt(8, GRID_W - 9);
      const y = randInt(8, GRID_H - 9);
      if (!this.canPlaceChestCell(x, y)) continue;
      if (placed.some(([px, py]) => px === x && py === y)) continue;
      placed.push([x, y]);
    }
    if (placed.length === 0) return;
    const relicIdx = randInt(0, placed.length - 1);
    for (let i = 0; i < placed.length; i++) {
      const [x, y] = placed[i];
      this.items.set(this.key(x, y), { type: i === relicIdx ? 'chest' : 'chest_empty' });
    }
  }

  private applyFixedLayout(layout: FixedMapLayout) {
    const clampedBounds = {
      minX: Math.max(1, Math.min(layout.bounds.minX, GRID_W - 2)),
      maxX: Math.max(1, Math.min(layout.bounds.maxX, GRID_W - 2)),
      minY: Math.max(1, Math.min(layout.bounds.minY, GRID_H - 2)),
      maxY: Math.max(1, Math.min(layout.bounds.maxY, GRID_H - 2)),
    };
    this.bounds = {
      minX: Math.min(clampedBounds.minX, clampedBounds.maxX),
      maxX: Math.max(clampedBounds.minX, clampedBounds.maxX),
      minY: Math.min(clampedBounds.minY, clampedBounds.maxY),
      maxY: Math.max(clampedBounds.minY, clampedBounds.maxY),
    };

    this.walls.clear();
    this.obstacles.clear();
    this.items.clear();
    this.creepers = [];
    this.ghasts = [];
    this.spiders = [];

    for (const [x, y] of layout.walls) {
      if (x < 0 || x >= GRID_W || y < 0 || y >= GRID_H) continue;
      this.walls.add(this.key(x, y));
    }

    // Ensure hard border walls always exist for safe movement bounds.
    for (let x = 0; x < GRID_W; x++) {
      this.walls.add(this.key(x, 0));
      this.walls.add(this.key(x, GRID_H - 1));
    }
    for (let y = 0; y < GRID_H; y++) {
      this.walls.add(this.key(0, y));
      this.walls.add(this.key(GRID_W - 1, y));
    }

    for (const obs of layout.obstacles) {
      if (obs.x < 0 || obs.x >= GRID_W || obs.y < 0 || obs.y >= GRID_H) continue;
      const k = this.key(obs.x, obs.y);
      if (this.walls.has(k)) continue;
      this.obstacles.set(k, {
        type: obs.type,
        hp: obs.type === 'rock' ? Math.max(1, Math.round(obs.hp ?? 40)) : 0,
        ...(obs.type === 'ramp' && obs.direction ? { direction: obs.direction } : {}),
      });
    }

    for (const item of layout.items) {
      if (item.x < 0 || item.x >= GRID_W || item.y < 0 || item.y >= GRID_H) continue;
      const k = this.key(item.x, item.y);
      if (this.walls.has(k) || this.obstacles.has(k)) continue;
      this.items.set(k, { type: item.type });
    }

    if (this.cfg.spawnMode && (layout.tunnelPos || (layout.spawnPoints && layout.spawnPoints.length > 0))) {
      const source = layout.tunnelPos ?? layout.spawnPoints![0];
      this.tunnelPos = {
        x: Math.max(1, Math.min(source.x, GRID_W - 2)),
        y: Math.max(1, Math.min(source.y, GRID_H - 2)),
      };
    }

    const occupied = new Set<string>();
    const markStatic = (x: number, y: number) => occupied.add(this.key(x, y));
    this.walls.forEach((_, k) => occupied.add(k));
    this.obstacles.forEach((_, k) => occupied.add(k));

    if (this.isEnemyTypeEnabled('creeper')) {
      for (const c of layout.creepers) {
        const x = Math.round(c.x);
        const y = Math.round(c.y);
        const k = this.key(x, y);
        if (x < 1 || x >= GRID_W - 1 || y < 1 || y >= GRID_H - 1) continue;
        if (occupied.has(k)) continue;
        const waypoints = this.generatePatrolWaypoints(x, y);
        this.creepers.push({
          id: this.nextCreeperId++,
          x,
          y,
          hp: CREEPER_HP,
          alive: true,
          fuse: -1,
          targetBot: null,
          prevX: x,
          prevY: y,
          state: 'idle',
          spawnX: x,
          spawnY: y,
          patrolWaypoints: waypoints,
          patrolIndex: 0,
        });
        markStatic(x, y);
      }
    }

    if (this.isEnemyTypeEnabled('ghast')) {
      const dirs: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const g of layout.ghasts) {
        const x = Math.round(g.x);
        const y = Math.round(g.y);
        const k = this.key(x, y);
        if (x < 1 || x >= GRID_W - 1 || y < 1 || y >= GRID_H - 1) continue;
        if (occupied.has(k)) continue;
        this.ghasts.push({
          id: this.nextGhastId++,
          x,
          y,
          hp: GHAST_HP,
          maxHp: GHAST_HP,
          alive: true,
          targetBot: null,
          fireCooldown: 0,
          patrolDirection: dirs[randInt(0, dirs.length - 1)],
          moveTimer: 0,
          facing: 1,
        });
        markStatic(x, y);
      }
    }

    if (this.isEnemyTypeEnabled('spider')) {
      const dirs: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const s of layout.spiders) {
        const x = Math.round(s.x);
        const y = Math.round(s.y);
        const k = this.key(x, y);
        if (x < 1 || x >= GRID_W - 1 || y < 1 || y >= GRID_H - 1) continue;
        if (occupied.has(k)) continue;
        this.spiders.push({
          id: this.nextSpiderId++,
          x,
          y,
          hp: SPIDER_HP,
          maxHp: SPIDER_HP,
          alive: true,
          targetBot: null,
          attackCooldown: 0,
          patrolDirection: dirs[randInt(0, dirs.length - 1)],
          moveTimer: 0,
        });
        markStatic(x, y);
      }
    }
  }

  private spawnCreepers(count: number) {
    for (let i = 0; i < count; i++) {
      let x: number, y: number;
      let attempts = 0;
      do {
        x = randInt(3, GRID_W - 4);
        y = randInt(3, GRID_H - 4);
        attempts++;
      } while (attempts < 200 && (
        this.walls.has(this.key(x, y)) ||
        this.obstacles.has(this.key(x, y)) ||
        this.bots.some(b => b.alive && b.x === x && b.y === y) ||
        this.creepers.some(c => c.alive && c.x === x && c.y === y)
      ));
      const waypoints = this.generatePatrolWaypoints(x, y);
      const creeper: Creeper = {
        id: this.nextCreeperId++,
        x, y,
        hp: CREEPER_HP,
        alive: true,
        fuse: -1,
        targetBot: null,
        prevX: x,
        prevY: y,
        state: 'idle',
        spawnX: x,
        spawnY: y,
        patrolWaypoints: waypoints,
        patrolIndex: 0,
      };
      this.creepers.push(creeper);
      this.events.push({ type: 'creeper_spawn', pos: [x, y], id: creeper.id });
    }
  }

  /** Generate 4 patrol waypoints in a diamond/square around the spawn point,
   *  skipping any that land on walls or obstacles. Returns at least 2 points. */
  private generatePatrolWaypoints(sx: number, sy: number): [number, number][] {
    const r = CREEPER_PATROL_RADIUS;
    // Diamond pattern: N, E, S, W offsets from spawn
    const offsets: [number, number][] = [
      [0, -r],   // north
      [r, 0],    // east
      [0, r],    // south
      [-r, 0],   // west
    ];
    const waypoints: [number, number][] = [];
    for (const [ox, oy] of offsets) {
      const wx = sx + ox;
      const wy = sy + oy;
      // Clamp to grid interior
      if (wx < 2 || wx > GRID_W - 3 || wy < 2 || wy > GRID_H - 3) continue;
      const k = this.key(wx, wy);
      if (this.walls.has(k) || this.obstacles.has(k)) continue;
      waypoints.push([wx, wy]);
    }
    // Always include the spawn as a return point so the loop closes
    waypoints.push([sx, sy]);
    return waypoints;
  }

  /** Take one greedy step from a creeper toward (tx, ty), avoiding walls/obstacles/other creepers.
   *  Returns [nx, ny] or null if blocked. */
  private patrolStep(creeper: Creeper, tx: number, ty: number): [number, number] | null {
    const dx = Math.sign(tx - creeper.x);
    const dy = Math.sign(ty - creeper.y);
    // Try primary axis first (the one with larger distance), then secondary
    const candidates: [number, number][] = [];
    if (Math.abs(tx - creeper.x) >= Math.abs(ty - creeper.y)) {
      if (dx !== 0) candidates.push([creeper.x + dx, creeper.y]);
      if (dy !== 0) candidates.push([creeper.x, creeper.y + dy]);
    } else {
      if (dy !== 0) candidates.push([creeper.x, creeper.y + dy]);
      if (dx !== 0) candidates.push([creeper.x + dx, creeper.y]);
    }
    for (const [nx, ny] of candidates) {
      const nk = this.key(nx, ny);
      if (this.walls.has(nk)) continue;
      if (this.obstacles.has(nk)) continue;
      if (this.creepers.some(c => c.alive && c.id !== creeper.id && c.x === nx && c.y === ny)) continue;
      return [nx, ny];
    }
    return null;
  }

  // ━━━ Ghast Spawn Methods ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  
  private spawnGhasts(count: number) {
    for (let i = 0; i < count; i++) {
      let x: number, y: number;
      let attempts = 0;
      do {
        x = randInt(3, GRID_W - 4);
        y = randInt(3, GRID_H - 4);
        attempts++;
      } while (attempts < 200 && (
        this.walls.has(this.key(x, y)) ||
        this.obstacles.has(this.key(x, y)) ||
        this.bots.some(b => b.alive && b.x === x && b.y === y) ||
        this.creepers.some(c => c.alive && c.x === x && c.y === y) ||
        this.ghasts.some(g => g.alive && g.x === x && g.y === y)
      ));
      
      if (attempts >= 200) continue; // Skip if no valid position found
      
      const dirs: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      const ghast: Ghast = {
        id: this.nextGhastId++,
        x, y,
        hp: GHAST_HP,
        maxHp: GHAST_HP,
        alive: true,
        targetBot: null,
        fireCooldown: 0,
        patrolDirection: dirs[randInt(0, dirs.length - 1)],
        moveTimer: 0,
        facing: 1,
      };
      this.ghasts.push(ghast);
      this.events.push({ type: 'enemy_spawn', enemyType: 'ghast', pos: [x, y], id: ghast.id });
    }
  }

  // ━━━ Spider Spawn Methods ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  
  private spawnSpiders(count: number) {
    for (let i = 0; i < count; i++) {
      let x: number, y: number;
      let attempts = 0;
      do {
        x = randInt(3, GRID_W - 4);
        y = randInt(3, GRID_H - 4);
        attempts++;
      } while (attempts < 200 && (
        this.walls.has(this.key(x, y)) ||
        this.obstacles.has(this.key(x, y)) ||
        this.bots.some(b => b.alive && b.x === x && b.y === y) ||
        this.creepers.some(c => c.alive && c.x === x && c.y === y) ||
        this.ghasts.some(g => g.alive && g.x === x && g.y === y) ||
        this.spiders.some(sp => sp.alive && sp.x === x && sp.y === y)
      ));
      
      if (attempts >= 200) continue;
      
      const dirs: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      const spider: Spider = {
        id: this.nextSpiderId++,
        x, y,
        hp: SPIDER_HP,
        maxHp: SPIDER_HP,
        alive: true,
        targetBot: null,
        attackCooldown: 0,
        patrolDirection: dirs[randInt(0, dirs.length - 1)],
        moveTimer: 0,
      };
      this.spiders.push(spider);
      this.events.push({ type: 'enemy_spawn', enemyType: 'spider', pos: [x, y], id: spider.id });
    }
  }

  private findSpawn(): [number, number] {
    for (let attempt = 0; attempt < 500; attempt++) {
      const x = randInt(3, GRID_W - 4);
      const y = randInt(3, GRID_H - 4);
      const k = this.key(x, y);
      const tooCloseToBot = this.bots.some((b) => {
        const dx = b.x - x;
        const dy = b.y - y;
        return (dx * dx + dy * dy) < (BOT_SPAWN_MIN_RADIUS * BOT_SPAWN_MIN_RADIUS);
      });
      if (!this.walls.has(k) && !this.obstacles.has(k) &&
          !this.bots.some(b => b.x === x && b.y === y) &&
          !tooCloseToBot) {
        return [x, y];
      }
    }
    return [Math.floor(GRID_W / 2), Math.floor(GRID_H / 2)];
  }

  // ── Add bots ──────────────────────────────────────────────────
  addBotFromCode(code: string, botId: string, spawnPosition?: { x: number; y: number }) {
    const brain = loadBotFromCode(code, botId);
    const color = BOT_COLORS[this.bots.length % BOT_COLORS.length];
    const bot = new BotWrapper(botId, brain, color);
    if (spawnPosition) {
      bot.x = spawnPosition.x;
      bot.y = spawnPosition.y;
    } else {
      [bot.x, bot.y] = this.findSpawn();
    }
    this.bots.push(bot);
  }

  addDefaultBots(count = 4, options?: { includeAggressive?: boolean; spawnPositions?: { x: number; y: number }[] }) {
    const includeAggressive = options?.includeAggressive ?? true;
    const spawnPositions = options?.spawnPositions ?? [];
    const names = Object.keys(DEFAULT_BOT_CODES).filter((name) => includeAggressive || name !== 'Aggressive');
    for (let i = 0; i < Math.min(count, names.length); i++) {
      this.addBotFromCode(DEFAULT_BOT_CODES[names[i]], names[i], spawnPositions[i]);
    }
  }

  /** Add a bot with pre-existing state from spawn phase */
  addBotFromCodeWithState(code: string, botId: string, state: {
    xp: number; level: number; health: number; shieldHp: number;
    buffs: Record<string, number>; armorReduction: number; pushDmgMult: number;
  }, spawnPosition?: { x: number; y: number }) {
    const brain = loadBotFromCode(code, botId);
    const color = BOT_COLORS[this.bots.length % BOT_COLORS.length];
    const bot = new BotWrapper(botId, brain, color);
    if (spawnPosition) {
      bot.x = spawnPosition.x;
      bot.y = spawnPosition.y;
    } else {
      [bot.x, bot.y] = this.findSpawn();
    }
    bot.xp = state.xp;
    bot.level = state.level;
    bot.health = state.health;
    bot.shieldHp = state.shieldHp;
    bot.buffs = { ...state.buffs };
    bot.armorReduction = state.armorReduction;
    bot.pushDmgMult = state.pushDmgMult;
    this.bots.push(bot);
  }

  /** Get the first bot's current state (used after spawn phase) */
  getBotState(): SpawnPhaseResult | null {
    const bot = this.bots[0];
    if (!bot) return null;
    return {
      frames: this.frames,
      botXP: bot.xp,
      botLevel: bot.level,
      botHealth: bot.health,
      botShieldHp: bot.shieldHp,
      botBuffs: { ...bot.buffs },
      botArmorReduction: bot.armorReduction,
      botPushDmgMult: bot.pushDmgMult,
      exitTurn: this.turn,
    };
  }

  // ── Build game state for a specific bot ───────────────────────
  private gameStateFor(bot: BotWrapper) {
    const obsObj: Record<string, any> = {};
    this.obstacles.forEach((v, k) => {
      obsObj[k] = { type: v.type, hp: v.hp, ...(v.direction ? { direction: v.direction } : {}) };
    });
    const itemsObj: Record<string, any> = {};
    this.items.forEach((v, k) => {
      const [ix, iy] = k.split(',').map(Number);
      const inDanger = ix < this.bounds.minX || ix > this.bounds.maxX ||
                       iy < this.bounds.minY || iy > this.bounds.maxY;
      itemsObj[k] = { type: v.type, inDangerZone: inDanger };
    });

    // Build skill state for the bot
    const skillsObj: Record<string, { cooldown: number; ready: boolean }> = {};
    for (const id of bot.unlockedSkills) {
      skillsObj[id] = {
        cooldown: bot.skillCooldowns[id] ?? 0,
        ready: (bot.skillCooldowns[id] ?? 0) === 0,
      };
    }

    // unlockSkill closure — captured by the bot's takeTurn call
    const self = this;
    let gameStateRef: any = null;
    const setUnlockError = (message: string) => {
      if (gameStateRef?.myBot) {
        gameStateRef.myBot.lastUnlockError = message;
      }
    };
    const unlockSkill = (skillIdOrName: string): boolean => {
      if (!self.cfg.allowSkillUnlock) {
        const message = 'Skill unlocking is disabled in this round.';
        setUnlockError(message);
        self.events.push({
          type: 'skill_unlock_denied',
          bot: bot.id,
          attemptedSkill: String(skillIdOrName),
          reason: 'unlock_disabled',
          message,
          pos: [bot.x, bot.y],
        });
        return false;
      }
      const resolvedSkillId = resolveSkillId(skillIdOrName);
      if (!resolvedSkillId) {
        const message = `Unknown skill "${skillIdOrName}". Use gameState.skillNameToId["Skill Name"] or a canonical skill id.`;
        setUnlockError(message);
        self.events.push({
          type: 'skill_unlock_denied',
          bot: bot.id,
          attemptedSkill: String(skillIdOrName),
          reason: 'unknown_skill',
          message,
          pos: [bot.x, bot.y],
        });
        return false;
      }

      const denyReason = getUnlockDenyReason(resolvedSkillId, bot.unlockedSkills, bot.skillPoints, bot.level);
      if (!denyReason && canUnlock(resolvedSkillId, bot.unlockedSkills, bot.skillPoints, bot.level)) {
        const skill = SKILL_MAP[resolvedSkillId];
        bot.unlockedSkills.add(resolvedSkillId);
        bot.skillPoints -= skill.cost;
        setUnlockError('');
        self.events.push({ type: 'skill_unlock', bot: bot.id, skillId: resolvedSkillId, pos: [bot.x, bot.y] });
        // Update the skills object so subsequent reads in the same turn see it
        skillsObj[resolvedSkillId] = { cooldown: 0, ready: true };
        return true;
      }

      const attemptedSkill = SKILL_MAP[resolvedSkillId];
      const sameTierSkillId = Array.from(bot.unlockedSkills).find((id) => SKILL_MAP[id]?.tier === attemptedSkill?.tier);
      const sameTierSkillName = sameTierSkillId ? SKILL_MAP[sameTierSkillId]?.name ?? sameTierSkillId : null;
      const tier = attemptedSkill?.tier ?? '?';
      const messageByReason: Record<string, string> = {
        already_unlocked: `${attemptedSkill?.name ?? resolvedSkillId} is already unlocked.`,
        tier_locked: `Only one skill per tier is allowed. Tier ${tier} already has ${sameTierSkillName ?? 'an unlocked skill'}.`,
        level_too_low: `Level too low for ${attemptedSkill?.name ?? resolvedSkillId}. Requires level ${tier}.`,
        missing_prerequisite: `${attemptedSkill?.name ?? resolvedSkillId} needs a prerequisite from tier ${Math.max(1, Number(tier) - 1)}.`,
        not_enough_points: `Not enough skill points for ${attemptedSkill?.name ?? resolvedSkillId}.`,
      };
      const reason = denyReason ?? 'unlock_failed';
      const message = messageByReason[reason] ?? `Cannot unlock ${attemptedSkill?.name ?? resolvedSkillId}.`;
      setUnlockError(message);
      self.events.push({
        type: 'skill_unlock_denied',
        bot: bot.id,
        attemptedSkill: resolvedSkillId,
        reason,
        message,
        pos: [bot.x, bot.y],
      });
      return false;
    };

    const gameState = {
      turn: this.turn,
      arenaSize: [GRID_W, GRID_H],
      arenaBounds: { minX: this.bounds.minX, maxX: this.bounds.maxX, minY: this.bounds.minY, maxY: this.bounds.maxY },
      walls: [...this.walls].map(k => k.split(',').map(Number) as [number, number]),
      obstacles: obsObj,
      items: itemsObj,
      pulse: { active: this.pulseActive, radius: this.pulseRadius, speed: PULSE_SPEED, damage: PULSE_BASE_DMG },
      phase: this.cfg.spawnMode ? 'spawn' as const : 'battle' as const,
      tunnel: this.cfg.spawnMode && this.tunnelPos ? { x: this.tunnelPos.x, y: this.tunnelPos.y } : undefined,
      skillTree: this.cfg.allowSkillUnlock ? SKILL_TREE_CLIENT : [],
      skillNameToId: this.cfg.allowSkillUnlock ? SKILL_NAME_TO_ID : {},
      unlockSkill,
      visionRadius: this.cfg.visionRadius === Infinity ? null : this.cfg.visionRadius,
      myBot: {
        id: bot.id,
        position: [bot.x, bot.y],
        health: Math.round(bot.health),
        buffs: { ...bot.buffs },
        shieldHp: Math.round(bot.shieldHp),
        stunned: bot.stunned,
        itemsCollected: bot.items_collected,
        xp: bot.xp,
        level: bot.level,
        armor: bot.armorReduction,
        skillPoints: bot.skillPoints,
        skills: skillsObj,
        lastUnlockError: '',
        hasAetherRelic: bot.hasAetherRelic,
        signal: this.getNoiseSignal(bot),
      },
      otherBots: this.bots
        .filter(b => {
          if (!b.alive || b.id === bot.id) return false;
          // Fog of war: only show bots within vision radius
          if (this.cfg.visionRadius !== Infinity) {
            const dx = b.x - bot.x;
            const dy = b.y - bot.y;
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist > this.cfg.visionRadius!) return false;
          }
          return true;
        })
        .map(b => ({
          id: b.id,
          position: [b.x, b.y],
          health: Math.round(b.health),
          buffs: { ...b.buffs },
          shieldHp: Math.round(b.shieldHp),
        })),
      creepers: (this.cfg.enabledEnemyTypes?.includes('creeper')) 
        ? this.creepers.filter(c => c.alive).map(c => ({ id: c.id, position: [c.x, c.y], hp: c.hp, fuse: c.fuse }))
        : [],
      ghasts: (this.cfg.enabledEnemyTypes?.includes('ghast'))
        ? this.ghasts.filter(g => g.alive).map(g => ({ id: g.id, position: [g.x, g.y], hp: g.hp, maxHp: g.maxHp, facing: g.facing }))
        : [],
      spiders: (this.cfg.enabledEnemyTypes?.includes('spider'))
        ? this.spiders.filter(sp => sp.alive).map(sp => ({ id: sp.id, position: [sp.x, sp.y], hp: sp.hp, maxHp: sp.maxHp }))
        : [],
      projectiles: this.projectiles.map(p => ({
        id: p.id,
        position: [Math.floor(p.x), Math.floor(p.y)],
      })),
      hotZone: this.hotZone ? { x: this.hotZone.x, y: this.hotZone.y, radius: this.hotZone.radius } : null,
      noiseBeacons: this.noiseBeacons.map(n => ({ x: n.x, y: n.y, strength: n.strength, turnsLeft: n.turnsLeft })),
    };
    gameStateRef = gameState;
    return gameState;
  }

  public getBots() { return this.bots; }

  // ── Core turn logic ───────────────────────────────────────────
  public tick() {
    this.processTurn();
    this.frames.push(this.captureFrame());
    return this.frames[this.frames.length - 1];
  }

  public processTurn() {
    this.turn++;
    this.events = [];

    // Tick buffs (but do NOT clear stun yet — stunned bots skip their turn)
    for (const bot of this.bots) {
      if (!bot.alive) continue;
      bot.tookLavaDamage = false;
      bot.tookDamageThisTurn = false;
      bot.noDamageSpeedBuffRemovedThisTurn = false;
      bot.tickBuffs();
      bot.tickSkillCooldowns();
      bot.tickSkillEffects();
      if (bot.aetherBoltCooldown > 0) bot.aetherBoltCooldown--;
      // Magnet buff: pull nearest item each turn
      if (bot.buffs.magnet && bot.buffs.magnet > 0) {
        this.magnetPullTick(bot);
      }
    }
    this.tickNoiseBeacons();
    const channelResolvedThisTurn = new Set<string>();
    for (const bot of this.bots) {
      if (!bot.alive || bot.shadowStrikeChannelTurns <= 0) continue;
      bot.shadowStrikeChannelTurns--;
      if (bot.shadowStrikeChannelTurns === 0) {
        this.resolveShadowStrike(bot);
        channelResolvedThisTurn.add(bot.id);
      }
    }

    // Collect actions — stunned bots forced to STAY
    const actions = new Map<string, string>();
    for (const bot of this.bots) {
      if (!bot.alive) continue;
      
      if (bot.shadowStrikeChannelTurns > 0 || channelResolvedThisTurn.has(bot.id)) {
        actions.set(bot.id, 'STAY');
        continue;
      }
      if (bot.stunned) {
        actions.set(bot.id, 'STAY');
        bot.stunned = false; // clear stun AFTER forcing STAY
        continue;
      }
      try {
        const gs = this.gameStateFor(bot);
        let action = bot.brain.takeTurn(gs);

        // Validate action
        const isBaseAction = VALID_ACTIONS.includes(action as Action);
        const isSkillAction = ALL_SKILL_ACTIONS.has(action);
        const isAetherBoltAction = AETHER_BOLT_ACTION_SET.has(action);

        if (!isBaseAction && !isSkillAction && !isAetherBoltAction) {
          this.botErrors.push({ bot: bot.id, turn: this.turn, message: `Invalid action returned: "${action}". Defaulting to STAY.` });
          action = 'STAY';
        }

        if (isAetherBoltAction) {
          if (!bot.hasAetherRelic) {
            this.botErrors.push({ bot: bot.id, turn: this.turn, message: `That action requires the relic. Defaulting to STAY.` });
            action = 'STAY';
          } else if (bot.aetherBoltCooldown > 0) {
            this.botErrors.push({ bot: bot.id, turn: this.turn, message: `That ability is on cooldown (${bot.aetherBoltCooldown}). Defaulting to STAY.` });
            action = 'STAY';
          }
        }

        // Validate skill action usability
        if (isSkillAction) {
          const parsed = parseSkillAction(action);
          if (!parsed) {
            action = 'STAY';
          } else if (!bot.unlockedSkills.has(parsed.skill.id)) {
            this.botErrors.push({ bot: bot.id, turn: this.turn, message: `Skill "${parsed.skill.name}" not unlocked. Defaulting to STAY.` });
            action = 'STAY';
          } else if ((bot.skillCooldowns[parsed.skill.id] ?? 0) > 0) {
            this.botErrors.push({ bot: bot.id, turn: this.turn, message: `Skill "${parsed.skill.name}" on cooldown (${bot.skillCooldowns[parsed.skill.id]} turns). Defaulting to STAY.` });
            action = 'STAY';
          } else if (bot.phaseShiftTurns > 0 && parsed.skill.branch !== 'shadow' && parsed.skill.id !== 'dash') {
            this.botErrors.push({ bot: bot.id, turn: this.turn, message: `Cannot use offensive skill during Phase Shift. Defaulting to STAY.` });
            action = 'STAY';
          }
        }

        actions.set(bot.id, action);
      } catch (e: any) {
        this.botErrors.push({ bot: bot.id, turn: this.turn, message: e.message || String(e) });
        actions.set(bot.id, 'STAY');
      }
    }

    // Process actions in random order
    const order = shuffled(this.bots.filter(b => b.alive));
    for (const bot of order) {
      if (!bot.alive) continue;
      const action = actions.get(bot.id) ?? 'STAY';

      if (action.startsWith('MOVE_')) {
        const dir = action.replace('MOVE_', '') as Dir;
        this.moveBot(bot, dir);
      } else if (action.startsWith('PUSH_')) {
        const dir = action.replace('PUSH_', '') as Dir;
        if (bot.phaseShiftTurns > 0) {
          // Can't attack during phase shift — treat as STAY
        } else {
          this.pushBot(bot, dir);
        }
      } else if (AETHER_BOLT_ACTION_SET.has(action)) {
        const dir = action.replace('AETHER_BOLT_', '') as Dir;
        this.fireAetherRelicBolt(bot, dir);
      } else if (ALL_SKILL_ACTIONS.has(action)) {
        this.processSkillAction(bot, action);
      }
    }

    // Process burning ground damage
    this.processBurningGround();
    // Process storm zone damage
    this.processStormZones();
    // Tick temporary walls
    this.tickTempWalls();

    // Pulse — burst mechanic: 2 waves then random cooldown, repeat
    if (!this.cfg.noPulse) {
      switch (this.pulsePhase) {
        case 'waiting':
          if (this.pulseBurstsTriggered < this.pulseBurstLimit && this.turn >= this.pulseInitialDelay) {
            this.pulsePhase = 'wave';
            this.pulseActive = true;
            this.pulseRadius = 0;
            this.pulseBurstStartTurns.push(this.turn);
          }
          break;
        case 'wave':
          this.pulseRadius += PULSE_SPEED;
          this.applyPulse();
          if (this.pulseRadius > Math.max(GRID_W, GRID_H)) {
            this.pulseActive = false;
            this.pulseRadius = 0;
            this.pulseWaveCount++;
            if (this.pulseWaveCount >= 2) {
              // Burst complete — enter random cooldown
              this.pulseWaveCount = 0;
              this.pulseBurstsTriggered++;
              if (this.pulseBurstsTriggered >= this.pulseBurstLimit) {
                this.pulsePhase = 'waiting';
              } else {
                this.pulseCooldownTimer = randInt(40, 100);
                this.pulsePhase = 'cooldown';
              }
            } else {
              // Small gap between waves in burst
              this.pulseBetweenTimer = 5;
              this.pulsePhase = 'between';
            }
          }
          break;
        case 'between':
          this.pulseBetweenTimer--;
          if (this.pulseBetweenTimer <= 0) {
            this.pulsePhase = 'wave';
            this.pulseActive = true;
            this.pulseRadius = 0;
          }
          break;
        case 'cooldown':
          this.pulseCooldownTimer--;
          if (this.pulseCooldownTimer <= 0) {
            this.pulsePhase = 'wave';
            this.pulseActive = true;
            this.pulseRadius = 0;
            this.pulseBurstStartTurns.push(this.turn);
          }
          break;
      }
    }

    if (
      this.cfg.lavaEventDurationTurns > 0 &&
      this.cfg.lavaEventActive &&
      !this.lavaEventConsumed &&
      !this.lavaEventActive &&
      this.turn >= this.scheduledLiveEventStartTurn
    ) {
      this.lavaEventActive = true;
      this.lavaEventTurnsLeft = this.cfg.lavaEventDurationTurns;
      this.lavaEventConsumed = true;
      this.lavaActivatedTurn = this.turn;
    }

    if (
      this.cfg.lavaEventDurationTurns > 0 &&
      this.lavaEventActive
    ) {
      this.lavaEventTurnsLeft--;
      if (this.lavaEventTurnsLeft <= 0) {
        this.lavaEventActive = false;
        this.lavaEndedTurn = this.turn;
      }
    }

    // Shrink
    if (this.turn >= this.cfg.shrinkStart && (this.turn - this.cfg.shrinkStart) % this.cfg.shrinkInterval === 0) {
      if (this.cfg.spawnMode && this.tunnelPos) {
        // In spawn mode, shrink TOWARD the tunnel position
        const tx = this.tunnelPos.x, ty = this.tunnelPos.y;
        if (this.bounds.minX < tx - 2) this.bounds.minX++;
        if (this.bounds.maxX > tx + 2) this.bounds.maxX--;
        if (this.bounds.minY < ty - 2) this.bounds.minY++;
        if (this.bounds.maxY > ty + 2) this.bounds.maxY--;
      } else {
        // Normal shrink toward center
        if (this.bounds.minX < Math.floor(GRID_W / 2) - 2) this.bounds.minX++;
        if (this.bounds.maxX > Math.floor(GRID_W / 2) + 2) this.bounds.maxX--;
        if (this.bounds.minY < Math.floor(GRID_H / 2) - 2) this.bounds.minY++;
        if (this.bounds.maxY > Math.floor(GRID_H / 2) + 2) this.bounds.maxY--;
      }
    }

    // Continuous lava damage: pits and floor-is-lava tiles both deal damage each turn
    // Uses unified helper for consistent damage logic
    for (const bot of this.bots) {
      if (!bot.alive || bot.tookLavaDamage) continue;
      
      const onPit = this.isOnPitObstacle(bot.x, bot.y);
      const onLavaTile = this.isOnLavaTile(bot.x, bot.y);
      
      if (onPit || onLavaTile) {
        // Apply unified lava damage (same for both pit and floor-is-lava)
        const damage = LAVA_DMG;
        const attacker = onPit ? 'pit' : 'floor_is_lava';
        
        bot.applyDamage(damage);
        bot.tookLavaDamage = true;
        this.events.push({ type: 'damage', attacker, target: bot.id, amount: damage, pos: [bot.x, bot.y] });
        if (!bot.alive) this.eliminate(bot, attacker);
      }
    }

    if (this.tntEventActive && this.turn >= this.scheduledLiveEventStartTurn) {
      if (this.turn === this.scheduledLiveEventStartTurn) {
        debugLog(`🎆 TNT EVENT STARTED at turn ${this.turn}`);
      }
      this.processBombEvent();
    } else {
      // Even if TNT event is not active, process any existing bombs (e.g., manually spawned for testing)
      this.processBombFuseAndExplosions();
    }

    // Zone damage (Circular)
    const { x: centerX, y: centerY } = this.getDangerZoneCenter();
    // Monotonic safe radius: once danger covers an area, it never reverts.
    const radius = this.getDangerSafeRadius();

    for (const bot of this.bots) {
      if (!bot.alive) continue;
      // Safety: No zone damage until shrinking actually begins
      if (this.turn < this.cfg.shrinkStart) continue;

      const dx = bot.x - centerX;
      const dy = bot.y - centerY;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist > radius) {
        bot.applyDamage(ZONE_DMG);
        this.events.push({ type: 'zone_damage', bot: bot.id, amount: ZONE_DMG });
        if (!bot.alive) this.eliminate(bot, 'zone');
      }
    }

    // Process creepers (move, fuse, explode)
    if (this.isEnemyTypeEnabled('creeper')) {
      this.processCreepers();
    }

    // Auto-fire relic bolts at nearby ghasts (after bot actions, before ghasts act)
    this.processAetherRelicAutoFire();

    // Process enemies (ghasts, spiders, projectiles)
    if (this.isEnemyTypeEnabled('ghast')) {
      this.processGhasts();
    }
    if (this.isEnemyTypeEnabled('spider')) {
      this.processSpiders();
    }
    this.updateProjectiles();
    this.processPoisonEffects();

    // Enemy respawn logic
    this.enemySpawnTimer++;
    if (this.enemySpawnTimer >= GHAST_RESPAWN_INTERVAL) {
      this.enemySpawnTimer = 0;
      const ghastCount = this.ghasts.filter(g => g.alive).length;
      const spiderCount = this.spiders.filter(sp => sp.alive).length;
      
      if (this.isEnemyTypeEnabled('ghast') && ghastCount < GHAST_MAX_COUNT) {
        this.spawnGhasts(1);
      }
      if (this.isEnemyTypeEnabled('spider') && spiderCount < SPIDER_MAX_COUNT) {
        this.spawnSpiders(1);
      }
    }

    // Spawn items less frequently; as arena shrinks, spawn bias shifts toward the danger ring.
    if (this.turn % ITEM_SPAWN_INTERVAL === 0) this.spawnItems(ITEM_SPAWN_BATCH);

    // Spawn treasure boxes periodically
    if (this.turn % TREASURE_SPAWN_INTERVAL === 0) this.spawnTreasures(1);

    // Spawn exp bottles periodically
    if (this.turn % EXP_BOTTLE_SPAWN_INTERVAL === 0) this.spawnExpBottles(1);

    // Creepers do NOT respawn — they only exist from the start of the match

    // Survival XP
    if (this.turn % XP_SURVIVAL_INTERVAL === 0) {
      for (const bot of this.bots) {
        if (!bot.alive) continue;
        const prevLevel = bot.level;
        const survXP = bot.addXP(XP_SURVIVAL_AMOUNT);
        if (survXP > 0) {
          this.events.push({ type: 'xp_gain', bot: bot.id, amount: survXP, source: 'survival', pos: [bot.x, bot.y] });
        }
        if (bot.didLevelUp(prevLevel)) {
          this.events.push({ type: 'level_up', bot: bot.id, newLevel: bot.level, bonus: bot.lastLevelUpBonus, pos: [bot.x, bot.y] });
        }
      }
    }

    // Build noise beacons from this turn's combat/hazard events across all rounds.
    this.syncNoiseFromEvents();

    // Calculate hot zone (area with highest enemy concentration)
    this.updateHotZone();

    // Process no-damage speed buff (Round 2 only)
    this.processNoDamageSpeedBuff();

    // Process Spirit Bomb (Round 3)
    this.processSpiritBomb();
  }

  // ── No-Damage Speed Buff (Round 2 Only) ─────────────────────────
  private processNoDamageSpeedBuff() {
    // Only active in Round 2
    if (this.cfg.roundNumber !== 2) return;
    if (this.cfg.spawnMode) return;

    for (const bot of this.bots) {
      if (!bot.alive) continue;

      if (!bot.hasNoDamageSpeedBuff && bot.buffs.no_damage_speed) {
        delete bot.buffs.no_damage_speed;
      }

      if (bot.noDamageSpeedBuffRemovedThisTurn) {
        this.events.push({ type: 'no_damage_speed_buff_lost', bot: bot.id, pos: [bot.x, bot.y] });
      }

      // Increment no-damage timer for bots that didn't take damage
      // (noDamageTimer is reset to 0 in applyDamage when damage is taken)
      if (!bot.hasNoDamageSpeedBuff && !bot.tookDamageThisTurn) {
        bot.noDamageTimer++;

        // Check if threshold reached
        if (bot.noDamageTimer >= NO_DAMAGE_SPEED_BUFF_THRESHOLD_TURNS) {
          bot.hasNoDamageSpeedBuff = true;
          bot.buffs.no_damage_speed = 9999;  // Indefinite until damage taken
          this.events.push({ type: 'no_damage_speed_buff_gained', bot: bot.id, pos: [bot.x, bot.y] });
        }
      }
    }
  }

  // ── Spirit Bomb (Round 3) ─────────────────────────────────────
  private processSpiritBomb() {
    if (this.spiritBombPhase === 'inactive' || this.spiritBombPhase === 'done') return;

    this.spiritBombTurnsLeft--;

    if (this.spiritBombTurnsLeft <= 0) {
      if (this.spiritBombPhase === 'charging') {
        // Switch to throwing phase
        this.spiritBombPhase = 'throwing';
        this.spiritBombTurnsLeft = SPIRIT_BOMB_THROW_TURNS;
        
        const centerX = Math.floor(GRID_W * 0.15); // Top Left
        const topY = 0;
        const targetX = Math.floor(GRID_W * 0.75);
        const targetY = Math.floor(GRID_H / 2);

        this.events.push({
          type: 'spirit_bomb_throw',
          bot: this.spiritBombOwner ?? '',
          startPos: [centerX, topY],
          targetPos: [targetX, targetY],
        });
      } else if (this.spiritBombPhase === 'throwing') {
        // Explode
        this.spiritBombPhase = 'done';

        const midX = Math.floor(GRID_W / 2);
        const targetX = Math.floor(GRID_W * 0.75);
        const targetY = Math.floor(GRID_H / 2);
        const ownerId = this.spiritBombOwner;
        const ownerBot = ownerId ? this.bots.find((b) => b.id === ownerId && b.alive) ?? null : null;
        const hits: string[] = [];
        let maxDamageApplied = 0;

        const awardSpiritBombNpcXP = (amount: number, source: string, pos: [number, number]) => {
          if (!ownerBot) return;
          const prevLevel = ownerBot.level;
          const gained = ownerBot.addXP(amount);
          if (gained > 0) {
            this.events.push({ type: 'xp_gain', bot: ownerBot.id, amount: gained, source, pos });
          }
          if (ownerBot.didLevelUp(prevLevel)) {
            this.events.push({ type: 'level_up', bot: ownerBot.id, newLevel: ownerBot.level, bonus: ownerBot.lastLevelUpBonus, pos });
          }
        };

        for (const bot of this.bots) {
          if (!bot.alive) continue;
          // Owner is immune to their own Spirit Bomb.
          if (ownerId && bot.id === ownerId) continue;
          // Right half: x >= midX
          if (bot.x >= midX) {
            const currentHp = bot.health;
            const newHp = Math.max(0, Math.floor(currentHp * (1 - SPIRIT_BOMB_HEALTH_FRACTION)));
            bot.health = newHp;
            if (newHp <= 0) {
              bot.health = 0;
              bot.alive = false;
            }

            bot.tookDamageThisTurn = true;
            bot.noDamageTimer = 0;
            if (bot.hasNoDamageSpeedBuff || bot.buffs.no_damage_speed) {
              bot.hasNoDamageSpeedBuff = false;
              bot.noDamageSpeedBuffRemovedThisTurn = true;
              delete bot.buffs.no_damage_speed;
            }

            const actual = Math.max(0, currentHp - newHp);
            if (actual > 0) {
              maxDamageApplied = Math.max(maxDamageApplied, actual);
              hits.push(bot.id);
              this.events.push({
                type: 'damage',
                attacker: this.spiritBombOwner ?? 'spirit_bomb',
                target: bot.id,
                amount: actual,
                pos: [bot.x, bot.y],
              });
              if (!bot.alive) {
                this.eliminate(bot, this.spiritBombOwner ?? 'spirit_bomb');
              }
            }
          }
        }

        // Also damage NPCs on the right half
        for (const ghast of this.ghasts) {
          if (!ghast.alive || ghast.x < midX) continue;
          ghast.hp = 0;
          ghast.alive = false;
          this.events.push({
            type: 'enemy_killed',
            enemyType: 'ghast',
            pos: [ghast.x, ghast.y],
            id: ghast.id,
            killer: ownerId ?? 'spirit_bomb',
          });
          awardSpiritBombNpcXP(GHAST_KILL_XP, 'spirit_bomb_ghast_kill', [ghast.x, ghast.y]);
        }
        for (const creeper of this.creepers) {
          if (!creeper.alive || creeper.x < midX) continue;
          creeper.hp = 0;
          creeper.alive = false;
          this.events.push({
            type: 'creeper_killed',
            pos: [creeper.x, creeper.y],
            id: creeper.id,
            killer: ownerId ?? 'spirit_bomb',
          });
          awardSpiritBombNpcXP(CREEPER_KILL_XP, 'spirit_bomb_creeper_kill', [creeper.x, creeper.y]);
        }
        for (const spider of this.spiders) {
          if (!spider.alive || spider.x < midX) continue;
          spider.hp = 0;
          spider.alive = false;
          this.events.push({
            type: 'enemy_killed',
            enemyType: 'spider',
            pos: [spider.x, spider.y],
            id: spider.id,
            killer: ownerId ?? 'spirit_bomb',
          });
          if (ownerBot && ownerBot.poison && ownerBot.poison.sourceId === `spider_${spider.id}`) {
            ownerBot.poison = null;
          }
          awardSpiritBombNpcXP(SPIDER_KILL_XP, 'spirit_bomb_spider_kill', [spider.x, spider.y]);
        }

        this.events.push({
          type: 'spirit_bomb_explode',
          bot: this.spiritBombOwner ?? '',
          centerPos: [targetX, targetY],
          hits,
          damage: maxDamageApplied,
        });
      }
    }
  }

  // ── Hot Zone Calculation ─────────────────────────────────────
  private tickNoiseBeacons() {
    for (const beacon of this.noiseBeacons) {
      beacon.turnsLeft--;
    }
    this.noiseBeacons = this.noiseBeacons.filter(beacon => beacon.turnsLeft > 0 && beacon.strength > 0);
  }

  private registerNoise(pos: [number, number], strength: number) {
    const x = pos[0];
    const y = pos[1];
    const clampedStrength = Math.max(1, Math.round(strength));
    const ttl = Math.min(8, 3 + Math.ceil(clampedStrength / 4));
    const existing = this.noiseBeacons.find(beacon => beacon.x === x && beacon.y === y);
    if (existing) {
      existing.strength = Math.max(existing.strength, clampedStrength);
      existing.turnsLeft = Math.max(existing.turnsLeft, ttl);
      return;
    }

    this.noiseBeacons.push({ x, y, strength: clampedStrength, turnsLeft: ttl });

    if (this.noiseBeacons.length > 24) {
      this.noiseBeacons.sort((a, b) => (b.strength * b.turnsLeft) - (a.strength * a.turnsLeft));
      this.noiseBeacons = this.noiseBeacons.slice(0, 24);
    }
  }

  private getNoiseSignal(bot: BotWrapper): { direction: [number, number]; strength: number } | null {
    let bestBeacon: NoiseBeacon | null = null;
    let bestScore = 0;

    for (const beacon of this.noiseBeacons) {
      if (beacon.turnsLeft <= 0) continue;
      const dx = beacon.x - bot.x;
      const dy = beacon.y - bot.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > 18) continue;
      const score = (beacon.strength * (beacon.turnsLeft / Math.max(1, Math.min(8, 3 + Math.ceil(beacon.strength / 4))))) / (1 + dist);
      if (score > bestScore) {
        bestScore = score;
        bestBeacon = beacon;
      }
    }

    if (!bestBeacon || bestScore <= 0) return null;

    const dx = bestBeacon.x - bot.x;
    const dy = bestBeacon.y - bot.y;
    const dist = Math.sqrt(dx * dx + dy * dy) || 1;

    return {
      direction: [Math.round((dx / dist) * 100) / 100, Math.round((dy / dist) * 100) / 100],
      strength: Math.min(1, Math.round(bestScore * 100) / 100),
    };
  }

  private syncNoiseFromEvents() {
    for (const evt of this.events) {
      if (evt.type === 'damage' && evt.pos) {
        this.registerNoise(evt.pos, Math.max(1, evt.amount));
        const attacker = this.bots.find(b => b.id === evt.attacker);
        if (attacker) {
          this.registerNoise([attacker.x, attacker.y], Math.max(1, Math.round(evt.amount * 0.6)));
        }
        continue;
      }

      if (evt.type === 'skill_damage' && evt.pos) {
        this.registerNoise(evt.pos, Math.max(1, evt.amount));
        const attacker = this.bots.find(b => b.id === evt.attacker);
        if (attacker) {
          this.registerNoise([attacker.x, attacker.y], Math.max(1, Math.round(evt.amount * 0.6)));
        }
        continue;
      }

      if (evt.type === 'zone_damage') {
        const bot = this.bots.find(b => b.id === evt.bot && b.alive);
        if (bot) this.registerNoise([bot.x, bot.y], Math.max(1, evt.amount));
        continue;
      }

      if (evt.type === 'pulse_damage') {
        const bot = this.bots.find(b => b.id === evt.bot && b.alive);
        if (bot) this.registerNoise([bot.x, bot.y], Math.max(1, evt.amount));
      }
    }
  }

  private updateHotZone() {
    // Collect all entities (bots + NPCs)
    const entities: Array<{ x: number; y: number }> = [];
    
    // Add alive bots
    for (const bot of this.bots) {
      if (bot.alive) entities.push({ x: bot.x, y: bot.y });
    }
    
    // Add alive creepers
    for (const creeper of this.creepers) {
      if (creeper.alive) entities.push({ x: creeper.x, y: creeper.y });
    }
    
    // Add alive ghasts
    for (const ghast of this.ghasts) {
      if (ghast.alive) entities.push({ x: ghast.x, y: ghast.y });
    }
    
    // Add alive spiders
    for (const spider of this.spiders) {
      if (spider.alive) entities.push({ x: spider.x, y: spider.y });
    }

    // Not enough entities to form a hot zone
    if (entities.length < HOT_ZONE_MIN_ENTITIES) {
      this.hotZone = null;
      return;
    }

    // Find the point with the highest density of entities within HOT_ZONE_RADIUS
    let maxDensity = 0;
    let hotCenter: { x: number; y: number } | null = null;

    // Sample grid points (optimization: check every entity position + grid sample points)
    const samplePoints = [...entities];
    
    // Add additional grid samples in safe zone bounds
    const step = 5; // Sample every 5 cells
    for (let x = this.bounds.minX; x <= this.bounds.maxX; x += step) {
      for (let y = this.bounds.minY; y <= this.bounds.maxY; y += step) {
        samplePoints.push({ x, y });
      }
    }

    for (const point of samplePoints) {
      let density = 0;
      for (const entity of entities) {
        const dx = entity.x - point.x;
        const dy = entity.y - point.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist <= HOT_ZONE_RADIUS) {
          density++;
        }
      }

      if (density > maxDensity) {
        maxDensity = density;
        hotCenter = point;
      }
    }

    // Only set hot zone if it meets the minimum threshold
    if (maxDensity >= HOT_ZONE_MIN_ENTITIES && hotCenter) {
      this.hotZone = { 
        x: hotCenter.x, 
        y: hotCenter.y, 
        radius: HOT_ZONE_DISPLAY_RADIUS 
      };
    } else {
      this.hotZone = null;
    }
  }

  // ── Skill Action Processing ──────────────────────────────────
  private processSkillAction(bot: BotWrapper, action: string) {
    const parsed = parseSkillAction(action);
    if (!parsed) return;
    const { skill, direction } = parsed;

    // Put skill on cooldown
    bot.skillCooldowns[skill.id] = skill.cooldown;

    switch (skill.id) {
      case 'ember_toss': this.skillEmberToss(bot, direction!); break;
      case 'fireball': this.skillFireball(bot, direction!); break;
      case 'inferno_wave': this.skillInfernoWave(bot, direction!); break;
      case 'shock_bolt': this.skillShockBolt(bot, direction!); break;
      case 'lightning_strike': this.skillLightningStrike(bot); break;
      case 'tempest': this.skillTempest(bot); break;
      case 'stone_skin': this.skillStoneSkin(bot); break;
      case 'barrier_wall': this.skillBarrierWall(bot, direction!); break;
      case 'iron_golem': this.skillIronGolem(bot); break;
      case 'dash': this.skillDash(bot, direction!); break;
      case 'phase_shift': this.skillPhaseShift(bot); break;
      case 'shadow_strike': this.skillShadowStrike(bot); break;
    }
  }

  /** Helper: check if a cell blocks projectiles (wall, rock, temp wall) */
  private cellBlocks(x: number, y: number): boolean {
    const k = this.key(x, y);
    if (this.walls.has(k) || this.tempWalls.has(k)) return true;
    const obs = this.obstacles.get(k);
    if (obs?.type === 'rock') return true;
    return false;
  }

  /** Helper: deal skill damage to a bot, with kill tracking */
  private dealSkillDamage(attacker: BotWrapper, target: BotWrapper, amount: number, skillId: string) {
    target.lastDamagedBy = attacker.id;
    const actual = target.applyDamage(amount);
    attacker.damage_dealt += actual;
    this.events.push({ type: 'skill_damage', attacker: attacker.id, target: target.id, amount, skillId, pos: [target.x, target.y] });
    if (!target.alive) {
      attacker.kills++;
      this.awardKillXP(attacker, target);
      this.eliminate(target, `${skillId} by ${attacker.id}`);
    }
  }

  /** Helper: deal skill damage to a creeper */
  private dealSkillDamageCreeper(attacker: BotWrapper, x: number, y: number, amount: number) {
    this.damageCreeperAt(x, y, amount, attacker);
  }

  /** Helper: deal skill damage to a ghast or spider at an exact cell */
  private dealSkillDamageEnemyAt(attacker: BotWrapper, x: number, y: number, amount: number): string | null {
    const ghast = this.ghasts.find((g) => g.alive && g.x === x && g.y === y);
    if (ghast) {
      this.damageEnemyAt(x, y, amount, attacker.id);
      return `ghast_${ghast.id}`;
    }
    const spider = this.spiders.find((s) => s.alive && s.x === x && s.y === y);
    if (spider) {
      this.damageEnemyAt(x, y, amount, attacker.id);
      return `spider_${spider.id}`;
    }
    return null;
  }

  // ── INFERNO BRANCH ──

  private skillEmberToss(bot: BotWrapper, dir: Dir) {
    const [dx, dy] = DIR_DELTA[dir];
    const startPos: [number, number] = [bot.x, bot.y];
    let endPos: [number, number] = [bot.x, bot.y];
    let hitTarget: string | undefined;
    const range = SKILL_MAP['ember_toss'].stats.range;
    const damage = SKILL_MAP['ember_toss'].stats.damage;

    for (let i = 1; i <= range; i++) {
      const nx = bot.x + dx * i, ny = bot.y + dy * i;
      if (this.cellBlocks(nx, ny)) { endPos = [nx, ny]; break; }
      endPos = [nx, ny];
      // Hit bot?
      const target = this.bots.find(b => b.alive && b.id !== bot.id && b.x === nx && b.y === ny);
      if (target) {
        this.dealSkillDamage(bot, target, damage, 'ember_toss');
        hitTarget = target.id;
        break;
      }
      // Hit creeper?
      const creeper = this.creepers.find(c => c.alive && c.x === nx && c.y === ny);
      if (creeper) {
        this.dealSkillDamageCreeper(bot, nx, ny, damage);
        hitTarget = `creeper_${creeper.id}`;
        break;
      }

      const enemyId = this.dealSkillDamageEnemyAt(bot, nx, ny, damage);
      if (enemyId) {
        hitTarget = enemyId;
        break;
      }
    }
    this.events.push({ type: 'skill_projectile', bot: bot.id, skillId: 'ember_toss', startPos, endPos, hitTarget });
  }

  private skillFireball(bot: BotWrapper, dir: Dir) {
    const [dx, dy] = DIR_DELTA[dir];
    const startPos: [number, number] = [bot.x, bot.y];
    let endPos: [number, number] = [bot.x, bot.y];
    let hitTarget: string | undefined;
    const range = SKILL_MAP['fireball'].stats.range;
    const damage = SKILL_MAP['fireball'].stats.damage;
    const splash = SKILL_MAP['fireball'].stats.splash;
    const splashRadius = SKILL_MAP['fireball'].stats.splashRadius;

    for (let i = 1; i <= range; i++) {
      const nx = bot.x + dx * i, ny = bot.y + dy * i;
      if (this.cellBlocks(nx, ny)) {
        endPos = [nx - dx, ny - dy];
        break;
      }
      endPos = [nx, ny];
      const target = this.bots.find(b => b.alive && b.id !== bot.id && b.x === nx && b.y === ny);
      if (target) {
        this.dealSkillDamage(bot, target, damage, 'fireball');
        hitTarget = target.id;
        break;
      }
      const creeper = this.creepers.find(c => c.alive && c.x === nx && c.y === ny);
      if (creeper) {
        this.dealSkillDamageCreeper(bot, nx, ny, damage);
        hitTarget = `creeper_${creeper.id}`;
        break;
      }

      const enemyId = this.dealSkillDamageEnemyAt(bot, nx, ny, damage);
      if (enemyId) {
        hitTarget = enemyId;
        break;
      }
    }

    // Splash damage at endPos
    const splashHits: string[] = [];
    for (const b of this.bots) {
      if (!b.alive || b.id === bot.id) continue;
      if (b.id === hitTarget) continue;
      const d = Math.abs(b.x - endPos[0]) + Math.abs(b.y - endPos[1]);
      if (d <= splashRadius) {
        this.dealSkillDamage(bot, b, splash, 'fireball');
        splashHits.push(b.id);
      }
    }

    for (const c of this.creepers) {
      if (!c.alive) continue;
      const d = Math.abs(c.x - endPos[0]) + Math.abs(c.y - endPos[1]);
      if (d <= splashRadius) {
        this.dealSkillDamageCreeper(bot, c.x, c.y, splash);
        splashHits.push(`creeper_${c.id}`);
      }
    }

    for (const g of this.ghasts) {
      if (!g.alive) continue;
      const d = Math.abs(g.x - endPos[0]) + Math.abs(g.y - endPos[1]);
      if (d <= splashRadius) {
        this.damageEnemyAt(g.x, g.y, splash, bot.id);
        splashHits.push(`ghast_${g.id}`);
      }
    }

    for (const s of this.spiders) {
      if (!s.alive) continue;
      const d = Math.abs(s.x - endPos[0]) + Math.abs(s.y - endPos[1]);
      if (d <= splashRadius) {
        this.damageEnemyAt(s.x, s.y, splash, bot.id);
        splashHits.push(`spider_${s.id}`);
      }
    }

    // Break rocks in splash radius
    for (let ox = -splashRadius; ox <= splashRadius; ox++) {
      for (let oy = -splashRadius; oy <= splashRadius; oy++) {
        if (Math.abs(ox) + Math.abs(oy) > splashRadius) continue;
        const rx = endPos[0] + ox, ry = endPos[1] + oy;
        const rk = this.key(rx, ry);
        const obs = this.obstacles.get(rk);
        if (obs?.type === 'rock') {
          obs.hp -= 30;
          if (obs.hp <= 0) {
            this.obstacles.delete(rk);
            this.events.push({ type: 'obstacle_break', pos: [rx, ry] });
          }
        }
      }
    }

    this.events.push({ type: 'skill_projectile', bot: bot.id, skillId: 'fireball', startPos, endPos, hitTarget });
    this.events.push({ type: 'skill_explosion', pos: endPos, radius: splashRadius, skillId: 'fireball', hits: splashHits });
  }

  private skillInfernoWave(bot: BotWrapper, dir: Dir) {
    const [dx, dy] = DIR_DELTA[dir];
    const stats = SKILL_MAP['inferno_wave'].stats;
    const cells: [number, number][] = [];
    const hits: string[] = [];

    for (let depth = 1; depth <= stats.depth; depth++) {
      const halfWidth = Math.floor(stats.width / 2);
      for (let w = -halfWidth; w <= halfWidth; w++) {
        let cx: number, cy: number;
        if (dx !== 0) {
          cx = bot.x + dx * depth;
          cy = bot.y + w;
        } else {
          cx = bot.x + w;
          cy = bot.y + dy * depth;
        }
        if (cx < 0 || cx >= GRID_W || cy < 0 || cy >= GRID_H) continue;
        if (this.cellBlocks(cx, cy)) continue;
        cells.push([cx, cy]);
      }
    }

    for (const b of this.bots) {
      if (!b.alive || b.id === bot.id) continue;
      if (cells.some(([cx, cy]) => b.x === cx && b.y === cy)) {
        this.dealSkillDamage(bot, b, stats.damage, 'inferno_wave');
        b.stunned = true;
        hits.push(b.id);
      }
    }
    for (const c of this.creepers) {
      if (!c.alive) continue;
      if (cells.some(([cx, cy]) => c.x === cx && c.y === cy)) {
        this.dealSkillDamageCreeper(bot, c.x, c.y, stats.damage);
        hits.push(`creeper_${c.id}`);
      }
    }

    for (const g of this.ghasts) {
      if (!g.alive) continue;
      if (cells.some(([cx, cy]) => g.x === cx && g.y === cy)) {
        this.damageEnemyAt(g.x, g.y, stats.damage, bot.id);
        hits.push(`ghast_${g.id}`);
      }
    }

    for (const s of this.spiders) {
      if (!s.alive) continue;
      if (cells.some(([cx, cy]) => s.x === cx && s.y === cy)) {
        this.damageEnemyAt(s.x, s.y, stats.damage, bot.id);
        hits.push(`spider_${s.id}`);
      }
    }

    for (const [cx, cy] of cells) {
      this.burningGround.set(this.key(cx, cy), { turnsLeft: stats.burnTurns, owner: bot.id });
    }

    this.events.push({ type: 'skill_cone', bot: bot.id, skillId: 'inferno_wave', cells, hits });
  }

  // ── STORM BRANCH ──

  private skillShockBolt(bot: BotWrapper, dir: Dir) {
    const [dx, dy] = DIR_DELTA[dir];
    const startPos: [number, number] = [bot.x, bot.y];
    let endPos: [number, number] = [bot.x, bot.y];
    let hitTarget: string | undefined;
    const range = SKILL_MAP['shock_bolt'].stats.range;
    const damage = SKILL_MAP['shock_bolt'].stats.damage;

    for (let i = 1; i <= range; i++) {
      const nx = bot.x + dx * i, ny = bot.y + dy * i;
      if (this.cellBlocks(nx, ny)) { endPos = [nx, ny]; break; }
      endPos = [nx, ny];
      const target = this.bots.find(b => b.alive && b.id !== bot.id && b.x === nx && b.y === ny);
      if (target) {
        this.dealSkillDamage(bot, target, damage, 'shock_bolt');
        target.stunned = true;
        hitTarget = target.id;
        break;
      }
      const creeper = this.creepers.find(c => c.alive && c.x === nx && c.y === ny);
      if (creeper) {
        this.dealSkillDamageCreeper(bot, nx, ny, damage);
        hitTarget = `creeper_${creeper.id}`;
        break;
      }

      const enemyId = this.dealSkillDamageEnemyAt(bot, nx, ny, damage);
      if (enemyId) {
        hitTarget = enemyId;
        break;
      }
    }
    this.events.push({ type: 'skill_bolt', bot: bot.id, skillId: 'shock_bolt', startPos, endPos, hitTarget });
  }

  private skillLightningStrike(bot: BotWrapper) {
    const range = SKILL_MAP['lightning_strike'].stats.range;
    const damage = SKILL_MAP['lightning_strike'].stats.damage;
    let nearest: { id: string; x: number; y: number; kind: 'bot' | 'creeper' | 'ghast' | 'spider'; botRef?: BotWrapper } | null = null;
    let nearDist = Infinity;

    for (const b of this.bots) {
      if (!b.alive || b.id === bot.id) continue;
      const d = Math.abs(b.x - bot.x) + Math.abs(b.y - bot.y);
      if (d <= range && d < nearDist) {
        nearDist = d;
        nearest = { id: b.id, x: b.x, y: b.y, kind: 'bot', botRef: b };
      }
    }
    for (const c of this.creepers) {
      if (!c.alive) continue;
      const d = Math.abs(c.x - bot.x) + Math.abs(c.y - bot.y);
      if (d <= range && d < nearDist) {
        nearDist = d;
        nearest = { id: `creeper_${c.id}`, x: c.x, y: c.y, kind: 'creeper' };
      }
    }
    for (const g of this.ghasts) {
      if (!g.alive) continue;
      const d = Math.abs(g.x - bot.x) + Math.abs(g.y - bot.y);
      if (d <= range && d < nearDist) {
        nearDist = d;
        nearest = { id: `ghast_${g.id}`, x: g.x, y: g.y, kind: 'ghast' };
      }
    }
    for (const s of this.spiders) {
      if (!s.alive) continue;
      const d = Math.abs(s.x - bot.x) + Math.abs(s.y - bot.y);
      if (d <= range && d < nearDist) {
        nearDist = d;
        nearest = { id: `spider_${s.id}`, x: s.x, y: s.y, kind: 'spider' };
      }
    }

    if (nearest) {
      if (nearest.kind === 'bot' && nearest.botRef) {
        this.dealSkillDamage(bot, nearest.botRef, damage, 'lightning_strike');
        nearest.botRef.stunned = true;
      } else if (nearest.kind === 'creeper') {
        this.dealSkillDamageCreeper(bot, nearest.x, nearest.y, damage);
      } else {
        this.damageEnemyAt(nearest.x, nearest.y, damage, bot.id);
      }
      this.events.push({
        type: 'skill_lightning',
        bot: bot.id,
        sourcePos: [bot.x, bot.y],
        targetPos: [nearest.x, nearest.y],
        target: nearest.id,
      });
    }
  }

  private skillTempest(bot: BotWrapper) {
    const stats = SKILL_MAP['tempest'].stats;
    this.stormZones.push({
      cx: bot.x, cy: bot.y,
      radius: stats.radius,
      turnsLeft: stats.duration,
      owner: bot.id,
      hitStateByBot: {},
    });
    this.events.push({ type: 'skill_zone', bot: bot.id, skillId: 'tempest', pos: [bot.x, bot.y], radius: stats.radius, duration: stats.duration });
  }

  // ── FORTIFY BRANCH ──

  private skillStoneSkin(bot: BotWrapper) {
    const stats = SKILL_MAP['stone_skin'].stats;
    bot.stoneSkinTurns = stats.duration;
    this.events.push({ type: 'skill_buff', bot: bot.id, skillId: 'stone_skin', pos: [bot.x, bot.y], duration: stats.duration });
  }

  private skillBarrierWall(bot: BotWrapper, dir: Dir) {
    const [dx, dy] = DIR_DELTA[dir];
    const stats = SKILL_MAP['barrier_wall'].stats;
    const positions: [number, number][] = [];
    const halfWidth = Math.floor(stats.width / 2);

    for (let w = -halfWidth; w <= halfWidth; w++) {
      let bx: number, by: number;
      if (dx !== 0) {
        bx = bot.x + dx * stats.distance;
        by = bot.y + w;
      } else {
        bx = bot.x + w;
        by = bot.y + dy * stats.distance;
      }
      if (bx < 1 || bx >= GRID_W - 1 || by < 1 || by >= GRID_H - 1) continue;
      const bk = this.key(bx, by);
      if (this.walls.has(bk) || this.obstacles.has(bk)) continue;
      if (this.bots.some(b => b.alive && b.x === bx && b.y === by)) continue;
      this.tempWalls.set(bk, { turnsLeft: stats.duration, owner: bot.id });
      positions.push([bx, by]);
    }
    this.events.push({ type: 'skill_barrier', bot: bot.id, positions, duration: stats.duration });
  }

  private skillIronGolem(bot: BotWrapper) {
    const stats = SKILL_MAP['iron_golem'].stats;
    bot.ironGolemTurns = stats.duration;
    bot.shieldHp = Math.min(100, bot.shieldHp + stats.shield);
    bot.buffs.shield = Math.max(bot.buffs.shield ?? 0, stats.duration);
    bot.pushDmgMult = stats.pushMult;
    delete bot.buffs.speed;
    this.events.push({ type: 'skill_transform', bot: bot.id, skillId: 'iron_golem', pos: [bot.x, bot.y], duration: stats.duration });
  }

  // ── SHADOW BRANCH ──

  private skillDash(bot: BotWrapper, dir: Dir) {
    const [dx, dy] = DIR_DELTA[dir];
    const range = SKILL_MAP['dash'].stats.range;
    const startPos: [number, number] = [bot.x, bot.y];

    for (let i = 1; i <= range; i++) {
      const nx = bot.x + dx, ny = bot.y + dy;
      const nk = this.key(nx, ny);
      if (this.walls.has(nk) || this.tempWalls.has(nk)) break;
      const obs = this.obstacles.get(nk);
      if (obs?.type === 'rock') break;
      bot.x = nx; bot.y = ny;
      const item = this.items.get(nk);
      if (item) this.collectItem(bot, item, nk);
    }

    this.events.push({ type: 'skill_dash', bot: bot.id, startPos, endPos: [bot.x, bot.y] });
  }

  private skillPhaseShift(bot: BotWrapper) {
    const stats = SKILL_MAP['phase_shift'].stats;
    bot.phaseShiftTurns = stats.duration;
    this.events.push({ type: 'skill_buff', bot: bot.id, skillId: 'phase_shift', pos: [bot.x, bot.y], duration: stats.duration });
  }

  private skillShadowStrike(bot: BotWrapper) {
    if (bot.shadowStrikeChannelTurns > 0) return;
    const candidates = this.bots.filter(b => b.alive && b.id !== bot.id);
    if (candidates.length === 0) return;

    bot.shadowStrikeChannelTurns = SHADOW_STRIKE_CHANNEL_TURNS;
    this.events.push({
      type: 'skill_channel',
      bot: bot.id,
      skillId: 'shadow_strike',
      pos: [bot.x, bot.y],
      duration: SHADOW_STRIKE_CHANNEL_SECONDS,
      radius: 1,
    });
  }

  private findShadowStrikeLanding(bot: BotWrapper, target: BotWrapper, fromPos: [number, number]): [number, number] | null {
    for (let radius = 1; radius <= 3; radius++) {
      const ring: [number, number][] = [];
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dy = -radius; dy <= radius; dy++) {
          if (Math.abs(dx) + Math.abs(dy) !== radius) continue;
          const x = target.x + dx;
          const y = target.y + dy;
          if (x < 1 || x >= GRID_W - 1 || y < 1 || y >= GRID_H - 1) continue;
          const k = this.key(x, y);
          if (this.walls.has(k) || this.tempWalls.has(k)) continue;
          if (this.obstacles.get(k)?.type === 'rock') continue;
          if (this.bots.some(b => b.alive && b.id !== bot.id && b.x === x && b.y === y)) continue;
          ring.push([x, y]);
        }
      }
      if (ring.length > 0) {
        ring.sort((a, b) => {
          const da = Math.abs(a[0] - fromPos[0]) + Math.abs(a[1] - fromPos[1]);
          const db = Math.abs(b[0] - fromPos[0]) + Math.abs(b[1] - fromPos[1]);
          return da - db;
        });
        return ring[0];
      }
    }
    return null;
  }

  private resolveShadowStrike(bot: BotWrapper) {
    const damage = SKILL_MAP['shadow_strike'].stats.damage;
    const fromPos: [number, number] = [bot.x, bot.y];
    const candidates = shuffled(this.bots.filter(b => b.alive && b.id !== bot.id));
    const fallbackTarget = candidates[0] ?? null;

    for (const target of candidates) {
      const landing = this.findShadowStrikeLanding(bot, target, fromPos);
      if (!landing) continue;

      bot.x = landing[0];
      bot.y = landing[1];

      this.dealSkillDamage(bot, target, damage, 'shadow_strike');
      bot.shadowVeilTurns = Math.max(bot.shadowVeilTurns, SHADOW_STRIKE_INVULN_TURNS);

      const md = Math.abs(target.x - bot.x) + Math.abs(target.y - bot.y);
      if (md === 1) {
        const pushDx = Math.sign(target.x - bot.x);
        const pushDy = Math.sign(target.y - bot.y);
        const pushX = target.x + pushDx;
        const pushY = target.y + pushDy;
        const pk = this.key(pushX, pushY);
        if (!this.walls.has(pk) && !this.tempWalls.has(pk) &&
            !this.bots.some(b => b.alive && b.id !== target.id && b.x === pushX && b.y === pushY)) {
          const obs = this.obstacles.get(pk);
          if (!obs || (obs.type !== 'rock')) {
            target.x = pushX;
            target.y = pushY;
            if (obs) {
              this.handleObstacleEffect(
                target,
                obs,
                (pushDx === 1 ? 'RIGHT' : pushDx === -1 ? 'LEFT' : pushDy === 1 ? 'DOWN' : 'UP') as Dir,
              );
            }
          }
        }
      }

      this.events.push({
        type: 'skill_teleport',
        bot: bot.id,
        fromPos,
        toPos: [bot.x, bot.y],
        target: target.id,
        skillId: 'shadow_strike',
      });
      return;
    }

    if (fallbackTarget) {
      this.dealSkillDamage(bot, fallbackTarget, damage, 'shadow_strike');
      bot.shadowVeilTurns = Math.max(bot.shadowVeilTurns, SHADOW_STRIKE_INVULN_TURNS);
      this.events.push({
        type: 'skill_teleport',
        bot: bot.id,
        fromPos,
        toPos: [bot.x, bot.y],
        target: fallbackTarget.id,
        skillId: 'shadow_strike',
      });
    }
  }

  // ── Skill Zone/Effect Processing ──────────────────────────────

  private processBurningGround() {
    for (const [k, burn] of this.burningGround) {
      const [bx, by] = k.split(',').map(Number);
      for (const bot of this.bots) {
        if (!bot.alive) continue;
        if (bot.x === bx && bot.y === by) {
          const owner = this.bots.find(b => b.id === burn.owner);
          if (owner && owner.id !== bot.id) {
            this.dealSkillDamage(owner, bot, SKILL_MAP['inferno_wave'].stats.burnDmg, 'inferno_wave');
          } else {
            bot.applyDamage(Math.round(SKILL_MAP['inferno_wave'].stats.burnDmg * 0.5));
          }
        }
      }
      burn.turnsLeft--;
      if (burn.turnsLeft <= 0) this.burningGround.delete(k);
    }
  }

  private processStormZones() {
    for (let i = this.stormZones.length - 1; i >= 0; i--) {
      const zone = this.stormZones[i];
      const isFinalTick = zone.turnsLeft <= 1;
      const owner = this.bots.find(b => b.id === zone.owner);

      for (const bot of this.bots) {
        if (!bot.alive) continue;
        const d = Math.abs(bot.x - zone.cx) + Math.abs(bot.y - zone.cy);
        const inside = d <= zone.radius;
        const state = zone.hitStateByBot[bot.id] ?? {
          entryHits: 0,
          secondHitApplied: false,
          wasInsideLastTurn: false,
          lastEntryTurn: -1,
        };

        if (inside && owner && owner.id !== bot.id) {
          const enteredThisTurn = !state.wasInsideLastTurn;

          // Entry surge: trigger each time the player walks into the zone.
          if (enteredThisTurn) {
            this.dealSkillDamage(owner, bot, SKILL_MAP['tempest'].stats.dps, 'tempest');
            state.entryHits++;
            state.lastEntryTurn = this.turn;
          }

          // Final surge: only near collapse and only if the player was already inside before this tick.
          const entryGapTurns = this.turn - state.lastEntryTurn;
          const canFinalHit =
            isFinalTick &&
            state.entryHits > 0 &&
            !state.secondHitApplied &&
            state.wasInsideLastTurn &&
            entryGapTurns >= 2;

          if (canFinalHit) {
            this.dealSkillDamage(owner, bot, SKILL_MAP['tempest'].stats.dps, 'tempest');
            state.secondHitApplied = true;
          }

          delete bot.buffs.speed;
        }

        state.wasInsideLastTurn = inside;
        zone.hitStateByBot[bot.id] = state;
      }
      zone.turnsLeft--;
      if (zone.turnsLeft <= 0) this.stormZones.splice(i, 1);
    }
  }

  private tickTempWalls() {
    for (const [k, tw] of this.tempWalls) {
      tw.turnsLeft--;
      if (tw.turnsLeft <= 0) this.tempWalls.delete(k);
    }
  }

  private moveBot(bot: BotWrapper, dir: Dir) {
    const [dx, dy] = DIR_DELTA[dir];
    // Speed buff: regular item/skill speed OR round-2 no-damage speed buff
    const regularSpeedSteps = bot.buffs.speed ? SPEED_BUFF_MOVES : 1;
    const noDamageSpeedSteps = bot.hasNoDamageSpeedBuff
      ? Math.max(1, Math.round(NO_DAMAGE_SPEED_BUFF_MULTIPLIER))
      : 1;
    const steps = Math.max(regularSpeedSteps, noDamageSpeedSteps);
    for (let s = 0; s < steps; s++) {
      const nx = bot.x + dx, ny = bot.y + dy;
      const nk = this.key(nx, ny);
      if (this.walls.has(nk) || this.tempWalls.has(nk)) break;
      if (this.bots.some(b => b.alive && b.id !== bot.id && b.x === nx && b.y === ny)) break;

      const obs = this.obstacles.get(nk);
      if (obs) {
        if (obs.type === 'rock') break;
      }

      bot.x = nx; bot.y = ny;

      // Check tunnel arrival in spawn mode
      if (this.cfg.spawnMode && this.tunnelPos &&
          bot.x === this.tunnelPos.x && bot.y === this.tunnelPos.y) {
        this.botExitedTunnel = true;
        return;
      }

      // Handle obstacle effects at the new position
      if (obs) {
        this.handleObstacleEffect(bot, obs, dir);
        if (!bot.alive) return;
        if (bot.stunned) return; // mud stun stops further steps
      } else if (this.isOnLavaTile(bot.x, bot.y) && !bot.tookLavaDamage) {
        // Floor-is-lava tile damage (uses same damage as pit)
        bot.applyDamage(LAVA_DMG);
        bot.stunned = true;
        bot.tookLavaDamage = true;
        this.events.push({ type: 'damage', attacker: 'floor_is_lava', target: bot.id, amount: LAVA_DMG, pos: [bot.x, bot.y] });
        if (!bot.alive) this.eliminate(bot, 'floor_is_lava');
        if (!bot.alive) return;
        if (bot.stunned) return;
      }

      // Collect item
      const item = this.items.get(nk);
      if (item) {
        this.collectItem(bot, item, nk);
      }
    }
  }

  private handleObstacleEffect(bot: BotWrapper, obs: Obstacle, dir: Dir) {
    switch (obs.type) {
      case 'pit':
        // Use unified lava damage for pit obstacles
        bot.applyDamage(LAVA_DMG);
        this.events.push({ type: 'damage', attacker: 'pit', target: bot.id, amount: LAVA_DMG, pos: [bot.x, bot.y] });
        bot.stunned = true;
        bot.tookLavaDamage = true;  // Prevent double damage this turn
        if (!bot.alive) this.eliminate(bot, 'pit');
        break;
      case 'mud':
        bot.stunned = true;
        break;
      case 'ice':
        this.slideOnIce(bot, dir);
        break;
      case 'ramp':
        if (obs.direction) this.launchFromRamp(bot, obs.direction);
        break;
    }
  }

  /** Check if a position is on a floor-is-lava tile (event-based lava) */
  private isOnLavaTile(x: number, y: number): boolean {
    return this.lavaEventActive && 
           (x + y) % 2 === 0 && 
           x > 0 && y > 0 && 
           x < GRID_W - 1 && y < GRID_H - 1;
  }

  /** Check if a position is on a pit obstacle (permanent lava) */
  private isOnPitObstacle(x: number, y: number): boolean {
    const obs = this.obstacles.get(this.key(x, y));
    return obs?.type === 'pit';
  }

  /** Apply lava damage to a bot (from either pit or floor-is-lava). Returns true if damage was applied. */
  private applyLavaDamage(bot: BotWrapper, isPushed: boolean = false, pusher?: BotWrapper): boolean {
    if (!bot.alive || bot.tookLavaDamage) return false;
    
    const onPit = this.isOnPitObstacle(bot.x, bot.y);
    const onLavaTile = this.isOnLavaTile(bot.x, bot.y);
    
    if (!onPit && !onLavaTile) return false;
    
    // Use unified lava damage (same for both pit and floor-is-lava for consistency)
    const damage = LAVA_DMG;
    const attacker = onPit ? 'pit' : 'floor_is_lava';
    
    bot.applyDamage(damage);
    bot.stunned = true;
    bot.tookLavaDamage = true;
    
    // If pushed, credit the pusher
    if (isPushed && pusher) {
      bot.lastDamagedBy = pusher.id;
      pusher.damage_dealt += damage;
    }
    
    this.events.push({ type: 'damage', attacker, target: bot.id, amount: damage, pos: [bot.x, bot.y] });
    
    if (!bot.alive) this.eliminate(bot, attacker);
    
    return true;
  }

  private slideOnIce(bot: BotWrapper, dir: Dir) {
    const [dx, dy] = DIR_DELTA[dir];
    for (let i = 0; i < 5; i++) {
      const nx = bot.x + dx, ny = bot.y + dy;
      const nk = this.key(nx, ny);
      if (this.walls.has(nk) || this.tempWalls.has(nk) || this.obstacles.has(nk)) break;
      if (this.bots.some(b => b.alive && b.id !== bot.id && b.x === nx && b.y === ny)) break;
      bot.x = nx; bot.y = ny;
      const item = this.items.get(nk);
      if (item) this.collectItem(bot, item, nk);
    }
  }

  private launchFromRamp(bot: BotWrapper, dir: Dir) {
    const [dx, dy] = DIR_DELTA[dir];
    for (let i = 0; i < 2; i++) { // Python launches 2 cells
      const nx = bot.x + dx, ny = bot.y + dy;
      const nk = this.key(nx, ny);
      if (this.walls.has(nk) || this.tempWalls.has(nk)) { bot.applyDamage(10); break; }
      const obs = this.obstacles.get(nk);
      if (obs?.type === 'pit') {
        bot.x = nx; bot.y = ny;
        // Use unified lava damage for pit
        bot.applyDamage(LAVA_DMG);
        this.events.push({ type: 'damage', attacker: 'pit', target: bot.id, amount: LAVA_DMG, pos: [bot.x, bot.y] });
        bot.stunned = true;
        bot.tookLavaDamage = true;  // Prevent double damage this turn
        if (!bot.alive) this.eliminate(bot, 'pit');
        return;
      }
      if (obs?.type === 'rock') { bot.applyDamage(15); break; }
      if (this.bots.some(b => b.alive && b.id !== bot.id && b.x === nx && b.y === ny)) break;
      bot.x = nx; bot.y = ny;
    }
  }

  private pushBot(bot: BotWrapper, dir: Dir) {
    const [dx, dy] = DIR_DELTA[dir];
    const tx = bot.x + dx, ty = bot.y + dy;
    const target = this.bots.find(b => b.alive && b.x === tx && b.y === ty);

    // Check if pushing into a creeper instead of a bot
    if (!target) {
      const creeperTarget = this.creepers.find(c => c.alive && c.x === tx && c.y === ty);
      if (creeperTarget) {
        let dmg = Math.round(PUSH_DMG * bot.pushDmgMult);
        if (bot.buffs.damage) dmg = Math.round(dmg * DAMAGE_BUFF_MULT);
        this.damageCreeperAt(tx, ty, dmg, bot);
        return;
      }
      
      // Check if pushing into ghast or spider
      let dmg = Math.round(PUSH_DMG * bot.pushDmgMult);
      if (bot.buffs.damage) dmg = Math.round(dmg * DAMAGE_BUFF_MULT);
      if (this.damageEnemyAt(tx, ty, dmg, bot.id)) {
        bot.pushes++;
        bot.damage_dealt += dmg;
        const prevLevel = bot.level;
        const pushXP = bot.addXP(XP_PUSH_HIT);
        if (pushXP > 0) this.events.push({ type: 'xp_gain', bot: bot.id, amount: pushXP, source: 'push', pos: [bot.x, bot.y] });
        if (bot.didLevelUp(prevLevel)) this.events.push({ type: 'level_up', bot: bot.id, newLevel: bot.level, bonus: bot.lastLevelUpBonus, pos: [bot.x, bot.y] });
        return;
      }
      
      return;
    }

    bot.pushes++;
    this.events.push({ type: 'push', pusher: bot.id, target: target.id, direction: dir });

    let dmg = Math.round(PUSH_DMG * bot.pushDmgMult);
    if (bot.buffs.damage) dmg = Math.round(dmg * DAMAGE_BUFF_MULT);

    const pushX = target.x + dx, pushY = target.y + dy;
    const pk = this.key(pushX, pushY);

    if (this.walls.has(pk) || this.tempWalls.has(pk)) {
      dmg += WALL_PUSH_DMG;
    } else {
      const blockingBot = this.bots.find(
        b => b.alive && b.id !== target.id && b.x === pushX && b.y === pushY,
      );

      if (blockingBot) {
        // Destination occupied by another bot: treat as collision and never overlap entities.
        dmg += WALL_PUSH_DMG;
        const chainDmg = 10;
        blockingBot.lastDamagedBy = bot.id;
        const chainActual = blockingBot.applyDamage(chainDmg);
        bot.damage_dealt += chainActual;
        this.events.push({ type: 'damage', attacker: bot.id, target: blockingBot.id, amount: chainDmg, pos: [pushX, pushY] });
        if (!blockingBot.alive) {
          bot.kills++;
          this.awardKillXP(bot, blockingBot);
          this.eliminate(blockingBot, `crushed by ${bot.id}`);
        }
      } else {
        const creeperAtDest = this.creepers.find(c => c.alive && c.x === pushX && c.y === pushY);
        if (creeperAtDest) {
          dmg += WALL_PUSH_DMG;
          this.damageCreeperAt(pushX, pushY, 10, bot);
        } else {
          const enemyAtDest = this.damageEnemyAt(pushX, pushY, 10, bot.id);
          if (enemyAtDest) {
            dmg += WALL_PUSH_DMG;
          } else {
      const obs = this.obstacles.get(pk);
      if (obs?.type === 'rock') {
        dmg += ROCK_PUSH_DMG;
        obs.hp -= 20;
        if (obs.hp <= 0) {
          this.obstacles.delete(pk);
          this.events.push({ type: 'obstacle_break', pos: [pushX, pushY] });
        }
      } else if (obs?.type === 'pit') {
        target.x = pushX; target.y = pushY;
        // Use unified lava damage for pit
        target.applyDamage(LAVA_DMG);
        this.events.push({ type: 'damage', attacker: 'pit', target: target.id, amount: LAVA_DMG, pos: [target.x, target.y] });
        target.stunned = true;
        target.tookLavaDamage = true;  // Prevent double damage this turn
        target.lastDamagedBy = bot.id;
        bot.damage_dealt += LAVA_DMG;
        // XP for push hit
        const prevLevel = bot.level;
        const pushXP = bot.addXP(XP_PUSH_HIT);
        if (pushXP > 0) this.events.push({ type: 'xp_gain', bot: bot.id, amount: pushXP, source: 'push', pos: [bot.x, bot.y] });
        if (bot.didLevelUp(prevLevel)) this.events.push({ type: 'level_up', bot: bot.id, newLevel: bot.level, bonus: bot.lastLevelUpBonus, pos: [bot.x, bot.y] });
        if (!target.alive) {
          bot.kills++;
          this.awardKillXP(bot, target);
          this.eliminate(target, `pushed into pit by ${bot.id}`);
        }
        return;
      } else {
        target.x = pushX; target.y = pushY;
        // Trigger obstacle effects at new position
        if (obs) {
            this.handleObstacleEffect(target, obs, dir);
        } else if (this.isOnLavaTile(target.x, target.y) && !target.tookLavaDamage) {
          // Floor-is-lava tile damage (uses same damage as pit)
          target.applyDamage(LAVA_DMG);
          target.stunned = true;
          target.tookLavaDamage = true;
          this.events.push({ type: 'damage', attacker: 'floor_is_lava', target: target.id, amount: LAVA_DMG, pos: [target.x, target.y] });
          if (!target.alive) this.eliminate(target, 'floor_is_lava');
        }
        
        // Chain push — check if pushed into another bot
        const chainTarget = this.bots.find(b => b.alive && b.id !== target.id && b.x === pushX && b.y === pushY);
        if (chainTarget) {
          const chainActual = chainTarget.applyDamage(10);
          chainTarget.lastDamagedBy = bot.id;
          bot.damage_dealt += chainActual;
          this.events.push({ type: 'damage', attacker: bot.id, target: chainTarget.id, amount: 10, pos: [pushX, pushY] });
        }
      }
          }
        }
      }
    }

    target.lastDamagedBy = bot.id;
    const actualDmg = target.applyDamage(dmg);
    bot.damage_dealt += actualDmg;
    this.events.push({ type: 'damage', attacker: bot.id, target: target.id, amount: dmg, pos: [target.x, target.y] });

    // XP for push hit
    const prevLevel = bot.level;
    const pushXP = bot.addXP(XP_PUSH_HIT);
    if (pushXP > 0) this.events.push({ type: 'xp_gain', bot: bot.id, amount: pushXP, source: 'push', pos: [bot.x, bot.y] });
    if (bot.didLevelUp(prevLevel)) this.events.push({ type: 'level_up', bot: bot.id, newLevel: bot.level, bonus: bot.lastLevelUpBonus, pos: [bot.x, bot.y] });

    if (!target.alive) {
      bot.kills++;
      this.awardKillXP(bot, target);
      this.eliminate(target, `killed by ${bot.id}`);
    }
  }

  /** Award XP for a kill based on victim's health at death */
  private awardKillXP(killer: BotWrapper, victim: BotWrapper) {
    // Victim health was already set to 0. Use lastDamagedBy health tracking via the game flow.
    // Base XP for any kill
    let xp = XP_KILL_BASE;
    // If victim had low health (<50% of their max before the killing blow), bonus is smaller
    // because it was an "easy kill". We approximate: victim health was low → less bonus.
    // The health ratio is already 0 (dead), so we check the damage pattern.
    // Simpler approach: award base + random 0-25 bonus for kill
    xp += randInt(0, 25);
    const prevLevel = killer.level;
    const actualXP = killer.addXP(xp);
    if (actualXP > 0) {
      this.events.push({ type: 'xp_gain', bot: killer.id, amount: actualXP, source: 'kill', pos: [killer.x, killer.y] });
    }
    if (killer.didLevelUp(prevLevel)) {
      this.events.push({ type: 'level_up', bot: killer.id, newLevel: killer.level, bonus: killer.lastLevelUpBonus, pos: [killer.x, killer.y] });
    }
  }

  private collectItem(bot: BotWrapper, item: Item, key: string) {
    bot.items_collected++;
    const pos = key.split(',').map(Number) as [number, number];
    this.events.push({ type: 'item_collect', bot: bot.id, itemType: item.type, pos });

    switch (item.type) {
      case 'speed': bot.buffs.speed = BUFF_DURATION; break;
      case 'damage': bot.buffs.damage = BUFF_DURATION; break;
      case 'health': bot.health = Math.min(START_HP, bot.health + 40); break;
      case 'shield': bot.shieldHp = Math.min(50, bot.shieldHp + 30); bot.buffs.shield = BUFF_DURATION; break;
      case 'magnet': bot.buffs.magnet = BUFF_DURATION; break;
      case 'treasure': {
        // Treasure box: give XP + random power-up
        const xpAmount = randInt(XP_TREASURE_MIN, XP_TREASURE_MAX);
        const prevLevel = bot.level;
        const actualXP = bot.addXP(xpAmount);
        // Random bonus from treasure
        const bonuses = ['health', 'shield', 'damage', 'speed'] as const;
        const bonus = pick([...bonuses]);
        let bonusLabel = '';
        switch (bonus) {
          case 'health': bot.health = Math.min(START_HP, bot.health + 28); bonusLabel = '+28 HP'; break;
          case 'shield': bot.shieldHp = Math.min(50, bot.shieldHp + 15); bot.buffs.shield = BUFF_DURATION; bonusLabel = '+15 Shield'; break;
          case 'damage': bot.buffs.damage = BUFF_DURATION; bonusLabel = 'Damage Buff'; break;
          case 'speed': bot.buffs.speed = BUFF_DURATION; bonusLabel = 'Speed Buff'; break;
        }
        this.events.push({ type: 'treasure_collect', bot: bot.id, xp: actualXP, bonus: bonusLabel, pos });
        this.events.push({ type: 'xp_gain', bot: bot.id, amount: actualXP, source: 'treasure', pos });
        if (bot.didLevelUp(prevLevel)) {
          this.events.push({ type: 'level_up', bot: bot.id, newLevel: bot.level, bonus: bot.lastLevelUpBonus, pos: [bot.x, bot.y] });
        }
        break;
      }
      case 'exp_bottle': {
        // EXP bottle: gives xp_boost buff (2x XP) for some turns
        bot.buffs.xp_boost = XP_BOTTLE_BUFF_DURATION;
        this.events.push({ type: 'xp_gain', bot: bot.id, amount: 0, source: 'exp_bottle_buff', pos });
        break;
      }
      case 'chest': {
        bot.hasAetherRelic = true;
        bot.aetherBoltCooldown = 0;
        // ── Spirit Bomb: immediately begin charging at top center ──
        if (this.cfg.roundNumber === 3 && this.spiritBombPhase === 'inactive') {
          this.spiritBombPhase = 'charging';
          this.spiritBombTurnsLeft = SPIRIT_BOMB_CHARGE_TURNS;
          this.spiritBombOwner = bot.id;
          const centerX = Math.floor(GRID_W * 0.15); // Top Left
          const topY = 0;
          this.events.push({
            type: 'spirit_bomb_charge',
            bot: bot.id,
            pos: [bot.x, bot.y],
            centerPos: [centerX, topY],
          });
        }
        break;
      }
      case 'chest_empty': {
        break;
      }
    }
    this.items.delete(key);
  }

  private processBombEvent() {
    // Spawn new bombs if conditions are met
    let spawnedBombId: number | null = null;
    if (
      this.bombSpawnsTriggered < this.cfg.maxBombSpawns &&
      this.nextBombSpawnTurn != null &&
      this.turn >= this.nextBombSpawnTurn &&
      this.bombs.length < this.cfg.bombMaxActive
    ) {
      const spawnedBomb = this.spawnBomb(true);
      spawnedBombId = spawnedBomb?.id ?? null;
      this.nextBombSpawnTurn = spawnedBomb
        ? this.turn + this.cfg.bombSpawnIntervalTurns
        : this.turn + 1;
    }

    // Process existing bombs (fuse countdown and explosions)
    this.processBombFuseAndExplosions(spawnedBombId);
  }

  /** Process existing bombs' fuses and explosions. Can be called independently of bomb event. */
  private processBombFuseAndExplosions(skipBombId: number | null = null) {
    if (this.bombs.length > 0) {
      debugLog(`⏰ Processing ${this.bombs.length} bomb(s) - Turn ${this.turn}`);
    }
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      const bomb = this.bombs[i];
      // Preserve full fuse duration: a bomb should not lose a tick on its spawn turn.
      if (skipBombId != null && bomb.id === skipBombId) continue;
      bomb.fuse--;
      debugLog(`  ⏱️  Bomb ${bomb.id}: fuse ${bomb.fuse + 1} -> ${bomb.fuse}`);
      if (bomb.fuse <= 0) {
        this.explodeBomb(bomb);
        this.bombs.splice(i, 1);
      }
    }
  }

  private spawnBomb(preferNearBots = false): Bomb | null {
    const canSpawnAt = (x: number, y: number) => {
      if (x < 2 || x >= GRID_W - 2 || y < 2 || y >= GRID_H - 2) return false;
      const k = this.key(x, y);
      if (this.walls.has(k) || this.tempWalls.has(k) || this.obstacles.has(k)) return false;
      if (this.bombs.some(b => b.x === x && b.y === y)) return false;
      if (this.bots.some(b => b.alive && b.x === x && b.y === y)) return false;
      if (this.creepers.some(c => c.alive && c.x === x && c.y === y)) return false;
      if (this.ghasts.some(g => g.alive && g.x === x && g.y === y)) return false;
      if (this.spiders.some(sp => sp.alive && sp.x === x && sp.y === y)) return false;
      return true;
    };

    const buildBomb = (x: number, y: number): Bomb => {
      // Bless exactly two random spawn slots per TNT round.
      const spawnIndex = this.bombSpawnsTriggered;
      const isBlessed = this.blessedBombSpawnIndices.has(spawnIndex);

      const bomb: Bomb = { id: this.nextBombId++, x, y, fuse: BOMB_FUSE_TURNS, isBlessed };
      this.bombs.push(bomb);
      this.bombSpawnsTriggered++;
      this.bombSpawnTurns.push(this.turn);
      this.events.push({ type: 'bomb_spawn', id: bomb.id, pos: [x, y], fuse: bomb.fuse, isBlessed });
      debugLog(`🔴 BOMB SPAWNED: id=${bomb.id}, pos=[${x},${y}], blessed=${isBlessed}, fuse=${BOMB_FUSE_TURNS}`);
      return bomb;
    };

    if (preferNearBots) {
      const aliveBots = shuffled(this.bots.filter(b => b.alive));
      const offsets: [number, number][] = shuffled([
        [1, 0], [-1, 0], [0, 1], [0, -1],
        [1, 1], [-1, -1], [1, -1], [-1, 1],
        [2, 0], [-2, 0], [0, 2], [0, -2],
        [2, 1], [2, -1], [-2, 1], [-2, -1],
        [1, 2], [-1, 2], [1, -2], [-1, -2],
      ]);

      for (const bot of aliveBots) {
        for (const [dx, dy] of offsets) {
          const x = bot.x + dx;
          const y = bot.y + dy;
          if (!canSpawnAt(x, y)) continue;
          return buildBomb(x, y);
        }
      }
    }

    for (let attempts = 0; attempts < 300; attempts++) {
      const x = randInt(2, GRID_W - 3);
      const y = randInt(2, GRID_H - 3);
      if (!canSpawnAt(x, y)) continue;
      return buildBomb(x, y);
    }
    return null;
  }

  /** Spawn a bomb near a specific bot for testing - used by test-skills page */
  public spawnBombNearBot(botId: string, isBlessed: boolean = false): Bomb | null {
    const bot = this.bots.find(b => b.id === botId && b.alive);
    if (!bot) return null;
    
    // Try to spawn bomb 1 cell away from the bot (within explosion radius)
    const offsets = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
    for (const [dx, dy] of offsets) {
      const x = bot.x + dx;
      const y = bot.y + dy;
      if (x < 2 || x >= GRID_W - 2 || y < 2 || y >= GRID_H - 2) continue;
      const k = this.key(x, y);
      if (this.walls.has(k) || this.tempWalls.has(k) || this.obstacles.has(k)) continue;
      if (this.bombs.some(b => b.x === x && b.y === y)) continue;
      if (this.bots.some(b => b.alive && b.x === x && b.y === y)) continue;
      
      const bomb: Bomb = { id: this.nextBombId++, x, y, fuse: BOMB_FUSE_TURNS, isBlessed };
      this.bombs.push(bomb);
      this.bombSpawnsTriggered++;
      this.bombSpawnTurns.push(this.turn);
      this.events.push({ type: 'bomb_spawn', id: bomb.id, pos: [x, y], fuse: bomb.fuse, isBlessed });
      debugLog(`🔴 BOMB SPAWNED NEAR ${botId}: id=${bomb.id}, pos=[${x},${y}], blessed=${isBlessed}, fuse=${BOMB_FUSE_TURNS}, bot_pos=[${bot.x},${bot.y}], distance=${Math.abs(x - bot.x) + Math.abs(y - bot.y)}`);
      return bomb;
    }
    return null;
  }

  /**
   * Skill sandbox: spawn several chests near a bot. Exactly one holds the relic; others are empty.
   * @returns number of chests placed (0 if the bot was missing or nothing fit).
   */
  public spawnTestChestsNearBot(botId: string, totalChests = 6): number {
    const bot = this.bots.find(b => b.id === botId && b.alive);
    if (!bot) return 0;
    const candidates: [number, number][] = [];
    for (let r = 2; r <= 14; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (let dy = -r; dy <= r; dy++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const x = bot.x + dx;
          const y = bot.y + dy;
          if (x < 3 || x >= GRID_W - 3 || y < 3 || y >= GRID_H - 3) continue;
          if (this.canPlaceChestCell(x, y)) candidates.push([x, y]);
        }
      }
    }
    const ordered = shuffled(candidates);
    const picks: [number, number][] = [];
    for (const [x, y] of ordered) {
      if (picks.length >= totalChests) break;
      if (picks.some(([px, py]) => px === x && py === y)) continue;
      picks.push([x, y]);
    }
    if (picks.length === 0) return 0;
    const relicIdx = randInt(0, picks.length - 1);
    for (let i = 0; i < picks.length; i++) {
      const [x, y] = picks[i];
      this.items.set(this.key(x, y), { type: i === relicIdx ? 'chest' : 'chest_empty' });
    }
    return picks.length;
  }

  /**
   * Skill sandbox: trigger the Spirit Bomb sequence for a specific bot.
   */
  public triggerSpiritBombForBot(botId: string): boolean {
    const bot = this.bots.find(b => b.id === botId && b.alive);
    if (!bot) return false;
    
    this.spiritBombPhase = 'charging';
    this.spiritBombTurnsLeft = SPIRIT_BOMB_CHARGE_TURNS;
    this.spiritBombOwner = bot.id;

    const centerX = Math.floor(GRID_W * 0.15); // Top Left
    const topY = 0;
    this.events.push({
      type: 'spirit_bomb_charge',
      bot: bot.id,
      pos: [bot.x, bot.y],
      centerPos: [centerX, topY],
    });
    return true;
  }

  private explodeBomb(bomb: Bomb) {
    debugLog(`💥 BOMB EXPLODED: id=${bomb.id}, pos=[${bomb.x},${bomb.y}], blessed=${bomb.isBlessed}, radius=${BOMB_EXPLOSION_RADIUS}`);
    debugLog(`  📊 Active bots: ${this.bots.filter(b => b.alive).length}`);
    this.lastBombExplodeTurn = this.turn;
    const hits: string[] = [];

    let botsInRange = 0;
    for (const bot of this.bots) {
      if (!bot.alive) continue;
      const d = Math.abs(bot.x - bomb.x) + Math.abs(bot.y - bomb.y);
      debugLog(`  📍 ${bot.id}: pos=[${bot.x},${bot.y}], distance=${d}, inRange=${d <= BOMB_EXPLOSION_RADIUS}`);
      if (d > BOMB_EXPLOSION_RADIUS) continue;
      
      botsInRange++;
      
      // Check for TNT immunity buff - if active, skip damage but still register as "hit"
      if (bot.buffs.tnt_immunity && bot.buffs.tnt_immunity > 0) {
        hits.push(bot.id);
        debugLog(`  🛡️  IMMUNITY BLOCKED: ${bot.id} is immune (${bot.buffs.tnt_immunity} turns left)`);
        this.events.push({ type: 'tnt_immunity_blocked', target: bot.id, pos: [bot.x, bot.y] });
        continue;
      }
      
      // Always apply damage first (even from blessed TNTs)
      const dmg = Math.max(6, BOMB_BASE_DAMAGE - d * 8);
      debugLog(`  🎯 Applying ${dmg} damage to ${bot.id}...`);
      bot.applyDamage(dmg);
      debugLog(`  ⚡ BOT HIT: ${bot.id} took ${dmg} damage from ${bomb.isBlessed ? 'BLESSED' : 'regular'} TNT | hp=${bot.health}`);
      this.events.push({ type: 'damage', attacker: 'bomb_event', target: bot.id, amount: dmg, pos: [bot.x, bot.y] });
      hits.push(bot.id);
      
      // AFTER taking damage, grant TNT immunity buff if this was a blessed TNT
      // This immunity will protect against future TNT explosions
      if (bomb.isBlessed) {
        bot.buffs.tnt_immunity = TNT_IMMUNITY_DURATION;
        debugLog(`  🛡️  IMMUNITY GRANTED: ${bot.id} now immune to TNT for ${TNT_IMMUNITY_DURATION} turns`);
        this.events.push({ type: 'tnt_immunity_granted', target: bot.id, duration: TNT_IMMUNITY_DURATION, pos: [bot.x, bot.y] });
      }
      
      if (!bot.alive) this.eliminate(bot, 'bomb_event');
    }
    
    if (botsInRange === 0) {
      debugLog(`  ⚠️  No bots in range (radius=${BOMB_EXPLOSION_RADIUS})`);
    }

    for (const creeper of this.creepers) {
      if (!creeper.alive) continue;
      const d = Math.abs(creeper.x - bomb.x) + Math.abs(creeper.y - bomb.y);
      if (d > BOMB_EXPLOSION_RADIUS) continue;
      creeper.hp -= Math.max(3, BOMB_BASE_DAMAGE - d * 8);
      if (creeper.hp <= 0) {
        creeper.alive = false;
        this.events.push({ type: 'creeper_killed', pos: [creeper.x, creeper.y], id: creeper.id, killer: 'bomb_event' });
      }
    }

    for (const ghast of this.ghasts) {
      if (!ghast.alive) continue;
      const d = Math.abs(ghast.x - bomb.x) + Math.abs(ghast.y - bomb.y);
      if (d > BOMB_EXPLOSION_RADIUS) continue;
      ghast.hp -= Math.max(4, BOMB_BASE_DAMAGE - d * 7);
      if (ghast.hp <= 0) {
        ghast.alive = false;
        this.events.push({ type: 'enemy_killed', enemyType: 'ghast', pos: [ghast.x, ghast.y], id: ghast.id, killer: 'bomb_event' });
      }
    }

    for (const spider of this.spiders) {
      if (!spider.alive) continue;
      const d = Math.abs(spider.x - bomb.x) + Math.abs(spider.y - bomb.y);
      if (d > BOMB_EXPLOSION_RADIUS) continue;
      spider.hp -= Math.max(4, BOMB_BASE_DAMAGE - d * 7);
      if (spider.hp <= 0) {
        spider.alive = false;
        this.events.push({ type: 'enemy_killed', enemyType: 'spider', pos: [spider.x, spider.y], id: spider.id, killer: 'bomb_event' });
      }
    }

    this.events.push({ type: 'bomb_explode', id: bomb.id, pos: [bomb.x, bomb.y], hits, isBlessed: bomb.isBlessed });
  }

  /** Process all living creepers: idle until a bot comes near, then aggro and chase */
  private processCreepers() {
    for (const creeper of this.creepers) {
      if (!creeper.alive) continue;

      // Find nearest alive bot
      let nearest: BotWrapper | null = null;
      let nearDist = Infinity;
      for (const bot of this.bots) {
        if (!bot.alive) continue;
        const d = Math.abs(bot.x - creeper.x) + Math.abs(bot.y - creeper.y);
        if (d < nearDist) { nearDist = d; nearest = bot; }
      }
      if (!nearest) continue;

      // If idle, check whether any bot has entered aggro range
      if (creeper.state === 'idle') {
        if (nearDist <= CREEPER_AGGRO_RANGE) {
          creeper.state = 'aggro';
          creeper.targetBot = nearest.id;
        } else {
          // Patrol — move along waypoints slowly
          if (this.turn % CREEPER_PATROL_MOVE_INTERVAL === 0 && creeper.patrolWaypoints.length > 0) {
            const [wpX, wpY] = creeper.patrolWaypoints[creeper.patrolIndex];
            // If already at waypoint, advance to next
            if (creeper.x === wpX && creeper.y === wpY) {
              creeper.patrolIndex = (creeper.patrolIndex + 1) % creeper.patrolWaypoints.length;
            } else {
              // Step one cell toward the current waypoint
              const step = this.patrolStep(creeper, wpX, wpY);
              if (step) {
                creeper.prevX = creeper.x;
                creeper.prevY = creeper.y;
                creeper.x = step[0];
                creeper.y = step[1];
              } else {
                // Can't reach waypoint — skip to next
                creeper.patrolIndex = (creeper.patrolIndex + 1) % creeper.patrolWaypoints.length;
              }
            }
          }
          continue;
        }
      }

      // ── From here on the creeper is aggro ──

      // Check if any bot is adjacent (distance 1) → start or continue fuse
      const adjacentBot = this.bots.find(b =>
        b.alive && Math.abs(b.x - creeper.x) + Math.abs(b.y - creeper.y) <= 1
      );

      if (adjacentBot) {
        // Start fuse if not already started
        if (creeper.fuse < 0) {
          creeper.fuse = Math.random() < 0.5 ? 2 : 3;  // Random 2-3 turn fuse
          creeper.targetBot = adjacentBot.id;
        }
        // Tick fuse down
        creeper.fuse--;
        this.events.push({ type: 'creeper_fuse', pos: [creeper.x, creeper.y], id: creeper.id, turnsLeft: creeper.fuse });

        // BOOM!
        if (creeper.fuse <= 0) {
          this.explodeCreeper(creeper);
        }
      } else {
        // No bot adjacent → reset fuse, move toward nearest bot (slow: every 2 turns)
        creeper.fuse = -1;
        creeper.targetBot = null;

        if (this.turn % CREEPER_MOVE_INTERVAL === 0) {
          // Use BFS pathfinding to navigate around walls toward nearest bot
          const step = this.bfsNextStep(creeper, nearest!);
          if (step) {
            creeper.prevX = creeper.x;
            creeper.prevY = creeper.y;
            creeper.x = step[0];
            creeper.y = step[1];
          } else {
            // BFS to nearest failed — try other bots
            const otherBots = this.bots
              .filter(b => b.alive && b.id !== nearest!.id)
              .sort((a, b) => {
                const da = Math.abs(a.x - creeper.x) + Math.abs(a.y - creeper.y);
                const db = Math.abs(b.x - creeper.x) + Math.abs(b.y - creeper.y);
                return da - db;
              });
            let moved = false;
            for (const alt of otherBots) {
              const altStep = this.bfsNextStep(creeper, alt);
              if (altStep) {
                creeper.prevX = creeper.x;
                creeper.prevY = creeper.y;
                creeper.x = altStep[0];
                creeper.y = altStep[1];
                moved = true;
                break;
              }
            }
            // All BFS failed — random wander, prefer not backtracking
            if (!moved) {
              const dirs: [number, number][] = [[1,0],[-1,0],[0,1],[0,-1]];
              for (let i = dirs.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [dirs[i], dirs[j]] = [dirs[j], dirs[i]];
              }
              // Filter out previous position to avoid oscillation
              const candidates: [number, number][] = [];
              const fallback: [number, number][] = [];
              for (const [mx, my] of dirs) {
                const nx = creeper.x + mx;
                const ny = creeper.y + my;
                const nk = this.key(nx, ny);
                if (this.walls.has(nk)) continue;
                if (this.obstacles.has(nk)) continue;
                if (this.creepers.some(c => c.alive && c.id !== creeper.id && c.x === nx && c.y === ny)) continue;
                if (nx === creeper.prevX && ny === creeper.prevY) {
                  fallback.push([nx, ny]);
                } else {
                  candidates.push([nx, ny]);
                }
              }
              const pick = candidates.length > 0 ? candidates[0] : fallback[0];
              if (pick) {
                creeper.prevX = creeper.x;
                creeper.prevY = creeper.y;
                creeper.x = pick[0];
                creeper.y = pick[1];
              }
            }
          }
        }
      }
    }
  }

  /** BFS pathfinding: find next step from creeper toward target bot, navigating around walls.
   *  Returns [nx, ny] for the first step, or null if no path found (max 30 steps). */
  private bfsNextStep(creeper: Creeper, target: BotWrapper): [number, number] | null {
    const startKey = this.key(creeper.x, creeper.y);
    const goalKey = this.key(target.x, target.y);
    if (startKey === goalKey) return null;

    const creeperSet = new Set(
      this.creepers.filter(c => c.alive && c.id !== creeper.id).map(c => this.key(c.x, c.y))
    );

    const visited = new Set<string>();
    visited.add(startKey);
    // parent map: key → [parentX, parentY]
    const parent = new Map<string, [number, number]>();
    const queue: [number, number][] = [[creeper.x, creeper.y]];
    const dirs: [number, number][] = [[1,0],[-1,0],[0,1],[0,-1]];
    let depth = 0;
    let found = false;

    while (queue.length > 0 && depth < 30) {
      const levelSize = queue.length;
      for (let i = 0; i < levelSize; i++) {
        const [cx, cy] = queue.shift()!;
        for (const [dx, dy] of dirs) {
          const nx = cx + dx;
          const ny = cy + dy;
          const nk = this.key(nx, ny);
          if (visited.has(nk)) continue;
          if (this.walls.has(nk)) continue;
          if (this.obstacles.has(nk)) continue;
          if (creeperSet.has(nk)) continue;
          visited.add(nk);
          parent.set(nk, [cx, cy]);
          if (nk === goalKey || (nx === target.x && ny === target.y)) {
            found = true;
            // Trace back to find first step
            let traceX = nx, traceY = ny;
            while (true) {
              const p = parent.get(this.key(traceX, traceY));
              if (!p) return [traceX, traceY];
              if (p[0] === creeper.x && p[1] === creeper.y) return [traceX, traceY];
              traceX = p[0];
              traceY = p[1];
            }
          }
          queue.push([nx, ny]);
        }
      }
      if (found) break;
      depth++;
    }
    return null;
  }

  /** Creeper explodes — damages all bots within radius */
  private explodeCreeper(creeper: Creeper) {
    creeper.alive = false;
    const hits: string[] = [];
    for (const bot of this.bots) {
      if (!bot.alive) continue;
      const d = Math.abs(bot.x - creeper.x) + Math.abs(bot.y - creeper.y);
      if (d <= CREEPER_EXPLOSION_RADIUS) {
        // Damage falls off slightly with distance
        const dmg = d === 0 ? CREEPER_EXPLOSION_DMG : Math.round(CREEPER_EXPLOSION_DMG * (1 - d * 0.25));
        bot.applyDamage(dmg);
        bot.lastDamagedBy = `creeper_${creeper.id}`;
        hits.push(bot.id);
        this.events.push({ type: 'damage', attacker: `creeper_${creeper.id}`, target: bot.id, amount: dmg, pos: [bot.x, bot.y] });
        if (!bot.alive) this.eliminate(bot, `creeper explosion`);
      }
    }
    this.events.push({ type: 'creeper_explode', pos: [creeper.x, creeper.y], id: creeper.id, hits });
  }

  /** Called when a bot pushes into a creeper's cell — damages creeper */
  private damageCreeperAt(x: number, y: number, dmg: number, attacker: BotWrapper) {
    const creeper = this.creepers.find(c => c.alive && c.x === x && c.y === y);
    if (!creeper) return;
    // Being attacked always aggros the creeper
    creeper.state = 'aggro';
    creeper.targetBot = attacker.id;
    creeper.hp -= dmg;
    if (creeper.hp <= 0) {
      creeper.alive = false;
      this.events.push({ type: 'creeper_killed', pos: [x, y], id: creeper.id, killer: attacker.id });
      // Award XP for killing creeper
      const prevLevel = attacker.level;
      const xpGained = attacker.addXP(CREEPER_KILL_XP);
      if (xpGained > 0) {
        this.events.push({ type: 'xp_gain', bot: attacker.id, amount: xpGained, source: 'creeper_kill', pos: [attacker.x, attacker.y] });
      }
      if (attacker.didLevelUp(prevLevel)) {
        this.events.push({ type: 'level_up', bot: attacker.id, newLevel: attacker.level, bonus: attacker.lastLevelUpBonus, pos: [attacker.x, attacker.y] });
      }
    }
  }

  /** Magnet tick: pull nearest item 1 cell closer each turn */
  private magnetPullTick(bot: BotWrapper) {
    let bestKey = '' as string, bestDist = Infinity;
    let found = false;
    this.items.forEach((_, k) => {
      const [ix, iy] = k.split(',').map(Number);
      const d = dist(bot.x, bot.y, ix, iy);
      if (d < bestDist && d <= 6) { bestDist = d; bestKey = k; found = true; }
    });
    if (!found) return;
    const [ix, iy] = bestKey.split(',').map(Number);
    const dx = Math.sign(bot.x - ix), dy = Math.sign(bot.y - iy);
    const nx = ix + dx, ny = iy + dy;
    const nk = this.key(nx, ny);
    // Move item 1 cell closer (if not blocked)
    if (!this.walls.has(nk) && !this.obstacles.has(nk)) {
      const item = this.items.get(bestKey)!;
      this.items.delete(bestKey);
      // If item lands on bot, collect it
      if (nx === bot.x && ny === bot.y) {
        this.collectItem(bot, item, nk);
      } else {
        this.items.set(nk, item);
      }
    }
  }

  private applyPulse() {
    const cx = Math.floor(GRID_W / 2), cy = Math.floor(GRID_H / 2);
    for (const bot of this.bots) {
      if (!bot.alive) continue;
      const d = dist(bot.x, bot.y, cx, cy);
      if (Math.abs(d - this.pulseRadius) < 1.5) {
        // Check wall block
        let blocked = false;
        const steps = Math.ceil(d);
        for (let s = 1; s <= steps; s++) {
          const t = s / steps;
          const wx = Math.round(cx + (bot.x - cx) * t);
          const wy = Math.round(cy + (bot.y - cy) * t);
          if (this.walls.has(this.key(wx, wy))) { blocked = true; break; }
        }
        if (!blocked) {
          // Python uses flat PULSE_DAMAGE per tick
          const dmg = Math.max(1, Math.round(PULSE_BASE_DMG * 10));
          bot.applyDamage(dmg);
          this.events.push({ type: 'pulse_damage', bot: bot.id, amount: dmg });
          if (!bot.alive) this.eliminate(bot, 'pulse');
        }
      }
    }
  }

  private eliminate(bot: BotWrapper, cause: string) {
    this.botsAlive = this.bots.filter(b => b.alive).length;
    bot.placement = this.botsAlive + 1;
    bot.elimination_turn = this.turn;
    // Credit kill to last damager if cause is environmental
    let killer = cause;
    if ((cause === 'zone' || cause === 'pulse' || cause === 'pit') && bot.lastDamagedBy) {
      const attacker = this.bots.find(b => b.id === bot.lastDamagedBy);
      if (attacker && attacker.alive) {
        attacker.kills++;
        this.awardKillXP(attacker, bot);
        killer = `${cause} (assist: ${bot.lastDamagedBy})`;
      }
    }
    this.eliminations.push({ turn: this.turn, bot: bot.id, cause: killer });
    this.events.push({ type: 'kill', killer, victim: bot.id, pos: [bot.x, bot.y] });
  }

  // ━━━ Ghast Enemy Processing ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  
  private processGhasts() {
    for (const ghast of this.ghasts) {
      if (!ghast.alive) continue;
      
      if (ghast.fireCooldown > 0) ghast.fireCooldown--;
      ghast.moveTimer = (ghast.moveTimer ?? 0) + 1;
      
      // Find nearest alive bot (always, no range limit)
      let nearestBot: BotWrapper | null = null;
      let minDist = Infinity;
      
      for (const bot of this.bots) {
        if (!bot.alive) continue;
        const dist = Math.sqrt((ghast.x - bot.x) ** 2 + (ghast.y - bot.y) ** 2);
        if (dist < minDist) {
          minDist = dist;
          nearestBot = bot;
        }
      }
      
      if (nearestBot) {
        ghast.targetBot = nearestBot.id;
        
        // Only move if NOT within attack range (stop at GHAST_ATTACK_RANGE to shoot)
        if (minDist > GHAST_ATTACK_RANGE && ghast.moveTimer >= GHAST_MOVE_INTERVAL) {
          ghast.moveTimer = 0;
          const dx = nearestBot.x - ghast.x;
          const dy = nearestBot.y - ghast.y;
          let moveX = 0, moveY = 0;
          
          // Move along the dominant axis
          if (Math.abs(dx) >= Math.abs(dy)) {
            moveX = dx > 0 ? 1 : (dx < 0 ? -1 : 0);
          } else {
            moveY = dy > 0 ? 1 : (dy < 0 ? -1 : 0);
          }
          // Requested behavior: flip when moving right (+x), keep base orientation when moving left (-x)
          if (moveX > 0) ghast.facing = -1;
          else if (moveX < 0) ghast.facing = 1;
          
          const nx = ghast.x + moveX;
          const ny = ghast.y + moveY;
          
          // Ghast phases through walls - only check bounds
          if (nx >= 0 && nx < GRID_W && ny >= 0 && ny < GRID_H) {
            ghast.x = nx;
            ghast.y = ny;
          }
        }
        
        // Shoot fireball if cooldown ready and target is in attack radius
        const shotDx = nearestBot.x - ghast.x;
        const shotDy = nearestBot.y - ghast.y;
        const shotDist = Math.sqrt(shotDx * shotDx + shotDy * shotDy);
        if (ghast.fireCooldown <= 0 && shotDist > 0) {
          // Normalize direction vector so fireball speed is consistent
          const dirX = shotDx / shotDist;
          const dirY = shotDy / shotDist;
          
          const projectile: Projectile = {
            id: this.nextProjectileId++,
            // Spawn exactly at ghast center
            x: ghast.x,
            y: ghast.y,
            vx: dirX * GHAST_FIREBALL_SPEED,
            vy: dirY * GHAST_FIREBALL_SPEED,
            damage: GHAST_FIREBALL_DAMAGE,
            ownerId: `ghast_${ghast.id}`,
            age: 0,
            passThroughWalls: true,
            visualKind: 'fireball',
          };
          this.projectiles.push(projectile);
          ghast.fireCooldown = GHAST_FIRE_RATE;
          this.events.push({
            type: 'fireball_shot',
            ghastId: ghast.id,
            startPos: [ghast.x, ghast.y],
            targetPos: [nearestBot.x, nearestBot.y],
          });
        }
      } else {
        // No targets alive - patrol randomly
        ghast.targetBot = null;
        if (ghast.moveTimer >= GHAST_MOVE_INTERVAL) {
          ghast.moveTimer = 0;
          if (Math.random() < 0.25) {
            const dirs: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
            ghast.patrolDirection = dirs[Math.floor(Math.random() * dirs.length)];
          }
          
          const [dx, dy] = ghast.patrolDirection;
          const nx = ghast.x + dx;
          const ny = ghast.y + dy;
          
          if (nx >= 0 && nx < GRID_W && ny >= 0 && ny < GRID_H) {
            ghast.x = nx;
            ghast.y = ny;
          }
        }
      }
    }
  }

  // ━━━ Spider Enemy Processing ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  
  private processSpiders() {
    for (const spider of this.spiders) {
      if (!spider.alive) continue;
      
      spider.attackCooldown = Math.max(0, spider.attackCooldown - 1);
      spider.moveTimer++;
      
      // Find nearest alive bot
      let nearestBot: BotWrapper | null = null;
      let minDist = Infinity;
      
      for (const bot of this.bots) {
        if (!bot.alive) continue;
        const dist = Math.sqrt((spider.x - bot.x) ** 2 + (spider.y - bot.y) ** 2);
        if (dist < minDist) {
          minDist = dist;
          nearestBot = bot;
        }
      }
      
      if (nearestBot) {
        spider.targetBot = nearestBot.id;
        
        // Check if adjacent (melee range)
        const dx = Math.abs(spider.x - nearestBot.x);
        const dy = Math.abs(spider.y - nearestBot.y);
        const adjacent = (dx === 1 && dy === 0) || (dx === 0 && dy === 1);
        
        if (adjacent && spider.attackCooldown === 0) {
          // Melee attack with poison
          const dmg = nearestBot.applyDamage(SPIDER_MELEE_DAMAGE);
          nearestBot.lastDamagedBy = `spider_${spider.id}`;
          
          // Apply poison
          nearestBot.poison = {
            duration: SPIDER_POISON_DURATION,
            tickInterval: SPIDER_POISON_TICK_INTERVAL,
            nextTick: SPIDER_POISON_TICK_INTERVAL,
            damage: SPIDER_POISON_DAMAGE,
            sourceId: `spider_${spider.id}`,
          };
          
          spider.attackCooldown = SPIDER_ATTACK_COOLDOWN;
          this.events.push({
            type: 'poison_applied',
            spiderId: spider.id,
            target: nearestBot.id,
            pos: [spider.x, spider.y],
          });
          this.events.push({
            type: 'damage',
            attacker: `spider_${spider.id}`,
            target: nearestBot.id,
            amount: dmg,
            pos: [nearestBot.x, nearestBot.y],
          });
          
          if (!nearestBot.alive) this.eliminate(nearestBot, `spider_${spider.id}`);
        } else if (spider.moveTimer >= SPIDER_MOVE_INTERVAL) {
          // Move toward target
          spider.moveTimer = 0;
          const moveX = Math.sign(nearestBot.x - spider.x);
          const moveY = Math.sign(nearestBot.y - spider.y);
          
          // Zigzag: prioritize one axis randomly
          let nx = spider.x, ny = spider.y;
          if (moveX !== 0 && moveY !== 0) {
            if (Math.random() < 0.5) {
              nx += moveX;
            } else {
              ny += moveY;
            }
          } else if (moveX !== 0) {
            nx += moveX;
          } else if (moveY !== 0) {
            ny += moveY;
          }
          
          if (nx >= 0 && nx < GRID_W && ny >= 0 && ny < GRID_H &&
              !this.walls.has(this.key(nx, ny)) &&
              !this.obstacles.has(this.key(nx, ny)) &&
              !this.bots.some(b => b.alive && b.x === nx && b.y === ny) &&
              !this.spiders.some(sp => sp.alive && sp.id !== spider.id && sp.x === nx && sp.y === ny) &&
              !this.creepers.some(c => c.alive && c.x === nx && c.y === ny) &&
              !this.ghasts.some(g => g.alive && g.x === nx && g.y === ny)) {
            spider.x = nx;
            spider.y = ny;
          }
        }
      }
    }
  }

  private fireAetherRelicBolt(bot: BotWrapper, dir: Dir) {
    if (!bot.hasAetherRelic || bot.aetherBoltCooldown > 0) return;
    const [dx, dy] = DIR_DELTA[dir];
    this.projectiles.push({
      id: this.nextProjectileId++,
      x: bot.x + 0.5,
      y: bot.y + 0.5,
      vx: dx * AETHER_BOLT_SPEED,
      vy: dy * AETHER_BOLT_SPEED,
      damage: AETHER_BOLT_DAMAGE,
      ownerId: bot.id,
      age: 0,
      passThroughWalls: true,
      hitsGhastsOnly: true,
      visualKind: 'aether_relic',
    });
    bot.aetherBoltCooldown = AETHER_BOLT_COOLDOWN_TURNS;
  }

  private cardinalTowardTarget(fx: number, fy: number, tx: number, ty: number): Dir {
    const dx = tx - fx;
    const dy = ty - fy;
    if (dx === 0 && dy === 0) return 'RIGHT';
    if (Math.abs(dx) >= Math.abs(dy)) {
      return dx > 0 ? 'RIGHT' : 'LEFT';
    }
    return dy > 0 ? 'DOWN' : 'UP';
  }

  /** Any bot with the relic shoots at the nearest ghast in range when off cooldown. */
  private processAetherRelicAutoFire() {
    if (!this.isEnemyTypeEnabled('ghast')) return;
    for (const bot of this.bots) {
      if (!bot.alive || !bot.hasAetherRelic || bot.aetherBoltCooldown > 0) continue;
      let best: Ghast | null = null;
      let bestD = Infinity;
      for (const g of this.ghasts) {
        if (!g.alive) continue;
        const d = Math.abs(g.x - bot.x) + Math.abs(g.y - bot.y);
        if (d <= AETHER_AUTO_FIRE_RANGE && d < bestD) {
          bestD = d;
          best = g;
        }
      }
      if (!best) continue;
      const dir = this.cardinalTowardTarget(bot.x, bot.y, best.x, best.y);
      this.fireAetherRelicBolt(bot, dir);
    }
  }

  /** Relic bolt hits a ghast; handles kill rewards. */
  private damageGhastFromRelicBolt(ghast: Ghast, damage: number, attackerBotId: string, projectileId: number, hitPos: [number, number]): void {
    ghast.hp -= damage;
    this.events.push({
      type: 'fireball_hit',
      projectileId,
      target: `ghast_${ghast.id}`,
      pos: hitPos,
      damage,
    });
    this.events.push({
      type: 'damage',
      attacker: attackerBotId,
      target: `ghast_${ghast.id}`,
      amount: damage,
      pos: hitPos,
    });
    if (ghast.hp <= 0) {
      ghast.alive = false;
      const attacker = this.bots.find(b => b.id === attackerBotId);
      if (attacker && attacker.alive) {
        const prevLevel = attacker.level;
        attacker.health = Math.min(START_HP, attacker.health + GHAST_KILL_REWARD);
        const xp = attacker.addXP(GHAST_KILL_XP);
        this.events.push({
          type: 'xp_gain',
          bot: attacker.id,
          amount: xp,
          source: 'ghast_kill',
          pos: hitPos,
        });
        if (attacker.didLevelUp(prevLevel)) {
          this.events.push({ type: 'level_up', bot: attacker.id, newLevel: attacker.level, bonus: attacker.lastLevelUpBonus, pos: hitPos });
        }
      }
      this.events.push({
        type: 'enemy_killed',
        enemyType: 'ghast',
        pos: hitPos,
        id: ghast.id,
        killer: attackerBotId,
      });
    }
  }

  private relicBoltHitsGhast(
    projectile: Projectile,
    prevX: number,
    prevY: number,
    gx: number,
    gy: number,
  ): boolean {
    const speed = Math.sqrt(projectile.vx * projectile.vx + projectile.vy * projectile.vy);
    for (const ghast of this.ghasts) {
      if (!ghast.alive) continue;
      if (ghast.x === gx && ghast.y === gy) {
        this.damageGhastFromRelicBolt(ghast, projectile.damage, projectile.ownerId, projectile.id, [gx, gy]);
        return true;
      }
      if (speed > 0.5) {
        const tcx = ghast.x + 0.5;
        const tcy = ghast.y + 0.5;
        const pdx = projectile.x - prevX;
        const pdy = projectile.y - prevY;
        const fx = prevX - tcx;
        const fy = prevY - tcy;
        const a = pdx * pdx + pdy * pdy;
        const b = 2 * (fx * pdx + fy * pdy);
        const c = fx * fx + fy * fy - 0.7 * 0.7;
        const discriminant = b * b - 4 * a * c;
        if (discriminant >= 0 && a > 0) {
          const t1 = (-b - Math.sqrt(discriminant)) / (2 * a);
          const t2 = (-b + Math.sqrt(discriminant)) / (2 * a);
          if ((t1 >= 0 && t1 <= 1) || (t2 >= 0 && t2 <= 1)) {
            this.damageGhastFromRelicBolt(ghast, projectile.damage, projectile.ownerId, projectile.id, [ghast.x, ghast.y]);
            return true;
          }
        }
      }
    }
    return false;
  }

  // ━━━ Projectile Updates ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  
  private updateProjectiles() {
    const toRemove: number[] = [];
    
    for (const projectile of this.projectiles) {
      // Skip movement on the turn the projectile was created (age=0)
      // This ensures the fireball visually originates from the ghast position
      if (projectile.age === 0) {
        projectile.age++;
        continue;
      }
      
      // Store previous position for line-of-sight collision
      const prevX = projectile.x;
      const prevY = projectile.y;
      
      // Move projectile
      projectile.x += projectile.vx;
      projectile.y += projectile.vy;
      projectile.age++;
      
      const gx = Math.floor(projectile.x);
      const gy = Math.floor(projectile.y);
      
      // Check out of bounds
      if (gx < 0 || gx >= GRID_W || gy < 0 || gy >= GRID_H) {
        toRemove.push(projectile.id);
        continue;
      }
      
      // Check wall collision (unless projectile phases through walls)
      if (!projectile.passThroughWalls && this.walls.has(this.key(gx, gy))) {
        toRemove.push(projectile.id);
        continue;
      }

      if (projectile.hitsGhastsOnly) {
        if (this.relicBoltHitsGhast(projectile, prevX, prevY, gx, gy)) {
          toRemove.push(projectile.id);
        } else if (projectile.age > 45) {
          toRemove.push(projectile.id);
        }
        continue;
      }
      
      // Check bot collision along the entire path (line-of-sight)
      let hit = false;
      for (const bot of this.bots) {
        if (!bot.alive) continue;
        
        // Check if bot is at current position
        if (bot.x === gx && bot.y === gy) {
          const dmg = bot.applyDamage(projectile.damage);
          bot.lastDamagedBy = projectile.ownerId;
          this.events.push({
            type: 'fireball_hit',
            projectileId: projectile.id,
            target: bot.id,
            pos: [gx, gy],
            damage: dmg,
          });
          this.events.push({
            type: 'damage',
            attacker: projectile.ownerId,
            target: bot.id,
            amount: dmg,
            pos: [gx, gy],
          });
          
          if (!bot.alive) this.eliminate(bot, projectile.ownerId);
          toRemove.push(projectile.id);
          hit = true;
          break;
        }
        
        // Also check cells along the path for fast projectiles
        // Use simple line intersection check
        const speed = Math.sqrt(projectile.vx * projectile.vx + projectile.vy * projectile.vy);
        if (speed > 0.5) {
          // Check if bot was along the path from prevX,prevY to current x,y
          const botCenterX = bot.x + 0.5;
          const botCenterY = bot.y + 0.5;
          const dx = projectile.x - prevX;
          const dy = projectile.y - prevY;
          const fx = prevX - botCenterX;
          const fy = prevY - botCenterY;
          
          // Distance from line to bot center
          const a = dx * dx + dy * dy;
          const b = 2 * (fx * dx + fy * dy);
          const c = fx * fx + fy * fy - 0.7 * 0.7; // 0.7 = hit radius
          
          const discriminant = b * b - 4 * a * c;
          if (discriminant >= 0 && a > 0) {
            const t1 = (-b - Math.sqrt(discriminant)) / (2 * a);
            const t2 = (-b + Math.sqrt(discriminant)) / (2 * a);
            // Check if intersection is within the path segment
            if ((t1 >= 0 && t1 <= 1) || (t2 >= 0 && t2 <= 1)) {
              const dmg = bot.applyDamage(projectile.damage);
              bot.lastDamagedBy = projectile.ownerId;
              this.events.push({
                type: 'fireball_hit',
                projectileId: projectile.id,
                target: bot.id,
                pos: [bot.x, bot.y],
                damage: dmg,
              });
              this.events.push({
                type: 'damage',
                attacker: projectile.ownerId,
                target: bot.id,
                amount: dmg,
                pos: [bot.x, bot.y],
              });
              
              if (!bot.alive) this.eliminate(bot, projectile.ownerId);
              toRemove.push(projectile.id);
              hit = true;
              break;
            }
          }
        }
      }
      
      if (hit) continue;
      
      // Remove old projectiles
      if (projectile.age > 30) {
        toRemove.push(projectile.id);
      }
    }
    
    this.projectiles = this.projectiles.filter(p => !toRemove.includes(p.id));
  }

  // ━━━ Poison Effect Processing ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  
  private processPoisonEffects() {
    for (const bot of this.bots) {
      if (!bot.alive || !bot.poison) continue;
      
      bot.poison.nextTick--;
      
      if (bot.poison.nextTick <= 0) {
        const dmg = bot.applyDamage(bot.poison.damage);
        bot.lastDamagedBy = bot.poison.sourceId;
        this.events.push({
          type: 'damage',
          attacker: bot.poison.sourceId,
          target: bot.id,
          amount: dmg,
          pos: [bot.x, bot.y],
        });
        bot.poison.nextTick = bot.poison.tickInterval;
        
        if (!bot.alive) this.eliminate(bot, bot.poison.sourceId);
      }
      
      bot.poison.duration--;
      if (bot.poison.duration <= 0) {
        bot.poison = null;
      }
    }
  }

  // Check damage to enemies from bot attacks
  private damageEnemyAt(x: number, y: number, damage: number, attackerId: string): boolean {
    // Check ghasts
    for (const ghast of this.ghasts) {
      if (ghast.alive && ghast.x === x && ghast.y === y) {
        ghast.hp -= damage;
        this.events.push({
          type: 'damage',
          attacker: attackerId,
          target: `ghast_${ghast.id}`,
          amount: damage,
          pos: [x, y],
        });
        
        if (ghast.hp <= 0) {
          ghast.alive = false;
          const attacker = this.bots.find(b => b.id === attackerId);
          if (attacker && attacker.alive) {
            attacker.health = Math.min(START_HP, attacker.health + GHAST_KILL_REWARD);
            const xp = attacker.addXP(GHAST_KILL_XP);
            this.events.push({
              type: 'xp_gain',
              bot: attacker.id,
              amount: xp,
              source: 'ghast_kill',
              pos: [x, y],
            });
          }
          this.events.push({
            type: 'enemy_killed',
            enemyType: 'ghast',
            pos: [x, y],
            id: ghast.id,
            killer: attackerId,
          });
        }
        return true;
      }
    }
    
    // Check spiders
    for (const spider of this.spiders) {
      if (spider.alive && spider.x === x && spider.y === y) {
        spider.hp -= damage;
        this.events.push({
          type: 'damage',
          attacker: attackerId,
          target: `spider_${spider.id}`,
          amount: damage,
          pos: [x, y],
        });
        
        if (spider.hp <= 0) {
          spider.alive = false;
          const attacker = this.bots.find(b => b.id === attackerId);
          if (attacker && attacker.alive) {
            attacker.health = Math.min(START_HP, attacker.health + SPIDER_KILL_REWARD);
            // Cleanse poison if this spider poisoned the attacker
            if (attacker.poison && attacker.poison.sourceId === `spider_${spider.id}`) {
              attacker.poison = null;
            }
            const xp = attacker.addXP(SPIDER_KILL_XP);
            this.events.push({
              type: 'xp_gain',
              bot: attacker.id,
              amount: xp,
              source: 'spider_kill',
              pos: [x, y],
            });
          }
          this.events.push({
            type: 'enemy_killed',
            enemyType: 'spider',
            pos: [x, y],
            id: spider.id,
            killer: attackerId,
          });
        }
        return true;
      }
    }
    
    return false;
  }

  // ── Capture frame ─────────────────────────────────────────────
  public captureFrame(): GameFrame {
    const obsObj: Record<string, { type: string; hp: number; direction?: string }> = {};
    this.obstacles.forEach((v, k) => {
      obsObj[k] = { type: v.type, hp: v.hp, ...(v.direction ? { direction: v.direction } : {}) };
    });
    const itemsObj: Record<string, { type: string }> = {};
    this.items.forEach((v, k) => { itemsObj[k] = { type: v.type }; });
    const { x: centerX, y: centerY } = this.getDangerZoneCenter();
    const radius = this.getDangerSafeRadius();

    return {
      dangerZone: {
        cx: centerX,
        cy: centerY,
        safeRadius: radius,
      },
      turn: this.turn,
      bots: this.bots.map(b => b.frame()),
      obstacles: obsObj,
      items: itemsObj,
      walls: [...this.walls].map(k => k.split(',').map(Number) as [number, number]),
      bounds: { ...this.bounds },
      pulse: { active: this.pulseActive, radius: this.pulseRadius },
      events: [...this.events],
      creepers: this.creepers.filter(c => c.alive).map(c => ({
        id: c.id, x: c.x, y: c.y, hp: c.hp, fuse: c.fuse, alive: c.alive, state: c.state,
      })),
      ghasts: this.ghasts.filter(g => g.alive).map(g => ({
        id: g.id, x: g.x, y: g.y, hp: g.hp, maxHp: g.maxHp, alive: g.alive, facing: g.facing,
      })),
      spiders: this.spiders.filter(sp => sp.alive).map(sp => ({
        id: sp.id, x: sp.x, y: sp.y, hp: sp.hp, maxHp: sp.maxHp, alive: sp.alive,
      })),
      bombs: this.bombs.map(b => ({ id: b.id, x: b.x, y: b.y, fuse: b.fuse, isBlessed: b.isBlessed })),
      projectiles: this.projectiles.map(p => ({
        id: p.id,
        x: p.x,
        y: p.y,
        angle: Math.atan2(p.vy, p.vx) * 180 / Math.PI,
        ...(p.visualKind ? { kind: p.visualKind } : {}),
      })),
      phase: this.cfg.spawnMode ? 'spawn' : 'battle',
      tunnel: this.tunnelPos ? { x: this.tunnelPos.x, y: this.tunnelPos.y } : undefined,
      burningGround: [...this.burningGround.entries()].map(([pos, v]) => ({ pos, turnsLeft: v.turnsLeft })),
      stormZones: this.stormZones.map(z => ({ cx: z.cx, cy: z.cy, radius: z.radius, turnsLeft: z.turnsLeft })),
      tempWalls: [...this.tempWalls.keys()].map(k => k.split(',').map(Number) as [number, number]),
      lavaEventActive: this.lavaEventActive,
      hotZone: this.hotZone ? { x: this.hotZone.x, y: this.hotZone.y, radius: this.hotZone.radius } : null,
      noiseBeacons: this.noiseBeacons.map(n => ({ x: n.x, y: n.y, strength: n.strength, turnsLeft: n.turnsLeft })),
      spiritBomb: this.spiritBombPhase !== 'inactive' ? {
        active: this.spiritBombPhase !== 'done',
        phase: this.spiritBombPhase,
        chargeProgress: this.spiritBombPhase === 'charging'
          ? 1 - (this.spiritBombTurnsLeft / SPIRIT_BOMB_CHARGE_TURNS)
          : (this.spiritBombPhase === 'throwing' ? 1 - (this.spiritBombTurnsLeft / SPIRIT_BOMB_THROW_TURNS) : 1),
        centerX: Math.floor(GRID_W * 0.15),
        centerY: 0,
        owner: this.spiritBombOwner ?? '',
      } : undefined,
    };
  }

  // ── Run ───────────────────────────────────────────────────────
  runFull(captureEvery = 2): GameResult {
    this.botsAlive = this.bots.length;
    this.frames.push(this.captureFrame()); // initial state

    const maxTurns = this.cfg.maxTurns;
    while (this.turn < maxTurns && !this.botExitedTunnel) {
      // In spawn mode: continue while bot is alive (single bot, no botsAlive>1 check)
      // In battle mode: continue while multiple bots alive
      if (this.cfg.spawnMode) {
        if (!this.bots.some(b => b.alive)) break;
      } else {
        if (this.botsAlive <= 1) break;
      }

      this.processTurn();
      const hasCriticalReplayEvent = this.events.some((evt) => {
        if (evt.type === 'bomb_spawn' || evt.type === 'bomb_explode') return true;
        if (evt.type === 'fireball_shot') return true;  // Capture frame when ghast fires
        if (evt.type === 'fireball_hit') return true;
        if (evt.type === 'spirit_bomb_charge' || evt.type === 'spirit_bomb_throw' || evt.type === 'spirit_bomb_explode') return true;
        return evt.type === 'damage' && evt.attacker === 'floor_is_lava';
      });
      const hasActiveProjectiles = this.projectiles.length > 0;
      if (this.turn % captureEvery === 0 || hasCriticalReplayEvent || hasActiveProjectiles || this.botsAlive <= 1 || this.botExitedTunnel) {
        this.frames.push(this.captureFrame());
      }
    }

    // Assign placement to survivors
    const living = this.bots.filter(b => b.alive);
    living.sort((a, b) => b.health - a.health);
    living.forEach((b, i) => { if (b.placement === null) b.placement = i + 1; });

    const results: BotResult[] = this.bots
      .slice()
      .sort((a, b) => (a.placement ?? 999) - (b.placement ?? 999))
      .map(b => ({
        id: b.id, placement: b.placement!, health: Math.round(b.health),
        kills: b.kills, damage_dealt: Math.round(b.damage_dealt),
        pushes: b.pushes, items_collected: b.items_collected,
        elimination_turn: b.elimination_turn,
        survived_turns: b.elimination_turn ?? this.turn,
        color: b.color,
        xp: b.xp, level: b.level,
      }));

    const bombDebugEndTurn =
      this.lastBombExplodeTurn ??
      (this.bombSpawnTurns.length > 0
        ? this.bombSpawnTurns[this.bombSpawnTurns.length - 1] + BOMB_FUSE_TURNS
        : null);

    const liveEventDebug: LiveEventDebug = {
      type: this.liveEventType,
      startTurn: this.scheduledLiveEventStartTurn,
      endTurn: this.liveEventType === 'bomb' ? bombDebugEndTurn : this.scheduledLiveEventEndTurn,
      pulseBurstLimit: this.pulseBurstLimit,
      pulseBurstsTriggered: this.pulseBurstsTriggered,
      pulseBurstStartTurns: [...this.pulseBurstStartTurns],
      bombSpawnLimit: this.cfg.maxBombSpawns,
      bombSpawnsTriggered: this.bombSpawnsTriggered,
      bombSpawnTurns: [...this.bombSpawnTurns],
      lavaActivatedTurn: this.lavaActivatedTurn,
      lavaEndedTurn: this.lavaEndedTurn,
    };

    return {
      frames: this.frames,
      results,
      total_turns: this.turn,
      eliminations: this.eliminations,
      botErrors: this.botErrors.length > 0 ? this.botErrors : undefined,
      liveEventDebug,
    };
  }
}

// ── Tournament Game — Spawn Phase + Main Battle ────────────────
export const SPAWN_MAX_TURNS = 200;
const SPAWN_SHRINK_START = 60;
const SPAWN_SHRINK_INTERVAL = 8;
const SPAWN_ITEM_COUNT = 10;
const SPAWN_TREASURE_COUNT = 4;
const SPAWN_EXP_BOTTLE_COUNT = 3;
const SPAWN_CREEPER_COUNT = 3;
const MAIN_MATCH_MAX_TURNS = 2400;  // 2-minute cap at 0.5x playback speed

/**
 * Convert a target playback duration (seconds) to a max-turns value.
 * The GameRenderer plays at ~10 FPS and we capture every 2 turns,
 * so 1 second ≈ 20 turns of simulation.
 */
export function playbackSecondsToMaxTurns(seconds: number): number {
  return Math.max(100, Math.round(seconds * 20));
}

export class TournamentGame {
  /**
   * Run a full tournament match:
   * 1. Each bot gets a private spawn map to level up
   * 2. Bots transfer to main map with earned XP/level/health
   * 3. Main battle royale plays out
   */
  static run(botEntries: { code: string; botId: string }[]): TournamentGameResult {
    const spawn = TournamentGame.runSpawnPhase(botEntries);
    const result = TournamentGame.runMainBattle(botEntries, spawn.spawnStates);
    return {
      mainFrames: result.mainFrames,
      spawnFrames: spawn.spawnFrames,
      results: result.results,
      total_turns: result.total_turns,
      eliminations: result.eliminations,
    };
  }

  /** Phase 1 only: run spawn maps for all bots, return frames + states */
  static runSpawnPhase(
    botEntries: { code: string; botId: string }[],
    carriedLevels?: Record<string, { xp: number; level: number; armorReduction: number; pushDmgMult: number }>,
    spawnConfig?: Partial<HeadlessGameConfig>,
  ): {
    spawnFrames: Record<string, GameFrame[]>;
    spawnStates: Record<string, SpawnPhaseResult>;
  } {
    const spawnFrames: Record<string, GameFrame[]> = {};
    const spawnStates: Record<string, SpawnPhaseResult> = {};
    const spawnPointSource = spawnConfig?.fixedLayout?.spawnPoints?.[0] ?? spawnConfig?.tunnelPos ?? { x: GRID_W - 2, y: Math.floor(GRID_H / 2) };
    const spawnPoint = {
      x: Math.max(1, Math.min(spawnPointSource.x, GRID_W - 2)),
      y: Math.max(1, Math.min(spawnPointSource.y, GRID_H - 2)),
    };

    for (const entry of botEntries) {
      const spawnGame = new HeadlessGame({
        ...spawnConfig,
        spawnMode: true,
        tunnelPos: spawnPoint,
        maxTurns: SPAWN_MAX_TURNS,
        itemCount: SPAWN_ITEM_COUNT,
        treasureCount: SPAWN_TREASURE_COUNT,
        expBottleCount: SPAWN_EXP_BOTTLE_COUNT,
        creeperCount: SPAWN_CREEPER_COUNT,
        shrinkStart: SPAWN_SHRINK_START,
        shrinkInterval: SPAWN_SHRINK_INTERVAL,
        noPulse: true,
        lavaEventActive: false,
        bombEventActive: false,
      });

      // If carried levels exist for this bot, add with state so spawn starts at carried level
      const carried = carriedLevels?.[entry.botId];
      if (carried) {
        spawnGame.addBotFromCodeWithState(entry.code, entry.botId, {
          xp: carried.xp,
          level: carried.level,
          health: START_HP,   // health resets between rounds
          shieldHp: 0,        // shield resets between rounds
          buffs: {},           // buffs reset between rounds
          armorReduction: carried.armorReduction,
          pushDmgMult: carried.pushDmgMult,
        }, spawnPoint);
      } else {
        spawnGame.addBotFromCode(entry.code, entry.botId, spawnPoint);
      }
      spawnGame.runFull(2);

      const botState = spawnGame.getBotState();
      if (botState) {
        spawnFrames[entry.botId] = compactFrames(botState.frames);
        spawnStates[entry.botId] = { ...botState, spawnPoint };
      }
    }

    return { spawnFrames, spawnStates };
  }

  /** Phase 2 only: run main battle with pre-built spawn states */
  static runMainBattle(
    botEntries: { code: string; botId: string }[],
    spawnStates: Record<string, SpawnPhaseResult>,
    maxTurns?: number,
    mainConfig?: Partial<HeadlessGameConfig>,
  ): { mainFrames: GameFrame[]; results: BotResult[]; total_turns: number; eliminations: { turn: number; bot: string; cause: string }[]; liveEventDebug?: LiveEventDebug } {
    const boundedMaxTurns = Math.max(100, Math.min(maxTurns ?? MAIN_MATCH_MAX_TURNS, MAIN_MATCH_MAX_TURNS));
    const layoutSpawnPoints = shuffled(mainConfig?.fixedLayout?.spawnPoints ?? []);
    const chosenSpawnPoints: { x: number; y: number }[] = [];
    const takenKeys = new Set<string>();
    const reservePoint = (point: { x: number; y: number }) => {
      const k = `${point.x},${point.y}`;
      if (takenKeys.has(k)) return false;
      takenKeys.add(k);
      chosenSpawnPoints.push(point);
      return true;
    };

    for (const point of layoutSpawnPoints) {
      if (chosenSpawnPoints.length >= botEntries.length) break;
      reservePoint({
        x: Math.max(1, Math.min(point.x, GRID_W - 2)),
        y: Math.max(1, Math.min(point.y, GRID_H - 2)),
      });
    }

    while (chosenSpawnPoints.length < botEntries.length) {
      let candidate: { x: number; y: number } | null = null;
      for (let attempt = 0; attempt < 500; attempt += 1) {
        const x = randInt(3, GRID_W - 4);
        const y = randInt(3, GRID_H - 4);
        const k = `${x},${y}`;
        if (takenKeys.has(k)) continue;
        candidate = { x, y };
        break;
      }
      if (!candidate) {
        throw new Error('Unable to assign unique spawn points for this match.');
      }
      reservePoint(candidate);
    }

    const mainGame = new HeadlessGame({
      ...mainConfig,
      maxTurns: boundedMaxTurns,
    });

    for (const [index, entry] of botEntries.entries()) {
      const spawnPoint = chosenSpawnPoints[index];
      const state = spawnStates[entry.botId];
      if (state) {
        mainGame.addBotFromCodeWithState(entry.code, entry.botId, {
          xp: state.botXP,
          level: state.botLevel,
          health: state.botHealth,
          shieldHp: state.botShieldHp,
          buffs: state.botBuffs,
          armorReduction: state.botArmorReduction,
          pushDmgMult: state.botPushDmgMult,
        }, spawnPoint);
      } else {
        mainGame.addBotFromCode(entry.code, entry.botId, spawnPoint);
      }
    }

    const mainResult = mainGame.runFull(2);

    return {
      mainFrames: compactFrames(mainResult.frames),
      results: mainResult.results,
      total_turns: mainResult.total_turns,
      eliminations: mainResult.eliminations,
      liveEventDebug: mainResult.liveEventDebug,
    };
  }

  /**
   * Generate "arrival" frames to prepend to the main battle.
   * Shows an empty arena with bots appearing one by one based on their spawn exit turn.
   * Bots that exit spawn earlier appear first on the main map.
   */
  static generateArrivalFrames(
    templateFrame: GameFrame,
    spawnStates: Record<string, SpawnPhaseResult>,
    forceDuration?: number,
  ): GameFrame[] {
    if (!templateFrame || Object.keys(spawnStates).length === 0) return [];

    // Sort bots by exit turn (earlier finishers appear first)
    const botExits = Object.entries(spawnStates)
      .map(([botId, state]) => ({ botId, exitTurn: state.exitTurn }))
      .sort((a, b) => a.exitTurn - b.exitTurn);

    const maxExit = Math.max(...botExits.map(b => b.exitTurn));
    // If forceDuration provided (e.g. max spawn frame count), use it so admin
    // arrival phase lasts exactly as long as the longest user spawn replay.
    // Otherwise fall back to the original heuristic.
    const arrivalDuration = forceDuration != null
      ? Math.max(1, forceDuration)
      : Math.max(30, Math.min(80, Math.round((maxExit - Math.min(...botExits.map(b => b.exitTurn))) / 2) + 30));

    const allBotFrames = templateFrame.bots;
    const botFrameMap = new Map(allBotFrames.map(b => [b.id, b]));

    const frames: GameFrame[] = [];
    for (let i = 0; i <= arrivalDuration; i++) {
      // Determine which bots have "arrived" by this frame
      const progress = maxExit > 0 ? (i / arrivalDuration) * maxExit : maxExit;
      const arrivedBotIds = new Set(
        botExits.filter(b => b.exitTurn <= progress).map(b => b.botId),
      );

      // Build list of visible bots: arrived bots show normally; others hidden
      const visibleBots = allBotFrames
        .filter(b => arrivedBotIds.has(b.id))
        .map(b => ({ ...b }));

      // Generate arrival events for bots appearing this frame
      const events: GameEvent[] = [];
      if (i > 0) {
        const prevProgress = maxExit > 0 ? ((i - 1) / arrivalDuration) * maxExit : maxExit;
        for (const be of botExits) {
          if (be.exitTurn <= progress && be.exitTurn > prevProgress) {
            const bf = botFrameMap.get(be.botId);
            if (bf) {
              events.push({ type: 'item_collect', bot: be.botId, itemType: 'portal_arrive', pos: [bf.x, bf.y] });
            }
          }
        }
      }

      frames.push({
        turn: i,
        bots: visibleBots,
        obstacles: { ...templateFrame.obstacles },
        items: { ...templateFrame.items },
        walls: [...templateFrame.walls],
        bounds: { ...templateFrame.bounds },
        dangerZone: { ...templateFrame.dangerZone },
        pulse: { active: false, radius: 0 },
        events,
        creepers: [...templateFrame.creepers],
        ghasts: [...templateFrame.ghasts],
        spiders: [...templateFrame.spiders],
        bombs: [...templateFrame.bombs],
        projectiles: [...templateFrame.projectiles],
        phase: 'battle',
        burningGround: [],
        stormZones: [],
        tempWalls: [],
        hotZone: templateFrame.hotZone ?? null,
        noiseBeacons: [],
      });
    }

    return frames;
  }
}
