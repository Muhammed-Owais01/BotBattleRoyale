/**
 * Seed 50 user accounts without creating any bot submissions.
 *
 * Usernames are distributed across these base names:
 * Owais, Ali, Abser, Fasih, Laiba, Amna, Alisha, Layyana
 *
 * Result format: owais01, owais02, ...
 * Password for every account: 123
 *
 * Usage:
 *   npm run seed:accounts:nocode
 */

import * as fs from 'fs';
import * as path from 'path';
import { getDb } from '../src/lib/db';
import { createUser, findUserByUsername } from '../src/lib/models';

const TOTAL_ACCOUNTS = 40;
const PASSWORD = '123';
const EMAIL_DOMAIN = 'seed.botbattle.local';
const BASE_NAMES = ['owais', 'ali', 'abser', 'fasih', 'laiba', 'amna', 'alisha', 'layyana', 'fahad'] as const;
const SPRITES_DIR = path.join('public', 'sprites', 'bot-faces');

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

      if (!process.env[key]) process.env[key] = value;
    }
  }
}

function buildDistribution(total: number, names: readonly string[]) {
  const baseCount = Math.floor(total / names.length);
  const remainder = total % names.length;

  return names.map((name, index) => ({
    name,
    count: baseCount + (index < remainder ? 1 : 0),
  }));
}

function listAvailableSprites(projectRoot: string): string[] {
  const spriteDirPath = path.join(projectRoot, SPRITES_DIR);
  if (!fs.existsSync(spriteDirPath)) {
    throw new Error(`Sprites directory not found: ${spriteDirPath}`);
  }

  const sprites = fs
    .readdirSync(spriteDirPath)
    .filter((name) => name.endsWith('.png'))
    .sort((a, b) => a.localeCompare(b));

  if (sprites.length === 0) {
    throw new Error(`No .png sprites found in: ${spriteDirPath}`);
  }

  return sprites;
}

function pickRandomSprite(sprites: string[]): string {
  const idx = Math.floor(Math.random() * sprites.length);
  return sprites[idx];
}

async function main() {
  const projectRoot = path.resolve(__dirname, '..');
  loadEnv(projectRoot);

  const db = await getDb();
  const sprites = listAvailableSprites(projectRoot);

  const distribution = buildDistribution(TOTAL_ACCOUNTS, BASE_NAMES);
  let created = 0;
  let existing = 0;
  let spritesAssigned = 0;

  console.log('═══════════════════════════════════════════════════════════════');
  console.log('  NAMED ACCOUNT SEEDER (NO BOT CODE)');
  console.log('═══════════════════════════════════════════════════════════════');
  console.log(`  Total target accounts: ${TOTAL_ACCOUNTS}`);
  console.log(`  Password for all: ${PASSWORD}`);
  console.log(`  Sprite pool size: ${sprites.length}`);
  console.log('');

  for (const group of distribution) {
    console.log(`  ${group.name}: ${group.count} account(s)`);
    for (let i = 1; i <= group.count; i += 1) {
      const suffix = String(i).padStart(2, '0');
      const username = `${group.name}${suffix}`;
      const email = `${username}@${EMAIL_DOMAIN}`;

      const found = await findUserByUsername(username);
      if (!found) {
        await createUser(username, email, PASSWORD, false);
        created += 1;
      } else {
        existing += 1;
      }

      const selectedSprite = pickRandomSprite(sprites);

      // Keep seeded users eligible if whitelist checks are enabled.
      await db.collection('users').updateOne(
        { username },
        { $set: { is_whitelisted: true, selected_sprite: selectedSprite } },
      );
      spritesAssigned += 1;
    }
  }

  console.log('');
  console.log(`Created: ${created}`);
  console.log(`Already existed: ${existing}`);
  console.log(`Sprites assigned: ${spritesAssigned}`);
  console.log(`Total processed: ${created + existing}`);
}

main().catch((error) => {
  console.error('Seeder failed:', error);
  process.exit(1);
});
