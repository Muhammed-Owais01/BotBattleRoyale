/**
 * Process Minecraft textures: resize all to 32x32, output clean-named PNGs + a JSON atlas.
 * Run: node process-textures.mjs
 */
import sharp from 'sharp';
import fs from 'fs';
import path from 'path';

const SRC_DIR = path.resolve('assets/textures');
const OUT_DIR = path.resolve('webapp/public/sprites');

// Map source filename → clean key
const FILES = {
  'resized_32_stone.png':                'stone',
  'resized_32_cobblestone.png':          'cobblestone',
  'resized_32_granite.png':              'granite',
  'resized_32_blue_ice.png':             'blue_ice',
  'resized_32_mud.png':                  'mud',
  'resized_32_lava_still.png':           'lava_still',
  'resized_32_deepslate.png':            'deepslate',
  'resized_32_deepslate_diamond_ore.png':'deepslate_diamond_ore',
  'resized_32_deepslate_gold_ore.png':   'deepslate_gold_ore',
  'resized_32_deepslate_iron_ore.png':   'deepslate_iron_ore',
  'cooked_beef.png':                     'cooked_beef',
  'experience_bottle.png':               'experience_bottle',
};

const TARGET = 32;

async function run() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const atlas = { frames: {}, meta: { image: 'minecraft-sprites.png', size: { w: 0, h: 0 }, scale: '1' } };
  const buffers = [];
  let xOffset = 0;

  for (const [file, key] of Object.entries(FILES)) {
    const src = path.join(SRC_DIR, file);
    if (!fs.existsSync(src)) {
      console.warn(`SKIP (not found): ${file}`);
      continue;
    }

    // Resize to 32x32 with nearest-neighbor (pixel art)
    const buf = await sharp(src)
      .resize(TARGET, TARGET, { kernel: sharp.kernel.nearest, fit: 'fill' })
      .png()
      .toBuffer();

    // Write individual file
    const outFile = `${key}.png`;
    fs.writeFileSync(path.join(OUT_DIR, outFile), buf);
    console.log(`✓ ${file} → ${outFile} (${TARGET}x${TARGET})`);

    // Collect for spritesheet
    buffers.push({ key, buf });
    atlas.frames[key] = {
      frame: { x: xOffset, y: 0, w: TARGET, h: TARGET },
      sourceSize: { w: TARGET, h: TARGET },
      spriteSourceSize: { x: 0, y: 0, w: TARGET, h: TARGET },
    };
    xOffset += TARGET;
  }

  // Compose horizontal spritesheet
  if (buffers.length > 0) {
    const sheetW = buffers.length * TARGET;
    const sheetH = TARGET;
    atlas.meta.size = { w: sheetW, h: sheetH };

    const composites = buffers.map((b, i) => ({
      input: b.buf,
      left: i * TARGET,
      top: 0,
    }));

    await sharp({
      create: { width: sheetW, height: sheetH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .composite(composites)
      .png()
      .toFile(path.join(OUT_DIR, 'minecraft-sprites.png'));

    fs.writeFileSync(
      path.join(OUT_DIR, 'minecraft-sprites.json'),
      JSON.stringify(atlas, null, 2),
    );

    console.log(`\n✓ Spritesheet: minecraft-sprites.png (${sheetW}x${sheetH})`);
    console.log(`✓ Atlas: minecraft-sprites.json (${buffers.length} frames)`);
    console.log(`  Keys: ${buffers.map(b => b.key).join(', ')}`);
  }
}

run().catch(console.error);
