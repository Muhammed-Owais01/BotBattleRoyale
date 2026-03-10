/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 *  Waiting Map Engine — Pre-arena resource-collection phase
 *  Uses the same grid/frame format as the main HeadlessGame engine.
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */

import { loadBotFromCode, type GameFrame, type BotFrame, type BotResult, type GameEvent } from './game-engine';

// ── Constants ───────────────────────────────────────────────────
const GRID_W = 59;
const GRID_H = 39;
const WAITING_TURNS = 240;          // ~20 minutes at display speed
const START_HP = 100;
const ZONE_DMG = 5;                 // Less punishing than main arena
const RESOURCE_RESPAWN_INTERVAL = 25;
const RESOURCE_MAX_ON_FIELD = 35;

// Resource collection bonuses (carried into main arena)
const RESOURCE_EFFECTS: Record<string, (bot: WaitingBot) => void> = {
  health:   (b) => { b.health = Math.min(START_HP, b.health + 20); },
  shield:   (b) => { b.collectedBuffs.shield = (b.collectedBuffs.shield ?? 0) + 15; },
  speed:    (b) => { b.collectedBuffs.speed = (b.collectedBuffs.speed ?? 0) + 1; },
  damage:   (b) => { b.collectedBuffs.damage = (b.collectedBuffs.damage ?? 0) + 1; },
  xp_boost: (b) => { b.xp += 10; },
  treasure: (b) => { b.xp += randInt(15, 35); b.treasuresOpened++; },
};

// ── Waiting-phase Bot Wrapper ───────────────────────────────────
const BOT_COLORS: [number, number, number][] = [
  [231, 76, 60], [46, 204, 113], [52, 152, 219], [241, 196, 15],
  [155, 89, 182], [230, 126, 34], [26, 188, 156], [236, 72, 153],
  [244, 114, 182], [168, 85, 247], [34, 211, 238], [251, 191, 36],
  [248, 113, 113], [74, 222, 128], [96, 165, 250], [253, 224, 71],
];

type Dir = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';
type Action = `MOVE_${Dir}` | 'STAY';

const DIR_DELTA: Record<Dir, [number, number]> = {
  UP: [0, -1], DOWN: [0, 1], LEFT: [-1, 0], RIGHT: [1, 0],
};

class WaitingBot {
  id: string;
  x = 0; y = 0;
  health = START_HP;
  alive = true;
  color: [number, number, number];
  brain: any;
  items_collected = 0;
  xp = 0;
  treasuresOpened = 0;

  // Buffs accumulated during waiting phase (carried to main arena)
  collectedBuffs: Record<string, number> = {};

  constructor(id: string, brain: any, color: [number, number, number]) {
    this.id = id;
    this.brain = brain;
    this.color = color;
  }

  frame(): BotFrame {
    return {
      id: this.id, x: this.x, y: this.y,
      health: this.health, shieldHp: this.collectedBuffs.shield ?? 0,
      color: this.color, alive: this.alive,
      buffs: { ...this.collectedBuffs }, kills: 0,
      stunned: false,
      xp: this.xp, level: 1, armor: 0,
    };
  }
}

// ── Helpers ─────────────────────────────────────────────────────
function randInt(min: number, max: number) { return Math.floor(Math.random() * (max - min + 1)) + min; }
function pick<T>(arr: T[]): T { return arr[Math.floor(Math.random() * arr.length)]; }
function shuffled<T>(arr: T[]): T[] { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = randInt(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// ── Zone ────────────────────────────────────────────────────────
interface WaitingZone {
  center: [number, number];
  initialRadius: number;
  finalRadius: number;
  shrinkStartTurn: number;
  shrinkEndTurn: number;
}

function zoneRadiusAt(zone: WaitingZone, turn: number): number {
  if (turn <= zone.shrinkStartTurn) return zone.initialRadius;
  if (turn >= zone.shrinkEndTurn) return zone.finalRadius;
  const t = (turn - zone.shrinkStartTurn) / (zone.shrinkEndTurn - zone.shrinkStartTurn);
  return zone.initialRadius + (zone.finalRadius - zone.initialRadius) * t;
}

function isInZone(x: number, y: number, zone: WaitingZone, turn: number): boolean {
  const r = zoneRadiusAt(zone, turn);
  const dx = x - zone.center[0], dy = y - zone.center[1];
  return Math.sqrt(dx * dx + dy * dy) <= r;
}

// ── Obstacle type ───────────────────────────────────────────────
type ObstacleType = 'rock' | 'wall_segment' | 'pit';
interface Obstacle { type: ObstacleType; hp: number; }

// ── Resource type ───────────────────────────────────────────────
type ResourceType = 'health' | 'shield' | 'speed' | 'damage' | 'xp_boost' | 'treasure';
interface Resource { type: ResourceType; }

// ── Exported types ──────────────────────────────────────────────
export interface WaitingMapResult {
  frames: GameFrame[];
  botSummaries: WaitingBotSummary[];
  total_turns: number;
  zone: WaitingZone;
}

export interface WaitingBotSummary {
  id: string;
  health: number;
  xp: number;
  items_collected: number;
  treasures_opened: number;
  collectedBuffs: Record<string, number>;
  color: [number, number, number];
}

// ── Main Waiting Map Engine ─────────────────────────────────────
export class WaitingMapEngine {
  private bots: WaitingBot[] = [];
  private walls = new Set<string>();
  private obstacles = new Map<string, Obstacle>();
  private resources = new Map<string, Resource>();
  private zone: WaitingZone;
  private turn = 0;
  private frames: GameFrame[] = [];
  private events: GameEvent[] = [];

  constructor() {
    this.generateWalls();
    this.generateObstacles();
    this.generateResources();
    this.zone = this.generateZone();
  }

  // ── Map generation ────────────────────────────────────────────
  private key(x: number, y: number) { return `${x},${y}`; }

  private generateWalls() {
    // Border walls
    for (let x = 0; x < GRID_W; x++) { this.walls.add(this.key(x, 0)); this.walls.add(this.key(x, GRID_H - 1)); }
    for (let y = 0; y < GRID_H; y++) { this.walls.add(this.key(0, y)); this.walls.add(this.key(GRID_W - 1, y)); }
    // Fewer inner walls than main arena
    for (let i = 0; i < 15; i++) {
      const sx = randInt(5, GRID_W - 6), sy = randInt(5, GRID_H - 6);
      const horiz = Math.random() < 0.5;
      const len = randInt(2, 5);
      for (let j = 0; j < len; j++) {
        const wx = horiz ? sx + j : sx;
        const wy = horiz ? sy : sy + j;
        if (wx > 1 && wx < GRID_W - 2 && wy > 1 && wy < GRID_H - 2) {
          this.walls.add(this.key(wx, wy));
        }
      }
    }
  }

  private generateObstacles() {
    const counts: Record<ObstacleType, number> = { rock: 10, wall_segment: 6, pit: 5 };
    const occupied = new Set(this.walls);
    for (const [type, count] of Object.entries(counts) as [ObstacleType, number][]) {
      let placed = 0;
      for (let attempt = 0; attempt < count * 20 && placed < count; attempt++) {
        const x = randInt(3, GRID_W - 4), y = randInt(3, GRID_H - 4);
        const k = this.key(x, y);
        if (occupied.has(k)) continue;
        // Ensure traversability: at least 3 of 4 neighbors must be free
        const neighbors = [[x+1,y],[x-1,y],[x,y+1],[x,y-1]];
        const free = neighbors.filter(([nx,ny]) => !occupied.has(this.key(nx, ny))).length;
        if (free < 3) continue;
        const obs: Obstacle = { type, hp: type === 'rock' ? randInt(30, 60) : 0 };
        this.obstacles.set(k, obs);
        occupied.add(k);
        placed++;
      }
    }
  }

  private generateResources() {
    // Sector-based distribution for even spread
    const sectorCols = 4, sectorRows = 3;
    const sw = Math.floor(GRID_W / sectorCols);
    const sh = Math.floor(GRID_H / sectorRows);
    const occupied = new Set([...this.walls, ...this.obstacles.keys()]);
    const types: ResourceType[] = ['health', 'shield', 'speed', 'damage', 'xp_boost', 'treasure'];
    const weights = [5, 4, 3, 3, 2, 1];
    const weighted: ResourceType[] = [];
    types.forEach((t, i) => { for (let w = 0; w < weights[i]; w++) weighted.push(t); });

    const perSector = 3;
    for (let r = 0; r < sectorRows; r++) {
      for (let c = 0; c < sectorCols; c++) {
        const x0 = c * sw + 1, y0 = r * sh + 1;
        const x1 = Math.min((c + 1) * sw - 1, GRID_W - 2);
        const y1 = Math.min((r + 1) * sh - 1, GRID_H - 2);
        for (let i = 0; i < perSector; i++) {
          for (let attempt = 0; attempt < 50; attempt++) {
            const x = randInt(x0, x1), y = randInt(y0, y1);
            const k = this.key(x, y);
            if (!occupied.has(k) && !this.resources.has(k)) {
              this.resources.set(k, { type: pick(weighted) });
              occupied.add(k);
              break;
            }
          }
        }
      }
    }
  }

  private generateZone(): WaitingZone {
    const cx = randInt(Math.floor(GRID_W / 4), Math.floor(3 * GRID_W / 4));
    const cy = randInt(Math.floor(GRID_H / 4), Math.floor(3 * GRID_H / 4));
    return {
      center: [cx, cy],
      initialRadius: Math.max(GRID_W, GRID_H) / 2,
      finalRadius: 8,
      shrinkStartTurn: 80,
      shrinkEndTurn: 220,
    };
  }

  private respawnResources() {
    if (this.resources.size >= RESOURCE_MAX_ON_FIELD) return;
    const types: ResourceType[] = ['health', 'shield', 'speed', 'damage', 'xp_boost', 'treasure'];
    const weights = [5, 4, 3, 3, 2, 1];
    const weighted: ResourceType[] = [];
    types.forEach((t, i) => { for (let w = 0; w < weights[i]; w++) weighted.push(t); });

    const count = randInt(2, 4);
    for (let i = 0; i < count; i++) {
      for (let attempt = 0; attempt < 50; attempt++) {
        const x = randInt(2, GRID_W - 3), y = randInt(2, GRID_H - 3);
        const k = this.key(x, y);
        if (!this.walls.has(k) && !this.obstacles.has(k) && !this.resources.has(k)) {
          // Prefer spawn inside current zone
          if (isInZone(x, y, this.zone, this.turn) || Math.random() < 0.2) {
            this.resources.set(k, { type: pick(weighted) });
            this.events.push({ type: 'item_collect', bot: 'system', itemType: 'spawn', pos: [x, y] });
            break;
          }
        }
      }
    }
  }

  // ── Find spawn point ────────────────────────────────────────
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
    const bot = new WaitingBot(botId, brain, color);
    [bot.x, bot.y] = this.findSpawn();
    this.bots.push(bot);
  }

  addDefaultBots(count = 4) {
    // Reuse default bot codes from game-engine via simple inline bots
    const defaultBots: Record<string, string> = {
      WaitScavenger: `
class Bot {
  constructor(id) { this.botId = id; }
  takeTurn(gs) {
    const me = gs.myBot;
    let bestDist = Infinity, bestDir = "STAY";
    for (const [key, item] of Object.entries(gs.items)) {
      const [ix,iy] = key.split(",").map(Number);
      const d = Math.abs(ix-me.position[0])+Math.abs(iy-me.position[1]);
      if (d < bestDist) {
        bestDist = d;
        const dx = ix-me.position[0], dy = iy-me.position[1];
        if (Math.abs(dx)>=Math.abs(dy)) bestDir = dx>0?"MOVE_RIGHT":"MOVE_LEFT";
        else bestDir = dy>0?"MOVE_DOWN":"MOVE_UP";
      }
    }
    return bestDir;
  }
}`,
      WaitExplorer: `
class Bot {
  constructor(id) { this.botId = id; this.dir = 0; this.steps = 0; }
  takeTurn(gs) {
    const dirs = ["MOVE_RIGHT","MOVE_DOWN","MOVE_LEFT","MOVE_UP"];
    this.steps++;
    if (this.steps > 5+Math.floor(Math.random()*8)) { this.dir = (this.dir+1)%4; this.steps = 0; }
    for (const [key, item] of Object.entries(gs.items)) {
      const [ix,iy] = key.split(",").map(Number);
      const d = Math.abs(ix-gs.myBot.position[0])+Math.abs(iy-gs.myBot.position[1]);
      if (d < 4) {
        const dx = ix-gs.myBot.position[0], dy = iy-gs.myBot.position[1];
        if (Math.abs(dx)>=Math.abs(dy)) return dx>0?"MOVE_RIGHT":"MOVE_LEFT";
        return dy>0?"MOVE_DOWN":"MOVE_UP";
      }
    }
    return dirs[this.dir];
  }
}`,
      WaitZoneRunner: `
class Bot {
  constructor(id) { this.botId = id; }
  takeTurn(gs) {
    const me = gs.myBot, b = gs.arenaBounds;
    const cx = Math.floor((b.minX+b.maxX)/2), cy = Math.floor((b.minY+b.maxY)/2);
    for (const [key, item] of Object.entries(gs.items)) {
      const [ix,iy] = key.split(",").map(Number);
      const d = Math.abs(ix-me.position[0])+Math.abs(iy-me.position[1]);
      if (d < 6) {
        const dx = ix-me.position[0], dy = iy-me.position[1];
        if (Math.abs(dx)>=Math.abs(dy)) return dx>0?"MOVE_RIGHT":"MOVE_LEFT";
        return dy>0?"MOVE_DOWN":"MOVE_UP";
      }
    }
    const dx = cx-me.position[0], dy = cy-me.position[1];
    if (Math.abs(dx)>3||Math.abs(dy)>3) {
      if (Math.abs(dx)>=Math.abs(dy)) return dx>0?"MOVE_RIGHT":"MOVE_LEFT";
      return dy>0?"MOVE_DOWN":"MOVE_UP";
    }
    return "STAY";
  }
}`,
      WaitRandom: `
class Bot {
  constructor(id) { this.botId = id; }
  takeTurn(gs) {
    const a=["MOVE_UP","MOVE_DOWN","MOVE_LEFT","MOVE_RIGHT","STAY"];
    return a[Math.floor(Math.random()*a.length)];
  }
}`,
    };
    const names = Object.keys(defaultBots);
    for (let i = 0; i < Math.min(count, names.length); i++) {
      this.addBotFromCode(defaultBots[names[i]], names[i]);
    }
  }

  // ── Build game state for a bot (compatible with main engine format) ──
  private gameStateFor(bot: WaitingBot) {
    const radius = zoneRadiusAt(this.zone, this.turn);
    const cx = this.zone.center[0], cy = this.zone.center[1];
    // Approximate circular zone as bounding box for arenaBounds compatibility
    const minX = Math.max(0, Math.floor(cx - radius));
    const maxX = Math.min(GRID_W - 1, Math.ceil(cx + radius));
    const minY = Math.max(0, Math.floor(cy - radius));
    const maxY = Math.min(GRID_H - 1, Math.ceil(cy + radius));

    const obsObj: Record<string, any> = {};
    this.obstacles.forEach((v, k) => { obsObj[k] = { type: v.type, hp: v.hp }; });
    const itemsObj: Record<string, any> = {};
    this.resources.forEach((v, k) => {
      const [ix, iy] = k.split(',').map(Number);
      itemsObj[k] = { type: v.type, inDangerZone: !isInZone(ix, iy, this.zone, this.turn) };
    });

    return {
      turn: this.turn,
      arenaSize: [GRID_W, GRID_H],
      arenaBounds: { minX, maxX, minY, maxY },
      walls: [...this.walls].map(k => k.split(',').map(Number) as [number, number]),
      obstacles: obsObj,
      items: itemsObj,
      pulse: { active: false, radius: 0, speed: 0, damage: 0 },
      myBot: {
        id: bot.id,
        position: [bot.x, bot.y],
        health: Math.round(bot.health),
        buffs: { ...bot.collectedBuffs },
        shieldHp: bot.collectedBuffs.shield ?? 0,
        stunned: false,
        itemsCollected: bot.items_collected,
        xp: bot.xp,
        level: 1,
        armor: 0,
      },
      otherBots: this.bots
        .filter(b => b.alive && b.id !== bot.id)
        .map(b => ({
          id: b.id,
          position: [b.x, b.y],
          health: Math.round(b.health),
          buffs: { ...b.collectedBuffs },
          shieldHp: b.collectedBuffs.shield ?? 0,
        })),
      creepers: [],
    };
  }

  // ── Core turn ─────────────────────────────────────────────────
  private processTurn() {
    this.turn++;
    this.events = [];

    // Collect actions — waiting phase only allows MOVE and STAY (no PUSH)
    const actions = new Map<string, Action>();
    for (const bot of this.bots) {
      if (!bot.alive) continue;
      try {
        const gs = this.gameStateFor(bot);
        let action = bot.brain.takeTurn(gs);
        // Only allow movement and stay in waiting phase
        if (!action || typeof action !== 'string') action = 'STAY';
        if (action.startsWith('PUSH_')) action = 'STAY'; // No combat in waiting phase
        if (!['MOVE_UP','MOVE_DOWN','MOVE_LEFT','MOVE_RIGHT','STAY'].includes(action)) action = 'STAY';
        actions.set(bot.id, action as Action);
      } catch {
        actions.set(bot.id, 'STAY');
      }
    }

    // Process movements
    for (const bot of shuffled(this.bots.filter(b => b.alive))) {
      const action = actions.get(bot.id) ?? 'STAY';
      if (action.startsWith('MOVE_')) {
        const dir = action.replace('MOVE_', '') as Dir;
        const [dx, dy] = DIR_DELTA[dir];
        const nx = bot.x + dx, ny = bot.y + dy;
        const nk = this.key(nx, ny);
        if (this.walls.has(nk)) continue;
        const obs = this.obstacles.get(nk);
        if (obs?.type === 'rock' || obs?.type === 'wall_segment') continue;
        if (this.bots.some(b => b.alive && b.id !== bot.id && b.x === nx && b.y === ny)) continue;
        bot.x = nx; bot.y = ny;

        // Pit damage
        if (obs?.type === 'pit') {
          bot.health -= 10;
          if (bot.health <= 0) { bot.health = 0; bot.alive = false; }
        }

        // Resource pickup
        const res = this.resources.get(nk);
        if (res) {
          bot.items_collected++;
          RESOURCE_EFFECTS[res.type]?.(bot);
          this.events.push({ type: 'item_collect', bot: bot.id, itemType: res.type, pos: [nx, ny] });
          this.resources.delete(nk);
        }
      }
    }

    // Zone damage
    for (const bot of this.bots) {
      if (!bot.alive) continue;
      if (!isInZone(bot.x, bot.y, this.zone, this.turn)) {
        bot.health -= ZONE_DMG;
        this.events.push({ type: 'zone_damage', bot: bot.id, amount: ZONE_DMG });
        if (bot.health <= 0) { bot.health = 0; bot.alive = false; }
      }
    }

    // Resource respawn
    if (this.turn % RESOURCE_RESPAWN_INTERVAL === 0) {
      this.respawnResources();
    }
  }

  // ── Capture frame ─────────────────────────────────────────────
  private captureFrame(): GameFrame {
    const radius = zoneRadiusAt(this.zone, this.turn);
    const cx = this.zone.center[0], cy = this.zone.center[1];
    const minX = Math.max(0, Math.floor(cx - radius));
    const maxX = Math.min(GRID_W - 1, Math.ceil(cx + radius));
    const minY = Math.max(0, Math.floor(cy - radius));
    const maxY = Math.min(GRID_H - 1, Math.ceil(cy + radius));

    const obsObj: Record<string, { type: string; hp: number; direction?: string }> = {};
    this.obstacles.forEach((v, k) => { obsObj[k] = { type: v.type, hp: v.hp }; });
    const itemsObj: Record<string, { type: string }> = {};
    this.resources.forEach((v, k) => { itemsObj[k] = { type: v.type }; });

    return {
      turn: this.turn,
      bots: this.bots.map(b => b.frame()),
      obstacles: obsObj,
      items: itemsObj,
      walls: [...this.walls].map(k => k.split(',').map(Number) as [number, number]),
      bounds: { minX, maxX, minY, maxY },
      pulse: { active: false, radius: 0 },
      events: [...this.events],
      creepers: [],
    };
  }

  // ── Run the full waiting phase ────────────────────────────────
  runFull(captureEvery = 2): WaitingMapResult {
    this.frames.push(this.captureFrame());

    while (this.turn < WAITING_TURNS) {
      this.processTurn();
      if (this.turn % captureEvery === 0 || this.turn === WAITING_TURNS) {
        this.frames.push(this.captureFrame());
      }
    }

    const botSummaries: WaitingBotSummary[] = this.bots.map(b => ({
      id: b.id,
      health: Math.round(b.health),
      xp: b.xp,
      items_collected: b.items_collected,
      treasures_opened: b.treasuresOpened,
      collectedBuffs: { ...b.collectedBuffs },
      color: b.color,
    }));

    return {
      frames: this.frames,
      botSummaries,
      total_turns: this.turn,
      zone: this.zone,
    };
  }
}
