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

type ItemType = 'speed' | 'damage' | 'health' | 'shield' | 'magnet';
interface Item { type: ItemType; }

// ── Events (for renderer) ───────────────────────────────────────
export type GameEvent =
  | { type: 'damage'; attacker: string; target: string; amount: number; pos: [number, number] }
  | { type: 'kill'; killer: string; victim: string; pos: [number, number] }
  | { type: 'item_collect'; bot: string; itemType: string; pos: [number, number] }
  | { type: 'push'; pusher: string; target: string; direction: Dir }
  | { type: 'pulse_damage'; bot: string; amount: number }
  | { type: 'zone_damage'; bot: string; amount: number }
  | { type: 'obstacle_break'; pos: [number, number] };

// ── Exported frame / result types ───────────────────────────────
export interface BotFrame {
  id: string; x: number; y: number; health: number; shieldHp: number;
  color: [number, number, number]; alive: boolean;
  buffs: Record<string, number>; kills: number; stunned: boolean;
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
}

export interface BotResult {
  id: string; placement: number; health: number; kills: number;
  damage_dealt: number; pushes: number; items_collected: number;
  elimination_turn: number | null; survived_turns: number;
  color: [number, number, number];
}

export interface GameResult {
  frames: GameFrame[];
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

  constructor(id: string, brain: any, color: [number, number, number]) {
    this.id = id;
    this.brain = brain;
    this.color = color;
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

  constructor() {
    this.generateWalls();
    this.generateObstacles();
    this.spawnItems(15);
  }

  // ── Map generation ────────────────────────────────────────────
  private key(x: number, y: number) { return `${x},${y}`; }

  private generateWalls() {
    for (let x = 0; x < GRID_W; x++) { this.walls.add(this.key(x, 0)); this.walls.add(this.key(x, GRID_H - 1)); }
    for (let y = 0; y < GRID_H; y++) { this.walls.add(this.key(0, y)); this.walls.add(this.key(GRID_W - 1, y)); }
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
      myBot: {
        id: bot.id,
        position: [bot.x, bot.y],
        health: Math.round(bot.health),
        buffs: { ...bot.buffs },
        shieldHp: Math.round(bot.shieldHp),
        stunned: bot.stunned,
        itemsCollected: bot.items_collected,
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
        if (!VALID_ACTIONS.includes(action)) action = 'STAY';
        actions.set(bot.id, action);
      } catch {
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

    // Pulse
    if (this.turn % PULSE_INTERVAL === 0) {
      this.pulseActive = true;
      this.pulseRadius = 0;
    }
    if (this.pulseActive) {
      this.pulseRadius += PULSE_SPEED;
      if (this.pulseRadius > Math.max(GRID_W, GRID_H)) {
        this.pulseActive = false;
        this.pulseRadius = 0;
      }
      this.applyPulse();
    }

    // Shrink
    if (this.turn >= SHRINK_START && (this.turn - SHRINK_START) % SHRINK_INTERVAL === 0) {
      if (this.bounds.minX < Math.floor(GRID_W / 2) - 2) this.bounds.minX++;
      if (this.bounds.maxX > Math.floor(GRID_W / 2) + 2) this.bounds.maxX--;
      if (this.bounds.minY < Math.floor(GRID_H / 2) - 2) this.bounds.minY++;
      if (this.bounds.maxY > Math.floor(GRID_H / 2) + 2) this.bounds.maxY--;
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

    // Spawn items occasionally
    if (this.turn % 20 === 0) this.spawnItems(3);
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
    if (!target) return;

    bot.pushes++;
    this.events.push({ type: 'push', pusher: bot.id, target: target.id, direction: dir });

    let dmg = PUSH_DMG;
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
        if (!target.alive) {
          bot.kills++;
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

    if (!target.alive) {
      bot.kills++;
      this.eliminate(target, `killed by ${bot.id}`);
    }
  }

  private collectItem(bot: BotWrapper, item: Item, key: string) {
    bot.items_collected++;
    this.events.push({ type: 'item_collect', bot: bot.id, itemType: item.type, pos: key.split(',').map(Number) as [number, number] });

    switch (item.type) {
      case 'speed': bot.buffs.speed = BUFF_DURATION; break;
      case 'damage': bot.buffs.damage = BUFF_DURATION; break;
      case 'health': bot.health = Math.min(START_HP, bot.health + 30); break;
      case 'shield': bot.shieldHp = Math.min(50, bot.shieldHp + 30); bot.buffs.shield = BUFF_DURATION; break;
      case 'magnet': bot.buffs.magnet = BUFF_DURATION; break;
    }
    this.items.delete(key);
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
    };
  }

  // ── Run ───────────────────────────────────────────────────────
  runFull(captureEvery = 2): GameResult {
    this.botsAlive = this.bots.length;
    this.frames.push(this.captureFrame()); // initial state

    while (this.turn < MAX_TURNS && this.botsAlive > 1) {
      this.processTurn();
      if (this.turn % captureEvery === 0 || this.botsAlive <= 1) {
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
      }));

    return { frames: this.frames, results, total_turns: this.turn, eliminations: this.eliminations };
  }
}
