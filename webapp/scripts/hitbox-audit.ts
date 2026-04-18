import { HeadlessGame } from '../src/lib/game-engine';

type AuditResult = { name: string; ok: boolean; details?: string };

function scriptedBot(actions: string[]): string {
  const payload = JSON.stringify(actions);
  return `
class Bot {
  constructor(id) { this.botId = id; this.i = 0; this.actions = ${payload}; }
  takeTurn() {
    const action = this.actions[this.i] ?? 'STAY';
    this.i++;
    return action;
  }
}
`;
}

function baseGame(): any {
  const game: any = new HeadlessGame({
    noPulse: true,
    itemCount: 0,
    treasureCount: 0,
    expBottleCount: 0,
    creeperCount: 0,
    enabledEnemyTypes: ['creeper'],
    lavaEventActive: false,
    bombEventActive: false,
    maxTurns: 40,
    roundNumber: 3,
  });
  return game;
}

function clearArena(game: any): void {
  const walls = new Set<string>();
  for (let x = 0; x < 59; x++) {
    walls.add(`${x},0`);
    walls.add(`${x},38`);
  }
  for (let y = 0; y < 39; y++) {
    walls.add(`0,${y}`);
    walls.add(`58,${y}`);
  }

  game.walls = walls;
  game.obstacles = new Map();
  game.items = new Map();
  game.creepers = [];
  game.ghasts = [];
  game.spiders = [];
  game.bombs = [];
  game.projectiles = [];
  game.bounds = { minX: 1, maxX: 57, minY: 1, maxY: 37 };
  game.events = [];
}

function bot(game: any, id: string): any {
  const found = game.bots.find((b: any) => b.id === id);
  if (!found) throw new Error(`Bot ${id} not found`);
  return found;
}

function place(game: any, id: string, x: number, y: number): void {
  const b = bot(game, id);
  b.x = x;
  b.y = y;
}

function assert(name: string, condition: boolean, details?: string): AuditResult {
  return { name, ok: condition, details: condition ? undefined : details };
}

function runAudit(): AuditResult[] {
  const results: AuditResult[] = [];

  // 1) Push should not cause bot overlap on occupied destination cell.
  {
    const game = baseGame();
    game.addBotFromCode(scriptedBot(['PUSH_RIGHT']), 'A');
    game.addBotFromCode(scriptedBot(['STAY']), 'B');
    game.addBotFromCode(scriptedBot(['STAY']), 'C');
    clearArena(game);
    place(game, 'A', 10, 10);
    place(game, 'B', 11, 10);
    place(game, 'C', 12, 10);

    game.processTurn();

    const b = bot(game, 'B');
    const c = bot(game, 'C');
    results.push(assert(
      'Push collision: no bot overlap',
      !(b.x === c.x && b.y === c.y),
      `B and C overlap at (${b.x},${b.y}) after push`,
    ));
  }

  // 2) Push into NPC cell should not place bot on top of NPC.
  {
    const game = baseGame();
    game.addBotFromCode(scriptedBot(['PUSH_RIGHT']), 'A');
    game.addBotFromCode(scriptedBot(['STAY']), 'B');
    clearArena(game);
    place(game, 'A', 10, 10);
    place(game, 'B', 11, 10);

    game.ghasts.push({
      id: 1,
      x: 12,
      y: 10,
      hp: 60,
      maxHp: 60,
      alive: true,
      targetBot: null,
      fireCooldown: 0,
      patrolDirection: [1, 0],
      moveTimer: 0,
      facing: 1,
    });

    game.processTurn();

    const b = bot(game, 'B');
    const g = game.ghasts[0];
    results.push(assert(
      'Push collision: no bot-NPC overlap',
      !(b.x === g.x && b.y === g.y),
      `B overlaps ghast at (${b.x},${b.y}) after push`,
    ));
  }

  // 3) Inferno Wave cone should hit both center and side cells.
  {
    const game = baseGame();
    game.addBotFromCode(scriptedBot(['INFERNO_RIGHT']), 'A');
    game.addBotFromCode(scriptedBot(['STAY']), 'B');
    game.addBotFromCode(scriptedBot(['STAY']), 'C');
    clearArena(game);
    place(game, 'A', 10, 10);
    place(game, 'B', 11, 10);
    place(game, 'C', 11, 11);

    bot(game, 'A').unlockedSkills.add('inferno_wave');

    const hb = bot(game, 'B').health;
    const hc = bot(game, 'C').health;
    game.processTurn();

    results.push(assert(
      'Inferno Wave: center cell hit',
      bot(game, 'B').health < hb,
      `Expected B to take damage, health stayed ${bot(game, 'B').health}`,
    ));
    results.push(assert(
      'Inferno Wave: side cell hit',
      bot(game, 'C').health < hc,
      `Expected C to take damage, health stayed ${bot(game, 'C').health}`,
    ));
  }

  // 4) Fireball splash should damage adjacent target in splash radius.
  {
    const game = baseGame();
    game.addBotFromCode(scriptedBot(['FIREBALL_RIGHT']), 'A');
    game.addBotFromCode(scriptedBot(['STAY']), 'B');
    game.addBotFromCode(scriptedBot(['STAY']), 'C');
    clearArena(game);
    place(game, 'A', 10, 10);
    place(game, 'B', 13, 10);
    place(game, 'C', 13, 11);

    bot(game, 'A').unlockedSkills.add('fireball');

    const hb = bot(game, 'B').health;
    const hc = bot(game, 'C').health;
    game.processTurn();

    results.push(assert(
      'Fireball: direct hit damage',
      bot(game, 'B').health < hb,
      `Expected B to take direct damage, health stayed ${bot(game, 'B').health}`,
    ));
    results.push(assert(
      'Fireball: splash hit damage',
      bot(game, 'C').health < hc,
      `Expected C to take splash damage, health stayed ${bot(game, 'C').health}`,
    ));
  }

  // 5) Item collection should trigger on movement and remove item from map.
  {
    const game = baseGame();
    game.addBotFromCode(scriptedBot(['MOVE_RIGHT']), 'A');
    clearArena(game);
    place(game, 'A', 10, 10);
    game.items.set('11,10', { type: 'health' });

    game.processTurn();

    const a = bot(game, 'A');
    const itemStillThere = game.items.has('11,10');
    results.push(assert(
      'Items: collect on move',
      a.x === 11 && a.y === 10 && !itemStillThere,
      `Bot at (${a.x},${a.y}), item remains=${itemStillThere}`,
    ));
  }

  // 6) Floor-is-lava tiles should damage and stun on move.
  {
    const game = baseGame();
    game.addBotFromCode(scriptedBot(['STAY']), 'A');
    clearArena(game);
    place(game, 'A', 10, 10); // even parity -> lava tile
    game.lavaEventActive = true;

    const h = bot(game, 'A').health;
    game.processTurn();

    const a = bot(game, 'A');
    results.push(assert(
      'Environment: floor lava damage',
      a.health < h,
      `Expected lava damage, health stayed ${a.health}`,
    ));
  }

  // 7) Pit obstacle should damage and stun when stepped on.
  {
    const game = baseGame();
    game.addBotFromCode(scriptedBot(['MOVE_RIGHT']), 'A');
    clearArena(game);
    place(game, 'A', 10, 10);
    game.obstacles.set('11,10', { type: 'pit', hp: 0 });

    const h = bot(game, 'A').health;
    game.processTurn();

    const a = bot(game, 'A');
    results.push(assert(
      'Environment: pit damage',
      a.health < h,
      `Expected pit damage, health stayed ${a.health}`,
    ));
    results.push(assert(
      'Environment: pit stun',
      a.stunned === true,
      `Expected pit stun, stunned=${a.stunned}`,
    ));
  }

  // 8) Shock Bolt should be blocked by walls.
  {
    const game = baseGame();
    game.addBotFromCode(scriptedBot(['SHOCK_RIGHT']), 'A');
    game.addBotFromCode(scriptedBot(['STAY']), 'B');
    clearArena(game);
    place(game, 'A', 10, 10);
    place(game, 'B', 12, 10);
    bot(game, 'A').unlockedSkills.add('shock_bolt');
    game.walls.add('11,10');

    const hb = bot(game, 'B').health;
    game.processTurn();

    results.push(assert(
      'Shock Bolt: wall blocks hitbox',
      bot(game, 'B').health === hb,
      `Expected no damage through wall, health changed from ${hb} to ${bot(game, 'B').health}`,
    ));
  }

  // 9) Lightning Strike should hit nearest enemy in range.
  {
    const game = baseGame();
    game.addBotFromCode(scriptedBot(['LIGHTNING']), 'A');
    game.addBotFromCode(scriptedBot(['STAY']), 'B');
    game.addBotFromCode(scriptedBot(['STAY']), 'C');
    clearArena(game);
    place(game, 'A', 10, 10);
    place(game, 'B', 12, 10); // distance 2
    place(game, 'C', 13, 10); // distance 3
    bot(game, 'A').unlockedSkills.add('lightning_strike');

    const hb = bot(game, 'B').health;
    const hc = bot(game, 'C').health;
    game.processTurn();

    results.push(assert(
      'Lightning Strike: nearest target damaged',
      bot(game, 'B').health < hb,
      `Expected B damage, health stayed ${bot(game, 'B').health}`,
    ));
    results.push(assert(
      'Lightning Strike: farther target untouched',
      bot(game, 'C').health === hc,
      `Expected C unchanged, health changed from ${hc} to ${bot(game, 'C').health}`,
    ));
    results.push(assert(
      'Lightning Strike: nearest target stunned',
      bot(game, 'B').stunned === true,
      'Expected B to be stunned',
    ));
  }

  // 10) Tempest should deal entry hit and final surge if target stays inside.
  {
    const game = baseGame();
    game.addBotFromCode(scriptedBot(['TEMPEST', 'STAY', 'STAY', 'STAY', 'STAY']), 'A');
    game.addBotFromCode(scriptedBot(['STAY', 'STAY', 'STAY', 'STAY', 'STAY']), 'B');
    clearArena(game);
    place(game, 'A', 10, 10);
    place(game, 'B', 12, 10); // inside radius 3
    bot(game, 'A').unlockedSkills.add('tempest');

    const hb = bot(game, 'B').health;
    for (let i = 0; i < 5; i++) game.processTurn();

    const lost = hb - bot(game, 'B').health;
    results.push(assert(
      'Tempest: multiple timed hits while inside',
      lost >= 12,
      `Expected at least 12 total damage (entry + final), observed ${lost}`,
    ));
  }

  // 11) Shadow Strike should damage target and land on a non-occupied valid tile.
  {
    const game = baseGame();
    game.addBotFromCode(scriptedBot(['SHADOW_STRIKE', 'STAY', 'STAY', 'STAY', 'STAY', 'STAY']), 'A');
    game.addBotFromCode(scriptedBot(['STAY', 'STAY', 'STAY', 'STAY', 'STAY', 'STAY']), 'B');
    game.addBotFromCode(scriptedBot(['STAY', 'STAY', 'STAY', 'STAY', 'STAY', 'STAY']), 'C');
    clearArena(game);
    place(game, 'A', 10, 10);
    place(game, 'B', 16, 10);
    place(game, 'C', 16, 11);
    bot(game, 'A').unlockedSkills.add('shadow_strike');

    const hb = bot(game, 'B').health;
    for (let i = 0; i < 6; i++) game.processTurn();

    const a = bot(game, 'A');
    const b = bot(game, 'B');
    const c = bot(game, 'C');
    const overlap = (a.x === b.x && a.y === b.y) || (a.x === c.x && a.y === c.y);

    results.push(assert(
      'Shadow Strike: target receives damage',
      b.health < hb,
      `Expected B damage, health stayed ${b.health}`,
    ));
    results.push(assert(
      'Shadow Strike: landing tile not overlapping bots',
      !overlap,
      `A landed on occupied tile (${a.x},${a.y})`,
    ));
  }

  // 12) Dash should collect items on traversed cells.
  {
    const game = baseGame();
    game.addBotFromCode(scriptedBot(['DASH_RIGHT']), 'A');
    clearArena(game);
    place(game, 'A', 10, 10);
    bot(game, 'A').unlockedSkills.add('dash');
    game.items.set('11,10', { type: 'health' });
    game.items.set('12,10', { type: 'shield' });
    game.items.set('13,10', { type: 'damage' });

    game.processTurn();

    const a = bot(game, 'A');
    results.push(assert(
      'Dash: reaches full 3-cell range on open lane',
      a.x === 13 && a.y === 10,
      `Expected A at (13,10), got (${a.x},${a.y})`,
    ));
    results.push(assert(
      'Dash: collects items along path',
      !game.items.has('11,10') && !game.items.has('12,10') && !game.items.has('13,10'),
      'Expected all dash-path items to be collected',
    ));
  }

  // 13) Bomb explosion should use Manhattan radius (2 in, 3 out).
  {
    const game = baseGame();
    game.addBotFromCode(scriptedBot(['STAY']), 'A');
    game.addBotFromCode(scriptedBot(['STAY']), 'B');
    game.addBotFromCode(scriptedBot(['STAY']), 'C');
    clearArena(game);
    place(game, 'A', 10, 10);
    place(game, 'B', 12, 10); // distance 2 -> hit
    place(game, 'C', 13, 10); // distance 3 -> no hit
    game.bombs.push({ id: 1, x: 10, y: 10, fuse: 1, isBlessed: false });

    const hb = bot(game, 'B').health;
    const hc = bot(game, 'C').health;
    game.processTurn();

    results.push(assert(
      'Bomb: distance 2 target hit',
      bot(game, 'B').health < hb,
      `Expected B bomb damage, health stayed ${bot(game, 'B').health}`,
    ));
    results.push(assert(
      'Bomb: distance 3 target not hit',
      bot(game, 'C').health === hc,
      `Expected C untouched, health changed from ${hc} to ${bot(game, 'C').health}`,
    ));
  }

  // 14) Moving onto a floor-lava tile should apply stun immediately.
  {
    const game = baseGame();
    game.addBotFromCode(scriptedBot(['MOVE_RIGHT']), 'A');
    clearArena(game);
    place(game, 'A', 9, 10);
    game.lavaEventActive = true;

    game.processTurn();

    const a = bot(game, 'A');
    results.push(assert(
      'Environment: floor lava stun on move-in',
      a.stunned === true,
      `Expected move-in lava stun, stunned=${a.stunned}`,
    ));
  }

  return results;
}

const results = runAudit();
const failed = results.filter(r => !r.ok);

console.log('=== Hitbox Audit Results ===');
for (const r of results) {
  console.log(`${r.ok ? 'PASS' : 'FAIL'}: ${r.name}${r.details ? ` -> ${r.details}` : ''}`);
}

if (failed.length > 0) {
  console.error(`\n${failed.length} check(s) failed.`);
  process.exit(1);
}

console.log('\nAll hitbox interaction checks passed.');
