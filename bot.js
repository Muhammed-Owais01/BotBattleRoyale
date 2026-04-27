// DO NOT EXPORT ANYTHING. NO EXPORT DEFAULT. NO MODULE.EXPORTS.

class Bot {
  constructor(botId) {
    this.botId = botId;
    this.turnCount = 0;

    this.lastMove = null;
    this.targetId = null;
    this.targetLockTurns = 0;
  }

  takeTurn(gameState) {
    this.turnCount++;

    const me = gameState.myBot;
    const [x, y] = me.position;

    const bots = gameState.otherBots || [];
    const spiders = gameState.spiders || [];
    const creepers = gameState.creepers || [];
    const walls = gameState.walls || [];
    const obstacles = gameState.obstacles || {};

    const directions = [
      { dx: 0, dy: -1, move: "MOVE_UP", push: "PUSH_UP" },
      { dx: 0, dy: 1, move: "MOVE_DOWN", push: "PUSH_DOWN" },
      { dx: -1, dy: 0, move: "MOVE_LEFT", push: "PUSH_LEFT" },
      { dx: 1, dy: 0, move: "MOVE_RIGHT", push: "PUSH_RIGHT" }
    ];

    const isBlocked = (nx, ny) => {
      if (walls.some(([wx, wy]) => wx === nx && wy === ny)) return true;
      if (obstacles[`${nx},${ny}`]) return true;
      return false;
    };

    const distance = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);

    const bounds = gameState.arenaBounds;

    // -------------------------------
    // 1. ALWAYS PUSH IF ADJACENT
    // -------------------------------
    for (let dir of directions) {
      const nx = x + dir.dx;
      const ny = y + dir.dy;

      const enemyBot = bots.find(b => b.position[0] === nx && b.position[1] === ny);
      const spider = spiders.find(s => s.position[0] === nx && s.position[1] === ny);
      const creeper = creepers.find(c => c.position[0] === nx && c.position[1] === ny && c.fuse === -1);

      if (enemyBot || spider || creeper) {
        return dir.push;
      }
    }

    // -------------------------------
    // 2. ESCAPE ZONE
    // -------------------------------
    if (x < bounds.minX || x > bounds.maxX || y < bounds.minY || y > bounds.maxY) {
      return this.moveTowardCenter(x, y, bounds, directions, isBlocked);
    }

    // -------------------------------
    // 3. LOW HP → DEFENSIVE MODE
    // -------------------------------
    if (me.health < 15) {
      const healMove = this.moveToClosestItem(gameState, ["health"], x, y, directions, isBlocked);
      if (healMove) return healMove;

      if (bots.length > 0) {
        let nearest = this.getClosest(me.position, bots, distance);
        return this.moveAway(x, y, nearest.position[0], nearest.position[1], directions, isBlocked);
      }
    }

    // -------------------------------
    // 4. TARGET LOCK SYSTEM
    // -------------------------------
    let target = null;

    // Keep target if still valid
    if (this.targetId && this.targetLockTurns > 0) {
      target = bots.find(b => b.id === this.targetId);
      if (target) {
        this.targetLockTurns--;
      } else {
        this.targetId = null;
      }
    }

    // Pick new target
    if (!target && bots.length > 0) {
      target = this.getClosest(me.position, bots, distance);
      this.targetId = target.id;
      this.targetLockTurns = 5; // stick for 5 turns
    }

    // -------------------------------
    // 5. CHASE TARGET (SMART)
    // -------------------------------
    if (target) {
      const dist = distance(me.position, target.position);

      // If close → commit fully
      if (dist <= 6) {
        return this.moveToward(
          x,
          y,
          target.position[0],
          target.position[1],
          directions,
          isBlocked
        );
      }
    }

    // -------------------------------
    // 6. FARM IF NO TARGET
    // -------------------------------
    if (creepers.length > 0) {
      let safe = creepers.filter(c => c.fuse === -1);
      if (safe.length > 0) {
        let c = this.getClosest(me.position, safe, distance, "position");
        return this.moveToward(x, y, c.position[0], c.position[1], directions, isBlocked);
      }
    }

    // -------------------------------
    // 7. SMART EXPLORATION
    // -------------------------------
    return this.explore(x, y, directions, isBlocked);
  }

  // -------------------------------
  // HELPERS
  // -------------------------------

  getClosest(origin, list, distance, key = "position") {
    return list.reduce((a, b) =>
      distance(origin, a[key]) < distance(origin, b[key]) ? a : b
    );
  }

  moveToward(x, y, tx, ty, directions, isBlocked) {
    let best = null;
    let bestDist = Infinity;

    for (let dir of directions) {
      const nx = x + dir.dx;
      const ny = y + dir.dy;
      if (isBlocked(nx, ny)) continue;

      const dist = Math.abs(nx - tx) + Math.abs(ny - ty);

      if (dist < bestDist) {
        bestDist = dist;
        best = dir.move;
      }
    }

    return best || this.randomMove(directions);
  }

  moveAway(x, y, tx, ty, directions, isBlocked) {
    let best = null;
    let bestDist = -Infinity;

    for (let dir of directions) {
      const nx = x + dir.dx;
      const ny = y + dir.dy;
      if (isBlocked(nx, ny)) continue;

      const dist = Math.abs(nx - tx) + Math.abs(ny - ty);

      if (dist > bestDist) {
        bestDist = dist;
        best = dir.move;
      }
    }

    return best || this.randomMove(directions);
  }

  moveTowardCenter(x, y, bounds, directions, isBlocked) {
    const cx = Math.floor((bounds.minX + bounds.maxX) / 2);
    const cy = Math.floor((bounds.minY + bounds.maxY) / 2);
    return this.moveToward(x, y, cx, cy, directions, isBlocked);
  }

  moveToClosestItem(gameState, types, x, y, directions, isBlocked) {
    const items = Object.entries(gameState.items || {})
      .filter(([_, item]) => types.includes(item.type))
      .map(([pos]) => pos.split(",").map(Number));

    if (items.length === 0) return null;

    let closest = items.reduce((a, b) =>
      Math.abs(x - a[0]) + Math.abs(y - a[1]) <
      Math.abs(x - b[0]) + Math.abs(y - b[1]) ? a : b
    );

    return this.moveToward(x, y, closest[0], closest[1], directions, isBlocked);
  }

  explore(x, y, directions, isBlocked) {
    // continue direction (smooth movement)
    if (this.lastMove && Math.random() < 0.7) {
      const dir = directions.find(d => d.move === this.lastMove);
      if (dir) {
        const nx = x + dir.dx;
        const ny = y + dir.dy;
        if (!isBlocked(nx, ny)) {
          return this.lastMove;
        }
      }
    }

    const valid = directions.filter(d => {
      const nx = x + d.dx;
      const ny = y + d.dy;
      return !isBlocked(nx, ny);
    });

    if (valid.length === 0) return "STAY";

    const choice = valid[Math.floor(Math.random() * valid.length)];
    this.lastMove = choice.move;
    return choice.move;
  }

  randomMove(directions) {
    const choice = directions[Math.floor(Math.random() * directions.length)];
    this.lastMove = choice.move;
    return choice.move;
  }
}

// Round 2

// DO NOT EXPORT ANYTHING. NO EXPORT DEFAULT. NO MODULE.EXPORTS.

class Bot {
  constructor(botId) {
    this.botId = botId;
    this.turnCount = 0;
    this.lastMove = null;
    this.targetId = null;
    this.targetLock = 0;
  }

  takeTurn(gameState) {
    this.turnCount++;

    const me = gameState.myBot;
    const [x, y] = me.position;

    // SAFE FALLBACKS
    const bots = gameState.otherBots || [];
    const creepers = gameState.creepers || [];
    const ghasts = gameState.ghasts || [];
    const bombs = gameState.bombs || [];
    const walls = gameState.walls || [];
    const obstacles = gameState.obstacles || {};

    const directions = [
      { dx: 0, dy: -1, move: "MOVE_UP", push: "PUSH_UP" },
      { dx: 0, dy: 1, move: "MOVE_DOWN", push: "PUSH_DOWN" },
      { dx: -1, dy: 0, move: "MOVE_LEFT", push: "PUSH_LEFT" },
      { dx: 1, dy: 0, move: "MOVE_RIGHT", push: "PUSH_RIGHT" }
    ];

    const isBlocked = (nx, ny) => {
      if (walls.some(([wx, wy]) => wx === nx && wy === ny)) return true;
      if (obstacles[`${nx},${ny}`]) return true;
      return false;
    };

    const distance = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);

    // -------------------------------
    // 💣 1. AVOID BOMBS (TOP PRIORITY)
    // -------------------------------
    const isDanger = (nx, ny) => {
      for (let b of bombs) {
        const d = Math.abs(nx - b.position[0]) + Math.abs(ny - b.position[1]);
        if (d <= 2) return true; // explosion radius approx
      }
      return false;
    };

    // -------------------------------
    // ⚔️ 2. PUSH ANYTHING ADJACENT
    // -------------------------------
    for (let dir of directions) {
      const nx = x + dir.dx;
      const ny = y + dir.dy;

      if (isDanger(nx, ny)) continue;

      const enemyBot = bots.find(b => b.position[0] === nx && b.position[1] === ny);
      const ghast = ghasts.find(g => g.position[0] === nx && g.position[1] === ny);
      const creeper = creepers.find(c => c.position[0] === nx && c.position[1] === ny && c.fuse === -1);

      if (enemyBot || ghast || creeper) {
        return dir.push;
      }
    }

    // -------------------------------
    // 🧠 3. LOW HP → SURVIVE
    // -------------------------------
    if (me.health < 15) {
      const safeMove = this.safeMove(x, y, directions, isBlocked, isDanger);
      if (safeMove) return safeMove;
    }

    // -------------------------------
    // 🎯 4. TARGET PRIORITY
    // -------------------------------
    let targets = [];

    // GHASTS (highest priority)
    for (let g of ghasts) {
      targets.push({ id: g.id, pos: g.position, priority: 3 });
    }

    // PLAYERS
    for (let b of bots) {
      targets.push({ id: b.id, pos: b.position, priority: 2 });
    }

    // CREEPERS
    for (let c of creepers) {
      if (c.fuse === -1) {
        targets.push({ id: c.id, pos: c.position, priority: 1 });
      }
    }

    // -------------------------------
    // 🔒 TARGET LOCK
    // -------------------------------
    let target = null;

    if (this.targetId && this.targetLock > 0) {
      target = targets.find(t => t.id === this.targetId);
      if (target) {
        this.targetLock--;
      } else {
        this.targetId = null;
      }
    }

    if (!target && targets.length > 0) {
      targets.sort((a, b) => {
        if (b.priority !== a.priority) return b.priority - a.priority;
        return distance(me.position, a.pos) - distance(me.position, b.pos);
      });

      target = targets[0];
      this.targetId = target.id;
      this.targetLock = 5;
    }

    // -------------------------------
    // 🏹 5. CHASE TARGET (SAFE)
    // -------------------------------
    if (target) {
      return this.moveTowardSafe(
        x,
        y,
        target.pos[0],
        target.pos[1],
        directions,
        isBlocked,
        isDanger
      );
    }

    // -------------------------------
    // 🧭 6. EXPLORE (SAFE)
    // -------------------------------
    return this.exploreSafe(x, y, directions, isBlocked, isDanger);
  }

  // -------------------------------
  // SAFE MOVEMENT
  // -------------------------------

  moveTowardSafe(x, y, tx, ty, directions, isBlocked, isDanger) {
    let best = null;
    let bestDist = Infinity;

    for (let dir of directions) {
      const nx = x + dir.dx;
      const ny = y + dir.dy;

      if (isBlocked(nx, ny) || isDanger(nx, ny)) continue;

      const dist = Math.abs(nx - tx) + Math.abs(ny - ty);

      if (dist < bestDist) {
        bestDist = dist;
        best = dir.move;
      }
    }

    return best || this.randomMove(directions);
  }

  safeMove(x, y, directions, isBlocked, isDanger) {
    const safe = directions.filter(d => {
      const nx = x + d.dx;
      const ny = y + d.dy;
      return !isBlocked(nx, ny) && !isDanger(nx, ny);
    });

    if (safe.length === 0) return "STAY";

    return safe[Math.floor(Math.random() * safe.length)].move;
  }

  exploreSafe(x, y, directions, isBlocked, isDanger) {
    if (this.lastMove && Math.random() < 0.7) {
      const dir = directions.find(d => d.move === this.lastMove);
      if (dir) {
        const nx = x + dir.dx;
        const ny = y + dir.dy;
        if (!isBlocked(nx, ny) && !isDanger(nx, ny)) {
          return this.lastMove;
        }
      }
    }

    const safe = directions.filter(d => {
      const nx = x + d.dx;
      const ny = y + d.dy;
      return !isBlocked(nx, ny) && !isDanger(nx, ny);
    });

    if (safe.length === 0) return "STAY";

    const choice = safe[Math.floor(Math.random() * safe.length)];
    this.lastMove = choice.move;
    return choice.move;
  }

  randomMove(directions) {
    return directions[Math.floor(Math.random() * directions.length)].move;
  }
}


// Round 3

// DO NOT EXPORT ANYTHING. NO EXPORT DEFAULT. NO MODULE.EXPORTS.

class Bot {
  constructor(botId) {
    this.botId = botId;
    this.turnCount = 0;

    this.targetId = null;
    this.targetLock = 0;

    this.lastPosKey = null;
    this.stuckTurns = 0;
    this.escapeModeTurns = 0;

    this.visits = Object.create(null);
    this.wallSet = new Set();
    this.botSet = new Set();

    this.lastMoveDir = null;
  }

  key(x, y) {
    return x + "," + y;
  }

  dirDelta(dir) {
    return {
      UP: [0, -1],
      DOWN: [0, 1],
      LEFT: [-1, 0],
      RIGHT: [1, 0],
    }[dir];
  }

  reverseDir(dir) {
    return { UP: "DOWN", DOWN: "UP", LEFT: "RIGHT", RIGHT: "LEFT" }[dir];
  }

  notePosition(x, y) {
    const k = this.key(x, y);
    this.visits[k] = (this.visits[k] || 0) + 1;

    if (this.lastPosKey === k) this.stuckTurns++;
    else {
      this.stuckTurns = 0;
      this.lastPosKey = k;
    }

    if (this.stuckTurns >= 2) this.escapeModeTurns = 5;
  }

  rebuild(gameState) {
    this.wallSet = new Set((gameState.walls || []).map(([x, y]) => this.key(x, y)));

    this.botSet = new Set(
      (gameState.otherBots || []).map(b => this.key(b.position[0], b.position[1]))
    );
  }

  isBlocked(x, y, gameState) {
    const b = gameState.arenaBounds;
    if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) return true;

    const k = this.key(x, y);
    if (this.wallSet.has(k)) return true;
    if (this.botSet.has(k)) return true;

    const obs = (gameState.obstacles || {})[k];
    if (!obs) return false;

    return obs.type === "rock" || obs.type === "pit" || obs.type === "mud";
  }

  dist(a, b) {
    return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
  }

  canReach(gameState, sx, sy, tx, ty) {
    const q = [[sx, sy, 0]];
    const vis = new Set();
    const dirs = [[0,1],[0,-1],[1,0],[-1,0]];

    while (q.length) {
      const [x, y, d] = q.shift();
      if (d > 18) continue;
      if (x === tx && y === ty) return true;

      const k = this.key(x, y);
      if (vis.has(k)) continue;
      vis.add(k);

      for (let i = 0; i < dirs.length; i++) {
        const nx = x + dirs[i][0];
        const ny = y + dirs[i][1];

        if (!this.isBlocked(nx, ny, gameState)) {
          q.push([nx, ny, d + 1]);
        }
      }
    }

    return false;
  }

  // -----------------------------
  // ONLY DASH / FIREBALL / INFERNO
  // -----------------------------
  autoUnlock(gameState) {
    if (typeof gameState.unlockSkill !== "function") return;

    const me = gameState.myBot;
    const unlocked = me.skills || {};
    const has = (id) => unlocked[id];

    const order = [
      "dash",
      "fireball",
      "inferno_wave",
    ];

    for (let i = 0; i < order.length; i++) {
      const id = order[i];
      if (!has(id)) {
        gameState.unlockSkill(id);
        return; // ONLY ONE PER TURN
      }
    }
  }

  getTarget(gameState, me, enemies) {
    if (!enemies.length) return null;

    const targets = enemies.map(e => ({
      id: e.id,
      pos: e.position,
      type: e.type
    }));

    if (this.targetId && this.targetLock > 0) {
      const t = targets.find(t => t.id === this.targetId);
      if (t) {
        this.targetLock--;
        return t;
      }
    }

    targets.sort((a, b) =>
      b.type - a.type ||
      this.dist(me.position, a.pos) - this.dist(me.position, b.pos)
    );

    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (this.canReach(gameState, me.position[0], me.position[1], t.pos[0], t.pos[1])) {
        this.targetId = t.id;
        this.targetLock = 5;
        return t;
      }
    }

    return null;
  }

  useSkills(gameState, me, target) {
    const skills = me.skills || {};
    const ready = (id) => skills[id] && skills[id].ready;

    const d = target ? this.dist(me.position, target.pos) : 999;

    // -------------------------
    // DEFENSIVE USE
    // -------------------------
    if (me.health < 18 && ready("dash")) {
      return "DASH_UP";
    }

    // -------------------------
    // OFFENSIVE USE
    // -------------------------
    if (target) {

      // INFERNO WAVE (close range burst)
      if (d <= 3 && ready("inferno_wave")) {
        const dir = this.pickDir(me.position, target.pos);
        return "INFERNO_" + dir;
      }

      // FIREBALL (mid range)
      if (d <= 7 && ready("fireball")) {
        const dir = this.pickDir(me.position, target.pos);
        return "FIREBALL_" + dir;
      }
    }

    return null;
  }

  pickDir(from, to) {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];

    if (Math.abs(dx) > Math.abs(dy)) {
      return dx > 0 ? "RIGHT" : "LEFT";
    }
    return dy > 0 ? "DOWN" : "UP";
  }

  move(gameState, me, target) {
    const dirs = ["UP", "DOWN", "LEFT", "RIGHT"];
    const options = [];

    for (let i = 0; i < dirs.length; i++) {
      const d = dirs[i];
      const [dx, dy] = this.dirDelta(d);

      const nx = me.position[0] + dx;
      const ny = me.position[1] + dy;

      if (this.isBlocked(nx, ny, gameState)) continue;

      const k = this.key(nx, ny);
      const score =
        (target ? this.dist([nx, ny], target.pos) : 0) +
        (this.visits[k] || 0) * 2;

      options.push({ d, score });
    }

    if (!options.length) return "STAY";

    const reverse = this.reverseDir(this.lastMoveDir);

    options.sort((a, b) => {
      const ra = a.d === reverse ? 2 : 0;
      const rb = b.d === reverse ? 2 : 0;
      return (a.score + ra) - (b.score + rb);
    });

    return "MOVE_" + options[0].d;
  }

  takeTurn(gameState) {
    this.turnCount++;

    const me = gameState.myBot;

    this.notePosition(me.position[0], me.position[1]);
    this.rebuild(gameState);

    // 1. unlock only dash/fireball/inferno_wave
    this.autoUnlock(gameState);

    const enemies = [
      ...(gameState.ghasts || []).map(e => ({ ...e, type: 3 })),
      ...(gameState.otherBots || []).map(e => ({ ...e, type: 2 })),
      ...(gameState.spiders || []).map(e => ({ ...e, type: 2 })),
      ...(gameState.creepers || []).map(e => ({ ...e, type: 1 })),
    ];

    // 2. PUSH
    const dirs = ["UP", "DOWN", "LEFT", "RIGHT"];

    for (let i = 0; i < dirs.length; i++) {
      const d = dirs[i];
      const [dx, dy] = this.dirDelta(d);

      const nx = me.position[0] + dx;
      const ny = me.position[1] + dy;

      if (enemies.find(e => e.position[0] === nx && e.position[1] === ny)) {
        return "PUSH_" + d;
      }
    }

    // 3. SKILLS
    const target = this.getTarget(gameState, me, enemies);
    const skill = this.useSkills(gameState, me, target);
    if (skill) return skill;

    // 4. MOVE
    const mv = this.move(gameState, me, target);
    if (mv.startsWith("MOVE_")) {
      this.lastMoveDir = mv.replace("MOVE_", "");
    }

    if (this.escapeModeTurns > 0) this.escapeModeTurns--;

    return mv;
  }
}

