import sharp from 'sharp';
import fs from 'fs';
import path from 'path';

const INPUT_DIR    = './webapp/public/sprites/raw';
const OUTPUT_IMAGE = './webapp/public/sprites/minecraft-sprites.png';
const OUTPUT_JSON  = './webapp/public/sprites/minecraft-sprites.json';
const FRAME_SIZE   = 32;
const PADDING      = 2;
const COLS         = 8;

const files = fs.readdirSync(INPUT_DIR)
  .filter(f => f.endsWith('.png'))
  .sort();

const ROWS      = Math.ceil(files.length / COLS);
const CELL_SIZE = FRAME_SIZE + PADDING;
const SHEET_W   = COLS * CELL_SIZE;
const SHEET_H   = ROWS * CELL_SIZE;

const composites = [];
const frames     = {};

files.forEach((file, i) => {
  const col = i % COLS;
  const row = Math.floor(i / COLS);
  const x   = col * CELL_SIZE;
  const y   = row * CELL_SIZE;
  const key = path.basename(file, '.png');

  composites.push({ input: path.join(INPUT_DIR, file), left: x, top: y });

  frames[key] = {
    frame:            { x, y, w: FRAME_SIZE, h: FRAME_SIZE },
    rotated:          false,
    trimmed:          false,
    spriteSourceSize: { x: 0, y: 0, w: FRAME_SIZE, h: FRAME_SIZE },
    sourceSize:       { w: FRAME_SIZE, h: FRAME_SIZE },
  };
});

await sharp({
  create: {
    width:      SHEET_W,
    height:     SHEET_H,
    channels:   4,
    background: { r: 0, g: 0, b: 0, alpha: 0 },
  }
})
.composite(composites)
.png()
.toFile(OUTPUT_IMAGE);

const atlas = {
  frames,
  meta: {
    app:     'custom-packer',
    version: '1.0',
    image:   'minecraft-sprites.png',
    format:  'RGBA8888',
    size:    { w: SHEET_W, h: SHEET_H },
    scale:   '1',
  },
};

fs.writeFileSync(OUTPUT_JSON, JSON.stringify(atlas, null, 2));
console.log(`✅ Sprite sheet: ${SHEET_W}x${SHEET_H} | ${files.length} sprites`);
console.log('Keys:', Object.keys(frames).join(', '));
