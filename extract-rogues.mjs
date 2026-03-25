import sharp from 'sharp';
import fs from 'fs';
import path from 'path';

const INPUT   = './assets/textures/rogues.png';
const OUT_DIR = './webapp/public/sprites/bots';
const CELL    = 32;

const CHARACTERS = [
  { name: 'dwarf',                    row: 0, col: 0 },
  { name: 'elf',                      row: 0, col: 1 },
  { name: 'ranger',                   row: 0, col: 2 },
  { name: 'rogue',                    row: 0, col: 3 },
  { name: 'bandit',                   row: 0, col: 4 },
  { name: 'knight',                   row: 1, col: 0 },
  { name: 'male_fighter',             row: 1, col: 1 },
  { name: 'female_knight',            row: 1, col: 2 },
  { name: 'female_knight_helmetless', row: 1, col: 3 },
  { name: 'shield_knight',            row: 1, col: 4 },
  { name: 'monk',                     row: 2, col: 0 },
  { name: 'priest',                   row: 2, col: 1 },
  { name: 'female_war_cleric',        row: 2, col: 2 },
  { name: 'male_war_cleric',          row: 2, col: 3 },
  { name: 'templar',                  row: 2, col: 4 },
  { name: 'schema_monk',              row: 2, col: 5 },
  { name: 'elder_schema_monk',        row: 2, col: 6 },
  { name: 'male_barbarian',           row: 3, col: 0 },
  { name: 'male_winter_barbarian',    row: 3, col: 1 },
  { name: 'female_winter_barbarian',  row: 3, col: 2 },
  { name: 'swordsman',                row: 3, col: 3 },
  { name: 'fencer',                   row: 3, col: 4 },
  { name: 'female_barbarian',         row: 3, col: 5 },
  { name: 'female_wizard',            row: 4, col: 0 },
  { name: 'male_wizard',              row: 4, col: 1 },
  { name: 'druid',                    row: 4, col: 2 },
  { name: 'desert_sage',              row: 4, col: 3 },
  { name: 'dwarf_mage',               row: 4, col: 4 },
  { name: 'warlock',                  row: 4, col: 5 },
  { name: 'farmer_wheat',             row: 5, col: 0 },
  { name: 'farmer_scythe',            row: 5, col: 1 },
  { name: 'farmer_pitchfork',         row: 5, col: 2 },
  { name: 'baker',                    row: 5, col: 3 },
  { name: 'blacksmith',               row: 5, col: 4 },
  { name: 'scholar',                  row: 5, col: 5 },
  { name: 'peasant_coalburner',       row: 6, col: 0 },
  { name: 'peasant',                  row: 6, col: 1 },
  { name: 'shopkeep',                 row: 6, col: 2 },
  { name: 'elderly_woman',            row: 6, col: 3 },
  { name: 'elderly_man',              row: 6, col: 4 },
];

async function run() {
  if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

  for (const char of CHARACTERS) {
    const x = char.col * CELL;
    const y = char.row * CELL;

    await sharp(INPUT)
      .extract({ left: x, top: y, width: CELL, height: CELL })
      .png()
      .toFile(path.join(OUT_DIR, `${char.name}.png`));

    console.log(`✅ Extracted: ${char.name}.png  (x:${x} y:${y})`);
  }

  console.log(`\n🎮 Done — ${CHARACTERS.length} characters extracted to ${OUT_DIR}`);
}

run().catch(console.error);