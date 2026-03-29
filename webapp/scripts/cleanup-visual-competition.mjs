import { MongoClient } from 'mongodb';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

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
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

function loadScriptEnv() {
  loadEnvFile(path.resolve(__dirname, '..', '.env.local'));
  loadEnvFile(path.resolve(__dirname, '..', '.env'));
}

async function main() {
  loadScriptEnv();
  const args = parseArgs(process.argv.slice(2));

  const prefix = String(args.prefix ?? 'visual_');
  const allUsers = boolArg(args['all-users'], false);
  const allTournaments = boolArg(args['all-tournaments'], false);
  const force = boolArg(args.force, false);
  const keepAdmin = boolArg(args['keep-admin'], true);

  if ((allUsers || allTournaments) && !force) {
    throw new Error('Refusing full cleanup without --force true.');
  }

  const mongoUri = process.env.MONGO_URI;
  const dbName = process.env.MONGO_DB_NAME;
  if (!mongoUri || !dbName) {
    throw new Error('MONGO_URI and MONGO_DB_NAME are required in webapp/.env.local.');
  }

  const client = new MongoClient(mongoUri, {
    serverSelectionTimeoutMS: 10000,
    connectTimeoutMS: 10000,
  });

  await client.connect();
  const db = client.db(dbName);

  const users = db.collection('users');
  const submissions = db.collection('bot_submissions');
  const tournaments = db.collection('tournaments');
  const matchReplays = db.collection('match_replays');
  const liveMatches = db.collection('live_matches');
  const competitionResults = db.collection('competition_results');

  const prefixRegex = new RegExp(`^${escapeRegex(prefix)}`, 'i');

  const userFilter = allUsers
    ? (keepAdmin ? { is_admin: { $ne: true } } : {})
    : {
        $or: [
          { username: { $regex: prefixRegex } },
          { email: { $regex: prefixRegex } },
        ],
      };

  const usersToDelete = await users.find(userFilter).project({ _id: 1 }).toArray();
  const userIds = usersToDelete.map((u) => String(u._id));

  let botDeleteCount = 0;
  if (allUsers) {
    const botDelete = await submissions.deleteMany({});
    botDeleteCount = botDelete.deletedCount;
  } else if (userIds.length > 0) {
    const botDelete = await submissions.deleteMany({ user_id: { $in: userIds } });
    botDeleteCount = botDelete.deletedCount;
  }

  const userDelete = await users.deleteMany(userFilter);

  let tournamentDeleteCount = 0;
  let replayDeleteCount = 0;
  let liveDeleteCount = 0;
  let competitionDeleteCount = 0;

  if (allTournaments) {
    const replayDelete = await matchReplays.deleteMany({});
    const liveDelete = await liveMatches.deleteMany({});
    const tournamentDelete = await tournaments.deleteMany({});
    const compDelete = await competitionResults.deleteMany({});

    replayDeleteCount = replayDelete.deletedCount;
    liveDeleteCount = liveDelete.deletedCount;
    tournamentDeleteCount = tournamentDelete.deletedCount;
    competitionDeleteCount = compDelete.deletedCount;
  } else {
    const tFilter = { name: { $regex: prefixRegex } };
    const taggedTournaments = await tournaments.find(tFilter).project({ _id: 1 }).toArray();
    const tournamentIds = taggedTournaments.map((t) => String(t._id));

    if (tournamentIds.length > 0) {
      const replayDelete = await matchReplays.deleteMany({ tournament_id: { $in: tournamentIds } });
      const liveDelete = await liveMatches.deleteMany({ tournament_id: { $in: tournamentIds } });
      const tournamentDelete = await tournaments.deleteMany({ _id: { $in: taggedTournaments.map((t) => t._id) } });

      replayDeleteCount = replayDelete.deletedCount;
      liveDeleteCount = liveDelete.deletedCount;
      tournamentDeleteCount = tournamentDelete.deletedCount;
    }

    const compDelete = await competitionResults.deleteMany({ competition_name: { $regex: prefixRegex } });
    competitionDeleteCount = compDelete.deletedCount;
  }

  console.log('Visual cleanup complete.');
  console.log(`DB: ${dbName}`);
  console.log(`Mode: users=${allUsers ? 'ALL' : `prefix:${prefix}`}, tournaments=${allTournaments ? 'ALL' : `prefix:${prefix}`}`);
  console.log(`Users deleted: ${userDelete.deletedCount}`);
  console.log(`Bots deleted: ${botDeleteCount}`);
  console.log(`Tournaments deleted: ${tournamentDeleteCount}`);
  console.log(`Match replays deleted: ${replayDeleteCount}`);
  console.log(`Live matches deleted: ${liveDeleteCount}`);
  console.log(`Competition results deleted: ${competitionDeleteCount}`);

  await client.close();
}

main().catch((error) => {
  console.error('Cleanup failed:', error.message);
  process.exitCode = 1;
});
