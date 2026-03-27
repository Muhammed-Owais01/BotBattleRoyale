import { MongoClient } from 'mongodb';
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

async function main() {
  loadScriptEnv();
  const args = parseArgs(process.argv.slice(2));
  const prefix = String(args.prefix ?? 'loadtest');
  const purgeTournaments = boolArg(args['purge-tournaments'], false);
  const purgeActive = boolArg(args['purge-active'], false);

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

  const taggedUsers = await users.find({ load_test_tag: prefix }).project({ _id: 1 }).toArray();
  const userIds = taggedUsers.map(u => String(u._id));

  const botDelete = await submissions.deleteMany({
    $or: [
      { load_test_tag: prefix },
      ...(userIds.length > 0 ? [{ user_id: { $in: userIds } }] : []),
    ],
  });

  const userDelete = await users.deleteMany({ load_test_tag: prefix });

  let tournamentDeleteCount = 0;
  let replayDeleteCount = 0;
  let liveDeleteCount = 0;
  let competitionDeleteCount = 0;
  let activeCompetitionResetCount = 0;

  if (purgeTournaments) {
    const tournaments = db.collection('tournaments');
    const matchReplays = db.collection('match_replays');
    const liveMatches = db.collection('live_matches');
    const competitionResults = db.collection('competition_results');

    const taggedTournaments = await tournaments.find({
      $or: [
        { load_test_tag: prefix },
        { name: { $regex: `^${prefix}`, $options: 'i' } },
      ],
    }).project({ _id: 1 }).toArray();

    const tournamentIds = taggedTournaments.map(t => String(t._id));

    if (tournamentIds.length > 0) {
      const replayDelete = await matchReplays.deleteMany({ tournament_id: { $in: tournamentIds } });
      replayDeleteCount = replayDelete.deletedCount;

      const liveDelete = await liveMatches.deleteMany({ tournament_id: { $in: tournamentIds } });
      liveDeleteCount = liveDelete.deletedCount;

      const tournamentDelete = await tournaments.deleteMany({ _id: { $in: taggedTournaments.map(t => t._id) } });
      tournamentDeleteCount = tournamentDelete.deletedCount;
    }

    const compDelete = await competitionResults.deleteMany({
      competition_name: { $regex: prefix, $options: 'i' },
    });
    competitionDeleteCount = compDelete.deletedCount;
  }

  if (purgeActive) {
    const tournaments = db.collection('tournaments');
    const resetResult = await tournaments.updateMany(
      { competition_phase: { $exists: true, $nin: ['setup', 'completed'] } },
      {
        $set: {
          competition_phase: 'completed',
          status: 'completed',
          submissions_locked: false,
          coding_deadline: null,
          updated_at: new Date(),
        },
      },
    );
    activeCompetitionResetCount = resetResult.modifiedCount;
  }

  console.log('Load-test cleanup complete.');
  console.log(`DB: ${dbName}`);
  console.log(`Tag: ${prefix}`);
  console.log(`Users deleted: ${userDelete.deletedCount}`);
  console.log(`Bots deleted: ${botDelete.deletedCount}`);
  if (purgeTournaments) {
    console.log(`Tournaments deleted: ${tournamentDeleteCount}`);
    console.log(`Match replays deleted: ${replayDeleteCount}`);
    console.log(`Live matches deleted: ${liveDeleteCount}`);
    console.log(`Competition results deleted: ${competitionDeleteCount}`);
  }
  if (purgeActive) {
    console.log(`Active competitions reset: ${activeCompetitionResetCount}`);
  }

  await client.close();
}

main().catch((error) => {
  console.error('Cleanup failed:', error.message);
  process.exitCode = 1;
});
