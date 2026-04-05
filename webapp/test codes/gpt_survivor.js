//prompt: "make an efficent survivir bot using this template"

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

    function isInsideBounds(nx, ny) {
      return nx >= bounds.minX && nx <= bounds.maxX &&
             ny >= bounds.minY && ny <= bounds.maxY;
    }

    function isBlocked(nx, ny) {
      const key = `${nx},${ny}`;
      return walls.has(key) || obstacles[key];
    }

    function distance(ax, ay, bx, by) {
      return Math.abs(ax - bx) + Math.abs(ay - by);
    }

    // 🎯 Find nearest good item
    let targetItem = null;
    let minItemDist = Infinity;

    for (let key in items) {
      const [ix, iy] = key.split(",").map(Number);
      const item = items[key];

      // prioritize health if low
      if (me.health < 60 && item.type !== "health") continue;

      const d = distance(x, y, ix, iy);
      if (d < minItemDist) {
        minItemDist = d;
        targetItem = [ix, iy];
      }
    }

    // 🧨 Danger evaluation
    function dangerScore(nx, ny) {
      let danger = 0;

      // Outside safe zone = huge danger
      if (!isInsideBounds(nx, ny)) danger += 1000;

      // Creepers
      for (let c of creepers) {
        const [cx, cy] = c.position;
        const d = distance(nx, ny, cx, cy);
        if (d <= 2) danger += 50;
      }

      // Other bots
      for (let b of otherBots) {
        const [bx, by] = b.position;
        const d = distance(nx, ny, bx, by);
        if (d <= 1) danger += 30;
      }

      // Pulse
      if (pulse.active) {
        const centerX = 29;
        const centerY = 19;
        const d = distance(nx, ny, centerX, centerY);
        if (d > pulse.radius) danger += 40;
      }

      return danger;
    }

    // 🧠 Decision: choose best move
    let bestMove = "STAY";
    let bestScore = -Infinity;

    for (let dir of directions) {
      const nx = x + dir.dx;
      const ny = y + dir.dy;

      if (isBlocked(nx, ny)) continue;

      let score = 0;

      // Stay alive
      score -= dangerScore(nx, ny) * 5;

      // Move toward item
      if (targetItem) {
        const d = distance(nx, ny, targetItem[0], targetItem[1]);
        score -= d;
      }

      // Stay near safe center
      const cx = Math.floor((bounds.minX + bounds.maxX) / 2);
      const cy = Math.floor((bounds.minY + bounds.maxY) / 2);
      score -= distance(nx, ny, cx, cy) * 0.5;

      // Slight randomness (avoids predictable traps)
      score += Math.random();

      if (score > bestScore) {
        bestScore = score;
        bestMove = dir.move;
      }
    }

    return bestMove;
  }
}