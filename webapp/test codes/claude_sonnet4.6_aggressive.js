//prompt: "make an efficent aggressive bot using this template"

class Bot {
  constructor(botId) {
    this.botId = botId;
    this.turnCount = 0;
  }

  takeTurn(gameState) {
    this.turnCount++;
    const me = gameState.myBot;
    const { arenaBounds, walls, obstacles, items, otherBots, creepers, spiders, pulse } = gameState;

    const pos = me.position;
    const wallSet = new Set(walls.map(([x, y]) => `${x},${y}`));

    // ── Helpers ──────────────────────────────────────────────────────────────
    const dist = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
    const inBounds = ([x, y]) =>
      x >= arenaBounds.minX && x <= arenaBounds.maxX &&
      y >= arenaBounds.minY && y <= arenaBounds.maxY;
    const isBlocked = ([x, y]) => {
      const key = `${x},${y}`;
      return wallSet.has(key) || (obstacles[key] && obstacles[key].type === 'rock');
    };
    const isInDanger = ([x, y]) =>
      x < arenaBounds.minX || x > arenaBounds.maxX ||
      y < arenaBounds.minY || y > arenaBounds.maxY;

    const DIRS = {
      MOVE_UP:    [0, -1], MOVE_DOWN:  [0,  1],
      MOVE_LEFT: [-1,  0], MOVE_RIGHT: [1,  0],
    };
    const PUSH_MAP = {
      MOVE_UP: 'PUSH_UP', MOVE_DOWN: 'PUSH_DOWN',
      MOVE_LEFT: 'PUSH_LEFT', MOVE_RIGHT: 'PUSH_RIGHT',
    };

    const moveToward = (target) => {
      const dx = target[0] - pos[0];
      const dy = target[1] - pos[1];
      const candidates = [];
      if (dx > 0) candidates.push('MOVE_RIGHT');
      if (dx < 0) candidates.push('MOVE_LEFT');
      if (dy > 0) candidates.push('MOVE_DOWN');
      if (dy < 0) candidates.push('MOVE_UP');
      // prefer axis with bigger delta
      candidates.sort((a, b) => {
        const [ax, ay] = DIRS[a], [bx, by] = DIRS[b];
        return (Math.abs(dx) >= Math.abs(dy) ? bx - ax : by - ay);
      });
      for (const move of candidates) {
        const next = [pos[0] + DIRS[move][0], pos[1] + DIRS[move][1]];
        if (inBounds(next) && !isBlocked(next)) return move;
      }
      // fallback: any safe move
      for (const move of Object.keys(DIRS)) {
        const next = [pos[0] + DIRS[move][0], pos[1] + DIRS[move][1]];
        if (inBounds(next) && !isBlocked(next)) return move;
      }
      return 'STAY';
    };

    // ── 1. Stunned → skip ────────────────────────────────────────────────────
    if (me.stunned) return 'STAY';

    // ── 2. Flee danger zone ──────────────────────────────────────────────────
    if (isInDanger(pos)) {
      const cx = Math.floor((arenaBounds.minX + arenaBounds.maxX) / 2);
      const cy = Math.floor((arenaBounds.minY + arenaBounds.maxY) / 2);
      return moveToward([cx, cy]);
    }

    // ── 3. Dodge pulse (move away from center when pulse is imminent) ────────
    if (pulse && pulse.active) {
      const cx = Math.floor(gameState.arenaSize[0] / 2);
      const cy = Math.floor(gameState.arenaSize[1] / 2);
      const myDist = dist(pos, [cx, cy]);
      if (myDist <= pulse.radius + 1) {
        // move away from pulse center
        const dx = pos[0] - cx;
        const dy = pos[1] - cy;
        const flee = Math.abs(dx) >= Math.abs(dy)
          ? (dx >= 0 ? 'MOVE_RIGHT' : 'MOVE_LEFT')
          : (dy >= 0 ? 'MOVE_DOWN' : 'MOVE_UP');
        const next = [pos[0] + DIRS[flee][0], pos[1] + DIRS[flee][1]];
        if (inBounds(next) && !isBlocked(next)) return flee;
      }
    }

    // ── 4. Dodge adjacent creepers with short fuse ───────────────────────────
    for (const c of (creepers || [])) {
      if (c.fuse >= 0 && c.fuse <= 2 && dist(pos, c.position) <= 2) {
        // run away from creeper
        const dx = pos[0] - c.position[0];
        const dy = pos[1] - c.position[1];
        const flee = Math.abs(dx) >= Math.abs(dy)
          ? (dx >= 0 ? 'MOVE_RIGHT' : 'MOVE_LEFT')
          : (dy >= 0 ? 'MOVE_DOWN' : 'MOVE_UP');
        const next = [pos[0] + DIRS[flee][0], pos[1] + DIRS[flee][1]];
        if (inBounds(next) && !isBlocked(next)) return flee;
      }
    }

    // ── 5. PUSH adjacent enemy bot toward danger/wall ───────────────────────
    const PUSH_DIRS = {
      PUSH_UP: [0, -1], PUSH_DOWN: [0, 1],
      PUSH_LEFT: [-1, 0], PUSH_RIGHT: [1, 0],
    };
    for (const enemy of (otherBots || [])) {
      const edx = enemy.position[0] - pos[0];
      const edy = enemy.position[1] - pos[1];
      if (Math.abs(edx) + Math.abs(edy) === 1) {
        // Enemy is adjacent — find best push direction
        for (const [pushAction, [pdx, pdy]] of Object.entries(PUSH_DIRS)) {
          if (pdx === edx && pdy === edy) {
            // Would push enemy to:
            const landX = enemy.position[0] + pdx;
            const landY = enemy.position[1] + pdy;
            const pushLandsInDanger = isInDanger([landX, landY]);
            const pushLandsInWall   = isBlocked([landX, landY]);
            // Always push — bonus if into danger or wall
            return pushAction;
          }
        }
      }
    }

    // ── 6. Grab high-value items nearby (within 5 tiles) ────────────────────
    const ITEM_PRIORITY = { damage: 5, shield: 4, speed: 3, magnet: 3, health: 2 };
    let bestItem = null, bestScore = -Infinity;
    for (const [key, item] of Object.entries(items || {})) {
      if (item.inDangerZone) continue;
      const [ix, iy] = key.split(',').map(Number);
      const d = dist(pos, [ix, iy]);
      if (d > 6) continue;
      const priority = ITEM_PRIORITY[item.type] ?? 1;
      const score = priority * 10 - d;
      if (score > bestScore) { bestScore = score; bestItem = [ix, iy]; }
    }
    if (bestItem && bestScore > 0) return moveToward(bestItem);

    // ── 7. Heal-seek if low HP and health item exists anywhere ───────────────
    if (me.health < 40) {
      let nearest = null, nearDist = Infinity;
      for (const [key, item] of Object.entries(items || {})) {
        if (item.type !== 'health' || item.inDangerZone) continue;
        const [ix, iy] = key.split(',').map(Number);
        const d = dist(pos, [ix, iy]);
        if (d < nearDist) { nearDist = d; nearest = [ix, iy]; }
      }
      if (nearest) return moveToward(nearest);
    }

    // ── 8. Chase weakest visible enemy ──────────────────────────────────────
    let target = null, targetScore = -Infinity;
    for (const enemy of (otherBots || [])) {
      if (isInDanger(enemy.position)) continue;
      const d = dist(pos, enemy.position);
      // prefer low-HP enemies; closer is better
      const score = (100 - (enemy.health ?? 100)) * 2 - d;
      if (score > targetScore) { targetScore = score; target = enemy; }
    }
    if (target) return moveToward(target.position);

    // ── 9. Idle: hold center ─────────────────────────────────────────────────
    const cx = Math.floor((arenaBounds.minX + arenaBounds.maxX) / 2);
    const cy = Math.floor((arenaBounds.minY + arenaBounds.maxY) / 2);
    if (dist(pos, [cx, cy]) > 2) return moveToward([cx, cy]);
    return 'STAY';
  }
}