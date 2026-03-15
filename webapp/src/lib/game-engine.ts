/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 *  Headless Game Engine — TypeScript port (no Python, no pygame)
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */

// ── Constants ───────────────────────────────────────────────────
const GRID_W = 59;
const GRID_H = 39;
const MAX_TURNS = 300;
const START_HP = 100;
const PUSH_DMG = 5;
const WALL_PUSH_DMG = 20;
const ROCK_PUSH_DMG = 15;
const PIT_DMG = 15;
const ZONE_DMG = 10;
const BUFF_DURATION = 12;
const DAMAGE_BUFF_MULT = 2.0;
const SPEED_BUFF_MOVES = 2;
const SHRINK_START = 100;
const SHRINK_INTERVAL = 40;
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

// ── Creeper System ─────────────────────────────────────────────
const CREEPER_HP = 5;  // dies in 1 push hit
const CREEPER_EXPLOSION_DMG = 25;
const CREEPER_EXPLOSION_RADIUS = 2;
const CREEPER_FUSE_TURNS = 3;       // ~1.5 sec at 2-turn capture rate
const CREEPER_MOVE_INTERVAL = 2;    // moves every 2 turns (slow)
const CREEPER_AGGRO_RANGE = 5;         // idle creepers aggro when a bot is within 5 Manhattan distance
const CREEPER_PATROL_RADIUS = 4;       // how far from spawn a creeper patrols
const CREEPER_PATROL_MOVE_INTERVAL = 3; // patrol moves every 3 turns (slower than aggro)
const CREEPER_INITIAL_COUNT = 4;
const CREEPER_KILL_XP = 15;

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

type ItemType = 'speed' | 'damage' | 'health' | 'shield' | 'magnet' | 'treasure' | 'exp_bottle';
interface Item { type: ItemType; }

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
  | { type: 'creeper_killed'; pos: [number, number]; id: number; killer: string };

// ── Exported frame / result types ───────────────────────────────
export interface BotFrame {
  id: string; x: number; y: number; health: number; shieldHp: number;
  color: [number, number, number]; alive: boolean;
  buffs: Record<string, number>; kills: number; stunned: boolean;
  xp: number; level: number; armor: number;
}

export interface GameFrame {
  turn: number;
  bots: BotFrame[];
  obstacles: Record<string, { type: string; hp: number; direction?: string }>;
  items: Record<string, { type: string }>;
  walls: [number, number][];
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  pulse: { active: boolean; radius: number };
  events: GameEvent[];
  creepers: CreeperFrame[];
  phase?: 'spawn' | 'battle';
  tunnel?: { x: number; y: number };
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
}

export interface TournamentGameResult {
  mainFrames: GameFrame[];
  spawnFrames: Record<string, GameFrame[]>;
  results: BotResult[];
  total_turns: number;
  eliminations: { turn: number; bot: string; cause: string }[];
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
  lastDamagedBy: string | null = null;

  // XP & Level system
  xp = 0;
  level = 1;
  armorReduction = 0;   // percentage of incoming damage absorbed (0.0 – 0.45)
  pushDmgMult = 1.0;
  lastLevelUpBonus = '';  // tracks what bonus was given on last level-up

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
        // Always apply armor & push damage
        this.armorReduction = XP_LEVELS[i].armorBonus;
        this.pushDmgMult = 1.0 + XP_LEVELS[i].damageBonus;

        // Health-based branching:
        if (this.health < START_HP) {
          // Not at full HP → heal +15 HP (capped at 100)
          const heal = Math.min(15, START_HP - this.health);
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
      this.buffs[key]--;
      if (this.buffs[key] <= 0) {
        // Clear shield when shield buff expires
        if (key === 'shield') this.shieldHp = 0;
        delete this.buffs[key];
      }
    }
  }

  applyDamage(amount: number): number {
    // Apply armor reduction from level
    if (this.armorReduction > 0) {
      amount = Math.max(1, Math.round(amount * (1 - this.armorReduction)));
    }
    if (this.shieldHp > 0) {
      const absorbed = Math.min(this.shieldHp, amount);
      this.shieldHp -= absorbed;
      amount -= absorbed;
    }
    this.health -= amount;
    if (this.health <= 0) { this.health = 0; this.alive = false; }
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
  private nextCreeperId = 1;

  // ── Pulse burst state ──
  private pulseWaveCount = 0;
  private pulseBetweenTimer = 0;
  private pulseCooldownTimer = 0;
  private pulsePhase: 'waiting' | 'wave' | 'between' | 'cooldown' = 'waiting';
  private pulseInitialDelay = PULSE_INTERVAL;

  // ── Spawn mode state ──
  private cfg: Required<HeadlessGameConfig>;
  private tunnelPos: { x: number; y: number } | null = null;
  private botExitedTunnel = false;
  private botErrors: { bot: string; turn: number; message: string }[] = [];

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
      ...config,
    };
    if (this.cfg.spawnMode && this.cfg.tunnelPos) {
      this.tunnelPos = this.cfg.tunnelPos;
    }
    this.generateWalls();
    this.generateObstacles();
    this.spawnItems(this.cfg.itemCount);
    this.spawnTreasures(this.cfg.treasureCount);
    this.spawnExpBottles(this.cfg.expBottleCount);
    this.spawnCreepers(this.cfg.creeperCount);
  }

  // ── Map generation ────────────────────────────────────────────
  private key(x: number, y: number) { return `${x},${y}`; }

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
    const types: ItemType[] = ['speed', 'damage', 'health', 'shield', 'magnet'];
    for (let i = 0; i < count; i++) {
      let x: number, y: number;
      do { x = randInt(2, GRID_W - 3); y = randInt(2, GRID_H - 3); }
      while (this.walls.has(this.key(x, y)) || this.obstacles.has(this.key(x, y)) || this.items.has(this.key(x, y)));
      this.items.set(this.key(x, y), { type: pick(types) });
    }
  }

  private spawnTreasures(count: number) {
    for (let i = 0; i < count; i++) {
      let x: number, y: number;
      do { x = randInt(2, GRID_W - 3); y = randInt(2, GRID_H - 3); }
      while (this.walls.has(this.key(x, y)) || this.obstacles.has(this.key(x, y)) || this.items.has(this.key(x, y)));
      this.items.set(this.key(x, y), { type: 'treasure' });
    }
  }

  private spawnExpBottles(count: number) {
    for (let i = 0; i < count; i++) {
      let x: number, y: number;
      do { x = randInt(2, GRID_W - 3); y = randInt(2, GRID_H - 3); }
      while (this.walls.has(this.key(x, y)) || this.obstacles.has(this.key(x, y)) || this.items.has(this.key(x, y)));
      this.items.set(this.key(x, y), { type: 'exp_bottle' });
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

  private findSpawn(): [number, number] {
    for (let attempt = 0; attempt < 500; attempt++) {
      const x = randInt(3, GRID_W - 4);
      const y = randInt(3, GRID_H - 4);
      const k = this.key(x, y);
      if (!this.walls.has(k) && !this.obstacles.has(k) &&
          !this.bots.some(b => b.x === x && b.y === y)) {
        return [x, y];
      }
    }
    return [Math.floor(GRID_W / 2), Math.floor(GRID_H / 2)];
  }

  // ── Add bots ──────────────────────────────────────────────────
  addBotFromCode(code: string, botId: string) {
    const brain = loadBotFromCode(code, botId);
    const color = BOT_COLORS[this.bots.length % BOT_COLORS.length];
    const bot = new BotWrapper(botId, brain, color);
    [bot.x, bot.y] = this.findSpawn();
    this.bots.push(bot);
  }

  addDefaultBots(count = 4) {
    const names = Object.keys(DEFAULT_BOT_CODES);
    for (let i = 0; i < Math.min(count, names.length); i++) {
      this.addBotFromCode(DEFAULT_BOT_CODES[names[i]], names[i]);
    }
  }

  /** Add a bot with pre-existing state from spawn phase */
  addBotFromCodeWithState(code: string, botId: string, state: {
    xp: number; level: number; health: number; shieldHp: number;
    buffs: Record<string, number>; armorReduction: number; pushDmgMult: number;
  }) {
    const brain = loadBotFromCode(code, botId);
    const color = BOT_COLORS[this.bots.length % BOT_COLORS.length];
    const bot = new BotWrapper(botId, brain, color);
    [bot.x, bot.y] = this.findSpawn();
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
    return {
      turn: this.turn,
      arenaSize: [GRID_W, GRID_H],
      arenaBounds: { minX: this.bounds.minX, maxX: this.bounds.maxX, minY: this.bounds.minY, maxY: this.bounds.maxY },
      walls: [...this.walls].map(k => k.split(',').map(Number) as [number, number]),
      obstacles: obsObj,
      items: itemsObj,
      pulse: { active: this.pulseActive, radius: this.pulseRadius, speed: PULSE_SPEED, damage: PULSE_BASE_DMG },
      phase: this.cfg.spawnMode ? 'spawn' as const : 'battle' as const,
      tunnel: this.tunnelPos ? { x: this.tunnelPos.x, y: this.tunnelPos.y } : undefined,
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
      },
      otherBots: this.bots
        .filter(b => b.alive && b.id !== bot.id)
        .map(b => ({
          id: b.id,
          position: [b.x, b.y],
          health: Math.round(b.health),
          buffs: { ...b.buffs },
          shieldHp: Math.round(b.shieldHp),
        })),
      creepers: this.creepers
        .filter(c => c.alive)
        .map(c => ({
          id: c.id,
          position: [c.x, c.y],
          hp: c.hp,
          fuse: c.fuse,
        })),
    };
  }

  // ── Core turn logic ───────────────────────────────────────────
  private processTurn() {
    this.turn++;
    this.events = [];

    // Tick buffs (but do NOT clear stun yet — stunned bots skip their turn)
    for (const bot of this.bots) {
      if (!bot.alive) continue;
      bot.tickBuffs();
      // Magnet buff: pull nearest item each turn
      if (bot.buffs.magnet && bot.buffs.magnet > 0) {
        this.magnetPullTick(bot);
      }
    }

    // Collect actions — stunned bots forced to STAY
    const actions = new Map<string, Action>();
    for (const bot of this.bots) {
      if (!bot.alive) continue;
      if (bot.stunned) {
        actions.set(bot.id, 'STAY');
        bot.stunned = false; // clear stun AFTER forcing STAY
        continue;
      }
      try {
        const gs = this.gameStateFor(bot);
        let action = bot.brain.takeTurn(gs);
        if (!VALID_ACTIONS.includes(action)) {
          this.botErrors.push({ bot: bot.id, turn: this.turn, message: `Invalid action returned: "${action}". Defaulting to STAY.` });
          action = 'STAY';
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
        this.pushBot(bot, dir);
      }
    }

    // Pulse — burst mechanic: 2 waves then random cooldown, repeat
    if (!this.cfg.noPulse) {
      switch (this.pulsePhase) {
        case 'waiting':
          if (this.turn >= this.pulseInitialDelay) {
            this.pulsePhase = 'wave';
            this.pulseActive = true;
            this.pulseRadius = 0;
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
              this.pulseCooldownTimer = randInt(40, 100);
              this.pulsePhase = 'cooldown';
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
          }
          break;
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

    // Zone damage
    for (const bot of this.bots) {
      if (!bot.alive) continue;
      if (bot.x < this.bounds.minX || bot.x > this.bounds.maxX ||
          bot.y < this.bounds.minY || bot.y > this.bounds.maxY) {
        bot.applyDamage(ZONE_DMG);
        this.events.push({ type: 'zone_damage', bot: bot.id, amount: ZONE_DMG });
        if (!bot.alive) this.eliminate(bot, 'zone');
      }
    }

    // Process creepers (move, fuse, explode)
    this.processCreepers();

    // Spawn items occasionally
    if (this.turn % 20 === 0) this.spawnItems(3);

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
  }

  private moveBot(bot: BotWrapper, dir: Dir) {
    const [dx, dy] = DIR_DELTA[dir];
    const steps = bot.buffs.speed ? SPEED_BUFF_MOVES : 1;
    for (let s = 0; s < steps; s++) {
      const nx = bot.x + dx, ny = bot.y + dy;
      const nk = this.key(nx, ny);
      if (this.walls.has(nk)) break;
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
        bot.applyDamage(PIT_DMG);
        bot.stunned = true;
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

  private slideOnIce(bot: BotWrapper, dir: Dir) {
    const [dx, dy] = DIR_DELTA[dir];
    for (let i = 0; i < 5; i++) {
      const nx = bot.x + dx, ny = bot.y + dy;
      const nk = this.key(nx, ny);
      if (this.walls.has(nk) || this.obstacles.has(nk)) break;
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
      if (this.walls.has(nk)) { bot.applyDamage(10); break; }
      const obs = this.obstacles.get(nk);
      if (obs?.type === 'pit') {
        bot.x = nx; bot.y = ny;
        bot.applyDamage(PIT_DMG);
        bot.stunned = true;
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
      }
      return;
    }

    bot.pushes++;
    this.events.push({ type: 'push', pusher: bot.id, target: target.id, direction: dir });

    let dmg = Math.round(PUSH_DMG * bot.pushDmgMult);
    if (bot.buffs.damage) dmg = Math.round(dmg * DAMAGE_BUFF_MULT);

    const pushX = target.x + dx, pushY = target.y + dy;
    const pk = this.key(pushX, pushY);

    if (this.walls.has(pk)) {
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
        target.applyDamage(PIT_DMG);
        target.stunned = true;
        target.lastDamagedBy = bot.id;
        bot.damage_dealt += PIT_DMG;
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
        if (obs) this.handleObstacleEffect(target, obs, dir);
        // Chain push — check if pushed into another bot
        const chainTarget = this.bots.find(b => b.alive && b.id !== target.id && b.x === pushX && b.y === pushY);
        if (chainTarget) {
          chainTarget.applyDamage(10);
          chainTarget.lastDamagedBy = bot.id;
          bot.damage_dealt += 10;
          this.events.push({ type: 'damage', attacker: bot.id, target: chainTarget.id, amount: 10, pos: [pushX, pushY] });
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
      case 'health': bot.health = Math.min(START_HP, bot.health + 30); break;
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
          case 'health': bot.health = Math.min(START_HP, bot.health + 20); bonusLabel = '+20 HP'; break;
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
    }
    this.items.delete(key);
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

  // ── Capture frame ─────────────────────────────────────────────
  private captureFrame(): GameFrame {
    const obsObj: Record<string, { type: string; hp: number; direction?: string }> = {};
    this.obstacles.forEach((v, k) => {
      obsObj[k] = { type: v.type, hp: v.hp, ...(v.direction ? { direction: v.direction } : {}) };
    });
    const itemsObj: Record<string, { type: string }> = {};
    this.items.forEach((v, k) => { itemsObj[k] = { type: v.type }; });

    return {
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
      phase: this.cfg.spawnMode ? 'spawn' : 'battle',
      tunnel: this.tunnelPos ? { x: this.tunnelPos.x, y: this.tunnelPos.y } : undefined,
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
      if (this.turn % captureEvery === 0 || this.botsAlive <= 1 || this.botExitedTunnel) {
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

    return { frames: this.frames, results, total_turns: this.turn, eliminations: this.eliminations, botErrors: this.botErrors.length > 0 ? this.botErrors : undefined };
  }
}

// ── Tournament Game — Spawn Phase + Main Battle ────────────────
const SPAWN_MAX_TURNS = 200;
const SPAWN_SHRINK_START = 60;
const SPAWN_SHRINK_INTERVAL = 8;
const SPAWN_ITEM_COUNT = 10;
const SPAWN_TREASURE_COUNT = 4;
const SPAWN_EXP_BOTTLE_COUNT = 3;
const SPAWN_CREEPER_COUNT = 3;
const MAIN_MATCH_MAX_TURNS = 600;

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
  ): {
    spawnFrames: Record<string, GameFrame[]>;
    spawnStates: Record<string, SpawnPhaseResult>;
  } {
    const spawnFrames: Record<string, GameFrame[]> = {};
    const spawnStates: Record<string, SpawnPhaseResult> = {};

    for (const entry of botEntries) {
      const tunnelPos = { x: GRID_W - 2, y: Math.floor(GRID_H / 2) };
      const spawnGame = new HeadlessGame({
        spawnMode: true,
        tunnelPos,
        maxTurns: SPAWN_MAX_TURNS,
        itemCount: SPAWN_ITEM_COUNT,
        treasureCount: SPAWN_TREASURE_COUNT,
        expBottleCount: SPAWN_EXP_BOTTLE_COUNT,
        creeperCount: SPAWN_CREEPER_COUNT,
        shrinkStart: SPAWN_SHRINK_START,
        shrinkInterval: SPAWN_SHRINK_INTERVAL,
        noPulse: true,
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
        });
      } else {
        spawnGame.addBotFromCode(entry.code, entry.botId);
      }
      spawnGame.runFull(2);

      const botState = spawnGame.getBotState();
      if (botState) {
        spawnFrames[entry.botId] = compactFrames(botState.frames);
        spawnStates[entry.botId] = botState;
      }
    }

    return { spawnFrames, spawnStates };
  }

  /** Phase 2 only: run main battle with pre-built spawn states */
  static runMainBattle(
    botEntries: { code: string; botId: string }[],
    spawnStates: Record<string, SpawnPhaseResult>,
    maxTurns?: number,
  ): { mainFrames: GameFrame[]; results: BotResult[]; total_turns: number; eliminations: { turn: number; bot: string; cause: string }[] } {
    const mainGame = new HeadlessGame({
      maxTurns: maxTurns ?? MAIN_MATCH_MAX_TURNS,
    });

    for (const entry of botEntries) {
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
        });
      } else {
        mainGame.addBotFromCode(entry.code, entry.botId);
      }
    }

    const mainResult = mainGame.runFull(2);

    return {
      mainFrames: compactFrames(mainResult.frames),
      results: mainResult.results,
      total_turns: mainResult.total_turns,
      eliminations: mainResult.eliminations,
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
        pulse: { active: false, radius: 0 },
        events,
        creepers: [...templateFrame.creepers],
        phase: 'battle',
      });
    }

    return frames;
  }
}
