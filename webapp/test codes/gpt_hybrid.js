//prompt: "make an efficient hybrid bot using this template"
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

    const key = (nx, ny) => `${nx},${ny}`;

    const isInside = (nx, ny) =>
      nx >= bounds.minX && nx <= bounds.maxX &&
      ny >= bounds.minY && ny <= bounds.maxY;

    const isBlocked = (nx, ny) =>
      walls.has(key(nx, ny)) || obstacles[key(nx, ny)];

    const dist = (ax, ay, bx, by) =>
      Math.abs(ax - bx) + Math.abs(ay - by);

    // 🧠 MODE SELECTION
    let mode = "BALANCED";

    if (me.health < 40 || me.shieldHp === 0) {
      mode = "DEFENSIVE";
    } else if (me.health > 70 && me.shieldHp > 20) {
      mode = "AGGRESSIVE";
    }

    // 🎯 Find nearest enemy
    let nearestEnemy = null;
    let minEnemyDist = Infinity;

    for (let b of otherBots) {
      const d = dist(x, y, ...b.position);
      if (d < minEnemyDist) {
        minEnemyDist = d;
        nearestEnemy = b;
      }
    }

    // 💥 PUSH LOGIC (smart)
    function getPush() {
      if (!nearestEnemy || minEnemyDist !== 1) return null;

      const [bx, by] = nearestEnemy.position;
      const dx = bx - x;
      const dy = by - y;

      const pushX = bx + dx;
      const pushY = by + dy;

      if (!isInside(pushX, pushY)) {
        if (dx === 1) return "PUSH_RIGHT";
        if (dx === -1) return "PUSH_LEFT";
        if (dy === 1) return "PUSH_DOWN";
        if (dy === -1) return "PUSH_UP";
      }

      return null;
    }

    const pushMove = getPush();
    if (pushMove) return pushMove;

    // 🎁 Item targeting (depends on mode)
    let targetItem = null;
    let bestItemScore = -Infinity;

    for (let pos in items) {
      const [ix, iy] = pos.split(",").map(Number);
      const item = items[pos];

      let score = 0;

      if (mode === "DEFENSIVE") {
        if (item.type === "health") score += 100;
        if (item.type === "shield") score += 80;
      } else if (mode === "AGGRESSIVE") {
        if (item.type === "damage") score += 100;
        if (item.type === "speed") score += 80;
      } else {
        score += 50; // balanced
      }

      score -= dist(x, y, ix, iy);

      if (score > bestItemScore) {
        bestItemScore = score;
        targetItem = [ix, iy];
      }
    }

    // ⚠️ Danger calculation
    function danger(nx, ny) {
      let d = 0;

      if (!isInside(nx, ny)) d += 1000;

      for (let c of creepers) {
        if (dist(nx, ny, ...c.position) <= 2) d += 50;
      }

      for (let s of spiders) {
        if (dist(nx, ny, ...s.position) <= 1) d += 50;
      }

      if (pulse.active) {
        const centerX = 29;
        const centerY = 19;
        if (dist(nx, ny, centerX, centerY) > pulse.radius) d += 70;
      }

      return d;
    }

    // 🧠 Decision scoring
    let bestMove = "STAY";
    let bestScore = -Infinity;

    for (let dir of directions) {
      const nx = x + dir.dx;
      const ny = y + dir.dy;

      if (isBlocked(nx, ny)) continue;

      let score = 0;

      // Avoid danger (weight depends on mode)
      if (mode === "DEFENSIVE") score -= danger(nx, ny) * 5;
      else if (mode === "BALANCED") score -= danger(nx, ny) * 3;
      else score -= danger(nx, ny) * 2;

      // Enemy interaction
      if (nearestEnemy) {
        const [ex, ey] = nearestEnemy.position;

        if (mode === "AGGRESSIVE") {
          score -= dist(nx, ny, ex, ey) * 5;
        } else if (mode === "DEFENSIVE") {
          score += dist(nx, ny, ex, ey) * 3;
        } else {
          score -= dist(nx, ny, ex, ey);
        }
      }

      // Item targeting
      if (targetItem) {
        score -= dist(nx, ny, targetItem[0], targetItem[1]) * 2;
      }

      // Stay near center
      const cx = Math.floor((bounds.minX + bounds.maxX) / 2);
      const cy = Math.floor((bounds.minY + bounds.maxY) / 2);
      score -= dist(nx, ny, cx, cy) * 0.3;

      // Avoid staying still
      if (dir.move === "STAY") score -= 5;

      score += Math.random();

      if (score > bestScore) {
        bestScore = score;
        bestMove = dir.move;
      }
    }

    return bestMove;
  }
}