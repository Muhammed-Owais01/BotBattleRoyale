/**
 * Seed 50 manual tournament users + submissions from test bot code.
 *
 * Usage:
 *   npm run seed:manual:tournament
 *
 * Optional env vars:
 *   SEED_USER_COUNT=50
 *   SEED_USERNAME_PREFIX=manual_seed_user
 *   SEED_PASSWORD=SeedPass123!
 *   SEED_EMAIL_DOMAIN=seed.botbattle.local
 */

import * as fs from 'fs';
import * as path from 'path';
import { getDb } from '../src/lib/db';
import {
  createUser,
  createSubmission,
  deactivateUserBots,
  findUserByUsername,
} from '../src/lib/models';

interface BotCodeFile {
  fileName: string;
  botBaseName: string;
  code: string;
}

interface SeedAssignment {
  index: number;
  userNumber: number;
  username: string;
  email: string;
  password: string;
  botName: string;
  sourceFile: string;
}

function loadEnv(projectRoot: string) {
  const envFiles = ['.env', '.env.local'];

  for (const file of envFiles) {
    const envPath = path.join(projectRoot, file);
    if (!fs.existsSync(envPath)) continue;

    const envContent = fs.readFileSync(envPath, 'utf-8');
    for (const line of envContent.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;

      const eqIndex = trimmed.indexOf('=');
      if (eqIndex <= 0) continue;

      const key = trimmed.slice(0, eqIndex).trim();
      let value = trimmed.slice(eqIndex + 1).trim();

      // Remove surrounding quotes if present
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }

      // Keep explicit shell env values if they are already set.
      if (!process.env[key]) {
        process.env[key] = value;
      }
    }
  }
}

function sanitizeBotBaseName(fileName: string): string {
  return fileName
    .replace(/\.js$/i, '')
    .replace(/[^a-zA-Z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function csvEscape(value: string): string {
  if (value.includes(',') || value.includes('"') || value.includes('\n')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

async function loadBotCodeFiles(testCodesDir: string): Promise<BotCodeFile[]> {
  if (!fs.existsSync(testCodesDir)) {
    throw new Error(`Test code directory not found: ${testCodesDir}`);
  }

  const files = fs
    .readdirSync(testCodesDir)
    .filter((file) => file.endsWith('.js'))
    .sort((a, b) => a.localeCompare(b));

  if (files.length === 0) {
    throw new Error(`No .js bot files found in: ${testCodesDir}`);
  }

  return files.map((fileName) => {
    const filePath = path.join(testCodesDir, fileName);
    const code = fs.readFileSync(filePath, 'utf-8');
    return {
      fileName,
      botBaseName: sanitizeBotBaseName(fileName),
      code,
    };
  });
}

function makeAssignments(
  botFiles: BotCodeFile[],
  userCount: number,
  usernamePrefix: string,
  password: string,
  emailDomain: string,
): SeedAssignment[] {
  const assignments: SeedAssignment[] = [];

  for (let i = 0; i < userCount; i += 1) {
    const userNumber = i + 1;
    const suffix = String(userNumber).padStart(3, '0');
    const username = `${usernamePrefix}_${suffix}`;
    const email = `${username}@${emailDomain}`;

    const source = botFiles[i % botFiles.length];
    const variant = Math.floor(i / botFiles.length) + 1;
    const botName =
      variant > 1 ? `${source.botBaseName}_v${variant}` : source.botBaseName;

    assignments.push({
      index: i,
      userNumber,
      username,
      email,
      password,
      botName,
      sourceFile: source.fileName,
    });
  }

  return assignments;
}

async function main() {
  const projectRoot = path.resolve(__dirname, '..');
  const testCodesDir = path.join(projectRoot, 'test codes');
  const outputCsvPath = path.join(projectRoot, 'seeded-manual-tournament-users.csv');

  loadEnv(projectRoot);

  const userCount = Number.parseInt(process.env.SEED_USER_COUNT || '48', 10);
  const usernamePrefix = process.env.SEED_USERNAME_PREFIX || 'manual_seed_user';
  const password = process.env.SEED_PASSWORD || 'SeedPass123!';
  const emailDomain = process.env.SEED_EMAIL_DOMAIN || 'seed.botbattle.local';

  if (!Number.isFinite(userCount) || userCount <= 0) {
    throw new Error(`SEED_USER_COUNT must be a positive integer. Received: ${process.env.SEED_USER_COUNT}`);
  }

  const db = await getDb();
  const botFiles = await loadBotCodeFiles(testCodesDir);
  const assignments = makeAssignments(botFiles, userCount, usernamePrefix, password, emailDomain);

  const byFile = new Map<string, BotCodeFile>();
  for (const botFile of botFiles) {
    byFile.set(botFile.fileName, botFile);
  }

  let createdUsers = 0;
  let reusedUsers = 0;

  const csvLines: string[] = [
    [
      'username',
      'email',
      'password',
      'bot_name',
      'source_file',
    ].join(','),
  ];

  console.log('═══════════════════════════════════════════════════════════════');
  console.log('  MANUAL TOURNAMENT SEEDER');
  console.log('═══════════════════════════════════════════════════════════════');
  console.log(`  Target users: ${userCount}`);
  console.log(`  Source bot files: ${botFiles.length}`);
  console.log(`  Username prefix: ${usernamePrefix}`);
  console.log('');

  for (const assignment of assignments) {
    const existing = await findUserByUsername(assignment.username);

    const user = existing
      ? existing
      : await createUser(assignment.username, assignment.email, assignment.password, false);

    if (existing) {
      reusedUsers += 1;
    } else {
      createdUsers += 1;
    }

    // Ensure the seeded users can pass whitelist checks if enabled.
    await db.collection('users').updateOne(
      { username: assignment.username },
      { $set: { is_whitelisted: true } },
    );

    await deactivateUserBots(user.id!);

    const source = byFile.get(assignment.sourceFile);
    if (!source) {
      throw new Error(`Missing bot source for file: ${assignment.sourceFile}`);
    }

    await createSubmission(user.id!, assignment.botName, source.code);

    csvLines.push(
      [
        assignment.username,
        assignment.email,
        assignment.password,
        assignment.botName,
        assignment.sourceFile,
      ]
        .map(csvEscape)
        .join(','),
    );
  }

  fs.writeFileSync(outputCsvPath, `${csvLines.join('\n')}\n`, 'utf-8');

  const seededUsersCount = await db.collection('users').countDocuments({
    username: { $regex: `^${usernamePrefix}_` },
  });

  const activeSeedSubmissionsCount = await db.collection('bot_submissions').countDocuments({
    user_id: {
      $in: (
        await db
          .collection('users')
          .find({ username: { $regex: `^${usernamePrefix}_` } }, { projection: { _id: 1 } })
          .toArray()
      ).map((u) => String(u._id)),
    },
    is_active: true,
  });

  console.log('Done.');
  console.log(`  Created users: ${createdUsers}`);
  console.log(`  Reused users: ${reusedUsers}`);
  console.log(`  Total seeded users in DB: ${seededUsersCount}`);
  console.log(`  Active seeded submissions: ${activeSeedSubmissionsCount}`);
  console.log(`  Credentials file: ${outputCsvPath}`);
  console.log('');
  console.log('Tip: You can now run the tournament manually from admin UI.');
}

main().catch((error) => {
  console.error('Seeder failed:', error);
  process.exit(1);
});
