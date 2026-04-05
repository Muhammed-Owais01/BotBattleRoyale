// prompt: "make an efficient defensive bot using this template"

class Bot {
  constructor(botId) {
    this.botId = botId;
    this.turnCount = 0;
  }

  takeTurn(gameState) {
    this.turnCount++;

    const me = gameState.myBot;
    const [x, y] = me.position;

    const bounds = gameState.arenaBounds;
    const walls = new Set(gameState.walls.map(w => w.join(",")));
    const obstacles = gameState.obstacles || {};
    const items = gameState.items || {};
    const otherBots = gameState.otherBots || [];
    const creepers = gameState.creepers || [];
    const spiders = gameState.spiders || [];
    const pulse = gameState.pulse;

    const directions = [
      { move: "MOVE_UP", dx: 0, dy: -1 },
      { move: "MOVE_DOWN", dx: 0, dy: 1 },
      { move: "MOVE_LEFT", dx: -1, dy: 0 },
      { move: "MOVE_RIGHT", dx: 1, dy: 0 },
      { move: "STAY", dx: 0, dy: 0 }
    ];

    function key(nx, ny) {
      return `${nx},${ny}`;
    }

    function isInside(nx, ny) {
      return nx >= bounds.minX && nx <= bounds.maxX &&
             ny >= bounds.minY && ny <= bounds.maxY;
    }

    function isBlocked(nx, ny) {
      return walls.has(key(nx, ny)) || obstacles[key(nx, ny)];
    }

    function dist(ax, ay, bx, by) {
      return Math.abs(ax - bx) + Math.abs(ay - by);
    }

    // 🎯 Find defensive item (health/shield priority)
    let targetItem = null;
    let bestItemScore = -Infinity;

    for (let pos in items) {
      const [ix, iy] = pos.split(",").map(Number);
      const item = items[pos];

      let score = 0;

      if (item.type === "health") score += 100;
      if (item.type === "shield") score += 80;
      if (item.type === "armor") score += 60;

      score -= dist(x, y, ix, iy);

      if (score > bestItemScore) {
        bestItemScore = score;
        targetItem = [ix, iy];
      }
    }

    // ⚠️ Danger scoring
    function danger(nx, ny) {
      let d = 0;

      // Out of bounds = death
      if (!isInside(nx, ny)) d += 1000;

      // Creepers
      for (let c of creepers) {
        const [cx, cy] = c.position;
        const distance = dist(nx, ny, cx, cy);
        if (distance <= 2) d += 80;
      }

      // Spiders (melee threat)
      for (let s of spiders) {
        const [sx, sy] = s.position;
        const distance = dist(nx, ny, sx, sy);
        if (distance <= 1) d += 60;
      }

      // Other bots
      for (let b of otherBots) {
        const [bx, by] = b.position;
        const distance = dist(nx, ny, bx, by);

        if (distance <= 1) d += 100; // adjacent = danger
        else if (distance <= 3) d += 30;
      }

      // Pulse
      if (pulse.active) {
        const centerX = 29;
        const centerY = 19;
        const dCenter = dist(nx, ny, centerX, centerY);
        if (dCenter > pulse.radius) d += 70;
      }

      return d;
    }

    // 💥 Check PUSH opportunity (defensive use)
    function getPushAction() {
      for (let b of otherBots) {
        const [bx, by] = b.position;

        if (dist(x, y, bx, by) === 1) {
          const dx = bx - x;
          const dy = by - y;

          const pushX = bx + dx;
          const pushY = by + dy;

          // If pushing sends enemy out of bounds or into danger → do it
          if (!isInside(pushX, pushY) || danger(pushX, pushY) > 50) {
            if (dx === 1) return "PUSH_RIGHT";
            if (dx === -1) return "PUSH_LEFT";
            if (dy === 1) return "PUSH_DOWN";
            if (dy === -1) return "PUSH_UP";
          }
        }
      }
      return null;
    }

    // Try PUSH first (only if safe advantage)
    const pushMove = getPushAction();
    if (pushMove) return pushMove;

    // 🧠 Evaluate moves
    let bestMove = "STAY";
    let bestScore = -Infinity;

    for (let dir of directions) {
      const nx = x + dir.dx;
      const ny = y + dir.dy;

      if (isBlocked(nx, ny)) continue;

      let score = 0;

      // Avoid danger heavily
      score -= danger(nx, ny) * 5;

      // Move toward defensive item
      if (targetItem) {
        score -= dist(nx, ny, targetItem[0], targetItem[1]);
      }

      // Stay near safe center (but not too aggressive)
      const cx = Math.floor((bounds.minX + bounds.maxX) / 2);
      const cy = Math.floor((bounds.minY + bounds.maxY) / 2);
      score -= dist(nx, ny, cx, cy) * 0.3;

      // Prefer not staying still unless safe
      if (dir.move === "STAY") score -= 5;

      // Slight randomness
      score += Math.random();

      if (score > bestScore) {
        bestScore = score;
        bestMove = dir.move;
      }
    }

    return bestMove;
  }
}