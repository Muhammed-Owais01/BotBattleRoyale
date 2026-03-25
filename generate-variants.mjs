import sharp from 'sharp';
import fs from 'fs';
import path from 'path';

const BOTS_DIR = './webapp/public/sprites/bots';

const BASE_CHARACTERS = [
  'dwarf', 'dwarf_mage', 'female_barbarian',
  'female_knight', 'female_war_cleric', 'female_winter_barbarian',
  'female_wizard', 'knight', 'male_barbarian', 'male_fighter',
  'male_war_cleric', 'male_winter_barbarian', 'male_wizard',
  'ranger', 'rogue', 'shield_knight', 'swordsman', 'templar', 'warlock'
];


const VARIANTS = [
  {
    suffix:     'blue',
    hue:        160,
    saturation: 1.1,
    brightness: 0.95,
  },
  {
    suffix:     'dark',
    hue:        0,
    saturation: 0.4,   // heavily desaturated = dark/shadowy look
    brightness: 0.75,
  },
  {
    suffix:     'gold',
    hue:        30,
    saturation: 1.3,
    brightness: 1.1,
  },
];

async function run() {
  let generated = 0;

  for (const character of BASE_CHARACTERS) {
    const inputPath = path.join(BOTS_DIR, `${character}.png`);

    if (!fs.existsSync(inputPath)) {
      console.warn(`⚠ Missing: ${character}.png — skipping`);
      continue;
    }

    for (const variant of VARIANTS) {
      const outputPath = path.join(BOTS_DIR, `${character}_${variant.suffix}.png`);

      await sharp(inputPath)
        .modulate({
          hue:        variant.hue,
          saturation: variant.saturation,
          brightness: variant.brightness,
        })
        .png()
        .toFile(outputPath);

      console.log(`✅ ${character}_${variant.suffix}.png`);
      generated++;
    }
  }

  console.log(`\n🎮 Done — ${generated} variants generated`);
  console.log(`📦 Total sprites now: ${BASE_CHARACTERS.length + generated}`);
}

run().catch(console.error);
