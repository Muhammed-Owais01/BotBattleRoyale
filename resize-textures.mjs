import sharp from 'sharp';
import fs from 'fs';
import path from 'path';

const INPUT_DIR  = './assets/textures';
const OUTPUT_DIR = './webapp/public/sprites/raw';

if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });

const files = fs.readdirSync(INPUT_DIR).filter(f => /\.(png|jpe?g)$/i.test(f));

for (const file of files) {
  const inputPath  = path.join(INPUT_DIR, file);
  // Strip "resized_32_" prefix and normalise extension to .png
  const baseName   = file.replace(/^resized_32_/, '').replace(/\.(jpe?g)$/i, '.png');
  const outputPath = path.join(OUTPUT_DIR, baseName);
  const meta       = await sharp(inputPath).metadata();
  console.log(`${file}: ${meta.width}x${meta.height} → 32x32`);
  await sharp(inputPath)
    .resize(32, 32, { kernel: 'nearest' })
    .png()
    .toFile(outputPath);
}

console.log('✅ Done. All textures in', OUTPUT_DIR);
