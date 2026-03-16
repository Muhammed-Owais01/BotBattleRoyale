import { MongoClient } from 'mongodb';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const raw = fs.readFileSync(filePath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    let value = trimmed.slice(eqIndex + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function loadScriptEnv() {
  const envLocalPath = path.resolve(__dirname, '..', '.env.local');
  const envPath = path.resolve(__dirname, '..', '.env');
  loadEnvFile(envLocalPath);
  loadEnvFile(envPath);
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      args[key] = true;
    } else {
      args[key] = next;
      i++;
    }
  }
  return args;
}

function boolArg(value, fallback = false) {
  if (value === undefined) return fallback;
  if (typeof value === 'boolean') return value;
  return ['1', 'true', 'yes', 'y'].includes(String(value).toLowerCase());
}

function buildBotCode(strategy) {
  const common = `
class Bot {
  constructor(id) {
    this.botId = id;
    this.lastDir = 'UP';
  }
  chooseDirection() {
    const dirs = ['UP', 'DOWN', 'LEFT', 'RIGHT'];
    return dirs[Math.floor(Math.random() * dirs.length)];
  }
`;

  const logicMap = {
    random: `
  takeTurn(gs) {
    const moves = ['MOVE_UP', 'MOVE_DOWN', 'MOVE_LEFT', 'MOVE_RIGHT', 'STAY'];
    return moves[Math.floor(Math.random() * moves.length)];
  }
}
`,
    chaser: `
  takeTurn(gs) {
    const me = gs.myBot;
    const enemies = gs.otherBots || [];
    if (enemies.length === 0) return 'STAY';
    let nearest = enemies[0];
    let bestDist = Infinity;
    for (const enemy of enemies) {
      const d = Math.abs(enemy.position[0] - me.position[0]) + Math.abs(enemy.position[1] - me.position[1]);
      if (d < bestDist) {
        bestDist = d;
        nearest = enemy;
      }
    }
    const dx = nearest.position[0] - me.position[0];
    const dy = nearest.position[1] - me.position[1];
    if (bestDist === 1) {
      if (dx === 1) return 'PUSH_RIGHT';
      if (dx === -1) return 'PUSH_LEFT';
      if (dy === 1) return 'PUSH_DOWN';
      if (dy === -1) return 'PUSH_UP';
    }
    if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'MOVE_RIGHT' : 'MOVE_LEFT';
    return dy > 0 ? 'MOVE_DOWN' : 'MOVE_UP';
  }
}
`,
    edge_runner: `
  takeTurn(gs) {
    const me = gs.myBot;
    const b = gs.arenaBounds;
    const targets = [
      [b.minX + 1, b.minY + 1],
      [b.maxX - 1, b.minY + 1],
      [b.maxX - 1, b.maxY - 1],
      [b.minX + 1, b.maxY - 1],
    ];
    const t = targets[(gs.turn || 0) % targets.length];
    const dx = t[0] - me.position[0];
    const dy = t[1] - me.position[1];
    if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'MOVE_RIGHT' : 'MOVE_LEFT';
    return dy > 0 ? 'MOVE_DOWN' : 'MOVE_UP';
  }
}
`,
    opportunist: `
  takeTurn(gs) {
    const me = gs.myBot;
    const enemies = gs.otherBots || [];
    for (const enemy of enemies) {
      const dx = enemy.position[0] - me.position[0];
      const dy = enemy.position[1] - me.position[1];
      if (Math.abs(dx) + Math.abs(dy) === 1) {
        if (dx === 1) return 'PUSH_RIGHT';
        if (dx === -1) return 'PUSH_LEFT';
        if (dy === 1) return 'PUSH_DOWN';
        if (dy === -1) return 'PUSH_UP';
      }
    }
    if (gs.turn % 5 === 0) return 'STAY';
    return 'MOVE_' + this.chooseDirection();
  }
}
`,
  };

  return `${common}${logicMap[strategy] || logicMap.random}`;
}

async function main() {
  loadScriptEnv();
  const args = parseArgs(process.argv.slice(2));

  const playerCount = Math.max(2, Number(args.players ?? 200));
  const prefix = String(args.prefix ?? 'loadtest');
  const password = String(args.password ?? 'loadtest123');
  const cleanFirst = !boolArg(args['keep-existing'], false);
  const createAdmin = boolArg(args['create-admin'], true);

  const mongoUri = process.env.MONGO_URI;
  const dbName = process.env.MONGO_DB_NAME;

  if (!mongoUri || !dbName) {
    throw new Error('MONGO_URI and MONGO_DB_NAME are required. Add them to webapp/.env.local before running.');
  }

  const client = new MongoClient(mongoUri, {
    serverSelectionTimeoutMS: 10000,
    connectTimeoutMS: 10000,
  });

  await client.connect();
  const db = client.db(dbName);

  const users = db.collection('users');
  const submissions = db.collection('bot_submissions');

  await users.createIndex({ username: 1 }, { unique: true });
  await users.createIndex({ email: 1 }, { unique: true });

  if (cleanFirst) {
    const existingUsers = await users.find({ load_test_tag: prefix }).project({ _id: 1 }).toArray();
    if (existingUsers.length > 0) {
      const ids = existingUsers.map(u => String(u._id));
      await submissions.deleteMany({ user_id: { $in: ids } });
      await users.deleteMany({ load_test_tag: prefix });
    }
    await submissions.deleteMany({ load_test_tag: prefix });
  }

  if (createAdmin) {
    const existingAdmin = await users.findOne({ username: 'admin' });
    if (!existingAdmin) {
      const adminHash = await bcrypt.hash('admin123', 10);
      await users.insertOne({
        username: 'admin',
        email: 'admin@vibecoding.com',
        password_hash: adminHash,
        is_admin: true,
        created_at: new Date(),
      });
    }
  }

  const sharedHash = await bcrypt.hash(password, 10);
  const width = String(playerCount).length;
  const now = new Date();
  const strategies = ['random', 'chaser', 'edge_runner', 'opportunist'];

  const userDocs = [];
  for (let i = 1; i <= playerCount; i++) {
    const index = String(i).padStart(width, '0');
    const username = `${prefix}_user_${index}`;
    userDocs.push({
      username,
      email: `${username}@loadtest.local`,
      password_hash: sharedHash,
      is_admin: false,
      created_at: now,
      load_test_tag: prefix,
    });
  }

  const userInsert = await users.insertMany(userDocs, { ordered: false });
  const insertedIds = Object.values(userInsert.insertedIds);

  const botDocs = insertedIds.map((id, idx) => {
    const strategy = strategies[idx % strategies.length];
    return {
      user_id: String(id),
      bot_name: `lt_bot_${String(idx + 1).padStart(width, '0')}`,
      code: buildBotCode(strategy),
      submitted_at: now,
      updated_at: now,
      is_active: true,
      load_test_tag: prefix,
    };
  });

  await submissions.insertMany(botDocs, { ordered: false });

  console.log('Load-test seed complete.');
  console.log(`DB: ${dbName}`);
  console.log(`Tag: ${prefix}`);
  console.log(`Users created: ${userDocs.length}`);
  console.log(`Bots created: ${botDocs.length}`);
  console.log(`Test user password: ${password}`);

  await client.close();
}

main().catch(async (error) => {
  console.error('Seed failed:', error.message);
  process.exitCode = 1;
});
