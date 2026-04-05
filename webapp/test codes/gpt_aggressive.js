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

    // 🎯 Find nearest enemy
    let targetEnemy = null;
    let minDist = Infinity;

    for (let b of otherBots) {
      const [bx, by] = b.position;
      const d = dist(x, y, bx, by);

      if (d < minDist) {
        minDist = d;
        targetEnemy = b;
      }
    }

    // 💥 PUSH if possible (AGGRESSIVE)
    if (targetEnemy && minDist === 1) {
      const [bx, by] = targetEnemy.position;
      const dx = bx - x;
      const dy = by - y;

      if (dx === 1) return "PUSH_RIGHT";
      if (dx === -1) return "PUSH_LEFT";
      if (dy === 1) return "PUSH_DOWN";
      if (dy === -1) return "PUSH_UP";
    }

    // 🎯 Offensive item targeting
    let targetItem = null;
    let bestItemScore = -Infinity;

    for (let pos in items) {
      const [ix, iy] = pos.split(",").map(Number);
      const item = items[pos];

      let score = 0;

      if (item.type === "damage") score += 100;
      if (item.type === "speed") score += 80;
      if (item.type === "magnet") score += 60;

      score -= dist(x, y, ix, iy);

      if (score > bestItemScore) {
        bestItemScore = score;
        targetItem = [ix, iy];
      }
    }

    // ⚠️ Basic danger (less defensive than before)
    function danger(nx, ny) {
      let d = 0;

      if (!isInside(nx, ny)) d += 1000;

      for (let c of creepers) {
        const [cx, cy] = c.position;
        if (dist(nx, ny, cx, cy) <= 2) d += 40;
      }

      if (pulse.active) {
        const centerX = 29;
        const centerY = 19;
        if (dist(nx, ny, centerX, centerY) > pulse.radius) d += 60;
      }

      return d;
    }

    // 🧠 Evaluate moves (AGGRESSIVE SCORING)
    let bestMove = "STAY";
    let bestScore = -Infinity;

    for (let dir of directions) {
      const nx = x + dir.dx;
      const ny = y + dir.dy;

      if (isBlocked(nx, ny)) continue;

      let score = 0;

      // Less fear, but not suicidal
      score -= danger(nx, ny) * 3;

      // 🎯 Chase enemy HARD
      if (targetEnemy) {
        const [tx, ty] = targetEnemy.position;
        score -= dist(nx, ny, tx, ty) * 5;
      }

      // ⚡ Go for offensive items if no close enemy
      if (targetItem && minDist > 3) {
        score -= dist(nx, ny, targetItem[0], targetItem[1]) * 2;
      }

      // Stay somewhat central
      const cx = Math.floor((bounds.minX + bounds.maxX) / 2);
      const cy = Math.floor((bounds.minY + bounds.maxY) / 2);
      score -= dist(nx, ny, cx, cy) * 0.2;

      // Encourage movement
      if (dir.move === "STAY") score -= 10;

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