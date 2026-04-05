//prompt: "make an efficent survivir bot using this template"

// DO NOT EXPORT ANYTHING. NO EXPORT DEFAULT. NO MODULE.EXPORTS.
class Bot {
  constructor(botId) {
    this.botId = botId;
    this.turnCount = 0;
  }

  takeTurn(gameState) {
    this.turnCount++;
    const { myBot: me, arenaBounds: bounds, walls, obstacles, items, otherBots, creepers, spiders, pulse, arenaSize } = gameState;
    const [px, py] = me.position;

    // ── Helpers ──────────────────────────────────────────────────────────────
    const key = (x, y) => `${x},${y}`;
    const inBounds = (x, y) =>
      x >= bounds.minX && x <= bounds.maxX &&
      y >= bounds.minY && y <= bounds.maxY;
    const isWall = (x, y) => walls.some(([wx, wy]) => wx === x && wy === y);
    const isBlocked = (x, y) => {
      if (!inBounds(x, y)) return true;
      if (isWall(x, y)) return true;
      const obs = obstacles[key(x, y)];
      if (obs && (obs.type === 'rock' || obs.type === 'pit')) return true;
      return false;
    };
    const dist = (ax, ay, bx, by) => Math.abs(ax - bx) + Math.abs(ay - by);
    const cx = Math.floor((bounds.minX + bounds.maxX) / 2);
    const cy = Math.floor((bounds.minY + bounds.maxY) / 2);

    // Directional deltas: action → [dx, dy, opposite_push]
    const DIRS = {
      MOVE_UP:    { dx: 0, dy: -1, push: 'PUSH_DOWN' },
      MOVE_DOWN:  { dx: 0, dy:  1, push: 'PUSH_UP'   },
      MOVE_LEFT:  { dx: -1, dy: 0, push: 'PUSH_RIGHT' },
      MOVE_RIGHT: { dx:  1, dy: 0, push: 'PUSH_LEFT'  },
    };
    const MOVE_ACTIONS = Object.keys(DIRS);

    // Candidates after applying a move
    const nextPos = (action) => {
      const d = DIRS[action];
      return [px + d.dx, py + d.dy];
    };

    // ── Threat map ────────────────────────────────────────────────────────────
    const dangerAt = (x, y) => {
      let danger = 0;
      // Out-of-bounds zone
      if (!inBounds(x, y)) danger += 100;
      // Active pulse: distance from arena center <= pulse.radius is hit
      if (pulse?.active) {
        const arenaCX = Math.floor(arenaSize[0] / 2);
        const arenaCY = Math.floor(arenaSize[1] / 2);
        if (dist(x, y, arenaCX, arenaCY) <= pulse.radius) danger += 60;
      }
      // Creepers — avoid if fuse is counting down
      for (const c of (creepers || [])) {
        const d = dist(x, y, c.position[0], c.position[1]);
        if (c.fuse >= 0 && d <= 2) danger += (3 - d) * 40; // blast radius ~2
        else if (d <= 1) danger += 20; // idle but still risky to step on
      }
      // Spiders
      for (const s of (spiders || [])) {
        const d = dist(x, y, s.position[0], s.position[1]);
        if (d <= 1) danger += 35;
        else if (d <= 2) danger += 10;
      }
      // Enemy bots
      for (const bot of (otherBots || [])) {
        const d = dist(x, y, bot.position[0], bot.position[1]);
        if (d <= 1) danger += 25;
      }
      // Pit
      const obs = obstacles?.[key(x, y)];
      if (obs?.type === 'pit') danger += 80;
      return danger;
    };

    // ── Push logic: if enemy is adjacent, push them away ────────────────────
    const tryPush = () => {
      for (const bot of (otherBots || [])) {
        const [bx, by] = bot.position;
        if (dist(px, py, bx, by) === 1) {
          const ddx = bx - px, ddy = by - py;
          if (ddx === 1)  return 'PUSH_RIGHT';
          if (ddx === -1) return 'PUSH_LEFT';
          if (ddy === 1)  return 'PUSH_DOWN';
          if (ddy === -1) return 'PUSH_UP';
        }
      }
      return null;
    };

    // ── Score each move ───────────────────────────────────────────────────────
    const scoreMove = (action) => {
      const [nx, ny] = nextPos(action);
      if (isBlocked(nx, ny)) return -Infinity;

      let score = 0;
      // Penalise danger
      score -= dangerAt(nx, ny) * 2;

      // Reward items
      const item = items?.[key(nx, ny)];
      if (item && !item.inDangerZone) {
        if (item.type === 'health')  score += me.health < 60 ? 80 : 20;
        if (item.type === 'shield')  score += me.shieldHp < 30 ? 60 : 15;
        if (item.type === 'speed')   score += 40;
        if (item.type === 'damage')  score += 35;
        if (item.type === 'magnet')  score += 30;
      }

      // Reward staying near safe-zone center (soft pressure)
      const distToCenter = dist(nx, ny, cx, cy);
      score -= distToCenter * 1.5;

      // Small reward for moving into bounds if currently drifting out
      if (!inBounds(px, py) && inBounds(nx, ny)) score += 120;

      // Penalise mud/ice slightly (unpredictable)
      const obs = obstacles?.[key(nx, ny)];
      if (obs?.type === 'mud') score -= 10;

      return score;
    };

    // ── Decision pipeline ─────────────────────────────────────────────────────

    // 1) Emergency: if stunned, nothing to do
    if (me.stunned) return 'STAY';

    // 2) If health is critical and an enemy is right next to us, push them
    if (me.health < 30) {
      const push = tryPush();
      if (push) return push;
    }

    // 3) Score all moves + STAY
    const moveCandidates = [...MOVE_ACTIONS, 'STAY'];
    let best = 'STAY', bestScore = -Infinity;
    for (const action of moveCandidates) {
      const [nx, ny] = action === 'STAY' ? [px, py] : nextPos(action);
      const s = action === 'STAY'
        ? (dangerAt(px, py) > 0 ? -dangerAt(px, py) * 2 - 5 : 0) - dist(px, py, cx, cy) * 1.5
        : scoreMove(action);
      if (s > bestScore) { bestScore = s; best = action; }
    }

    return best;
  }
}