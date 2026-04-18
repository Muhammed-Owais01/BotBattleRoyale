import { HeadlessGame, type GameFrame } from '../src/lib/game-engine';
import { buildRoundGameConfig } from '../src/lib/round-rules';

type FuzzFailure = {
  simId: number;
  seed: number;
  turn: number;
  message: string;
};

const SIM_COUNT = 120;
const MAX_TURNS_PER_SIM = 500;
const BASE_SEED = 20260418;

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function withSeed<T>(seed: number, fn: () => T): T {
  const originalRandom = Math.random;
  Math.random = mulberry32(seed);
  try {
    return fn();
  } finally {
    Math.random = originalRandom;
  }
}

function actionBot(actions: string[]): string {
  const payload = JSON.stringify(actions);
  return `
class Bot {
  constructor(id) { this.botId = id; this.i = 0; this.actions = ${payload}; }
  takeTurn() {
    const action = this.actions[this.i] ?? this.actions[this.actions.length - 1] ?? 'STAY';
    this.i++;
    return action;
  }
}
`;
}

function randomBotCode(): string {
  return `
class Bot {
  constructor(id) { this.botId = id; this.turn = 0; }
  takeTurn(gs) {
    this.turn++;
    const base = ['MOVE_UP','MOVE_DOWN','MOVE_LEFT','MOVE_RIGHT','PUSH_UP','PUSH_DOWN','PUSH_LEFT','PUSH_RIGHT','STAY'];
    const actions = [];

    if (typeof gs.unlockSkill === 'function' && gs.skillTree && gs.skillTree.length > 0) {
      for (const s of gs.skillTree) gs.unlockSkill(s.id);
    }

    if (gs.myBot.skills) {
      for (const id of Object.keys(gs.myBot.skills)) {
        const info = gs.myBot.skills[id];
        if (!info || !info.ready) continue;
        const defs = gs.skillTree || [];
        const skill = defs.find(s => s.id === id);
        if (!skill) continue;
        if (skill.actions && skill.actions.length > 0) {
          actions.push(...skill.actions);
        }
      }
    }

    actions.push(...base);
    const idx = Math.floor(Math.random() * actions.length);
    return actions[idx] || 'STAY';
  }
}
`;
}

function isValidPos(x: number, y: number): boolean {
  return x >= 0 && x < 59 && y >= 0 && y < 39;
}

function key(x: number, y: number): string {
  return `${x},${y}`;
}

function validateFrame(frame: GameFrame, simId: number, seed: number, turn: number): FuzzFailure[] {
  const failures: FuzzFailure[] = [];

  const walls = new Set<string>(frame.walls.map(([x, y]) => key(x, y)));
  const aliveBots = frame.bots.filter((b) => b.alive);
  const alivePos = new Set<string>();

  for (const bot of frame.bots) {
    const [x, y] = [bot.x, bot.y];

    if (!isValidPos(x, y)) {
      failures.push({ simId, seed, turn, message: `Bot ${bot.id} out of bounds at (${x},${y})` });
    }

    if (bot.alive && walls.has(key(x, y))) {
      failures.push({ simId, seed, turn, message: `Alive bot ${bot.id} occupying wall cell (${x},${y})` });
    }

    if (bot.alive && bot.health <= 0) {
      failures.push({ simId, seed, turn, message: `Alive bot ${bot.id} has non-positive health ${bot.health}` });
    }

    if (!bot.alive && bot.health > 0) {
      failures.push({ simId, seed, turn, message: `Dead bot ${bot.id} has positive health ${bot.health}` });
    }

    if (bot.alive) {
      const k = key(x, y);
      if (alivePos.has(k)) {
        failures.push({ simId, seed, turn, message: `Two alive bots overlap at ${k}` });
      }
      alivePos.add(k);
    }
  }

  for (const [k, item] of Object.entries(frame.items)) {
    const [sx, sy] = k.split(',').map(Number);
    if (!Number.isFinite(sx) || !Number.isFinite(sy) || !isValidPos(sx, sy)) {
      failures.push({ simId, seed, turn, message: `Invalid item position key ${k}` });
      continue;
    }
    if (walls.has(k)) {
      failures.push({ simId, seed, turn, message: `Item ${item.type} spawned on wall at ${k}` });
    }
  }

  for (const [k, obs] of Object.entries(frame.obstacles)) {
    const [sx, sy] = k.split(',').map(Number);
    if (!Number.isFinite(sx) || !Number.isFinite(sy) || !isValidPos(sx, sy)) {
      failures.push({ simId, seed, turn, message: `Invalid obstacle position key ${k}` });
      continue;
    }
    if (walls.has(k)) {
      failures.push({ simId, seed, turn, message: `Obstacle ${obs.type} spawned on wall at ${k}` });
    }
  }

  const checkNpcOverlap = (name: string, points: Array<{ x: number; y: number }>) => {
    const used = new Set<string>();
    for (const p of points) {
      const k = key(p.x, p.y);
      if (used.has(k)) {
        failures.push({ simId, seed, turn, message: `${name} overlap at ${k}` });
      }
      used.add(k);
    }
  };

  checkNpcOverlap('Creeper', frame.creepers.filter((c) => c.alive));
  checkNpcOverlap('Ghast', frame.ghasts.filter((g) => g.alive));
  checkNpcOverlap('Spider', frame.spiders.filter((s) => s.alive));

  for (const evt of frame.events) {
    if (evt.type === 'damage' || evt.type === 'skill_damage') {
      if (evt.amount < 0) {
        failures.push({ simId, seed, turn, message: `Negative damage event amount=${evt.amount}` });
      }
    }
  }

  return failures;
}

function runOne(simId: number, seed: number): FuzzFailure[] {
  return withSeed(seed, () => {
    const round = ((seed % 3) + 1) as 1 | 2 | 3;
    const includeEvents = true;

    const game = new HeadlessGame({
      ...buildRoundGameConfig(round, { includeLiveEvents: includeEvents }),
      maxTurns: MAX_TURNS_PER_SIM,
      liveEventStartDelayTurns: 0,
      liveEventStartLatestTurn: 30,
      // keep more entities active to stress collision paths
      enabledEnemyTypes: ['creeper', 'ghast', 'spider'],
    });

    // One deterministic directional pusher bot
    game.addBotFromCode(actionBot([
      'MOVE_RIGHT', 'MOVE_DOWN', 'PUSH_RIGHT', 'PUSH_DOWN',
      'MOVE_LEFT', 'MOVE_UP', 'PUSH_LEFT', 'PUSH_UP',
    ]), `scripted_${simId}`);

    // One random skill-heavy bot
    game.addBotFromCode(randomBotCode(), `chaos_${simId}`);

    // Default opponents
    game.addDefaultBots(4);

    const failures: FuzzFailure[] = [];

    for (let turn = 1; turn <= MAX_TURNS_PER_SIM; turn++) {
      const frame = game.tick();
      failures.push(...validateFrame(frame, simId, seed, turn));

      const alive = frame.bots.filter((b) => b.alive).length;
      if (alive <= 1) break;
      if (failures.length > 0) break;
    }

    return failures;
  });
}

function main() {
  const allFailures: FuzzFailure[] = [];

  for (let i = 0; i < SIM_COUNT; i++) {
    const seed = BASE_SEED + i * 9973;
    const failures = runOne(i + 1, seed);
    allFailures.push(...failures);

    if ((i + 1) % 20 === 0) {
      console.log(`Progress: ${i + 1}/${SIM_COUNT} simulations complete`);
    }
  }

  if (allFailures.length > 0) {
    console.error('=== Hitbox Fuzz Failures ===');
    for (const f of allFailures.slice(0, 25)) {
      console.error(`[sim ${f.simId} seed ${f.seed} turn ${f.turn}] ${f.message}`);
    }
    if (allFailures.length > 25) {
      console.error(`...and ${allFailures.length - 25} more failure(s)`);
    }
    process.exit(1);
  }

  console.log(`All ${SIM_COUNT} hitbox fuzz simulations passed.`);
}

main();
