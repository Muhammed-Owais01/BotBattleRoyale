import sharp from 'sharp';
import fs from 'fs';

const targets = ['lava_still', 'lava', 'soul_fire'];

for (const name of targets) {
  const inputPath = `./webapp/public/sprites/raw/${name}.png`;
  if (!fs.existsSync(inputPath)) continue;

  const meta       = await sharp(inputPath).metadata();
  const frameSize  = meta.width;
  const frameCount = Math.floor(meta.height / frameSize);

  if (frameCount <= 1) {
    fs.renameSync(inputPath, `./webapp/public/sprites/raw/${name}_0.png`);
    console.log(`${name}: single frame, renamed to ${name}_0.png`);
    continue;
  }

  console.log(`Splitting ${name}: ${frameCount} frames of ${frameSize}x${frameSize}`);
  for (let i = 0; i < frameCount; i++) {
    await sharp(inputPath)
      .extract({ left: 0, top: i * frameSize, width: frameSize, height: frameSize })
      .resize(32, 32, { kernel: 'nearest' })
      .png()
      .toFile(`./webapp/public/sprites/raw/${name}_${i}.png`);
  }
  fs.unlinkSync(inputPath);
  console.log(`✅ ${name} split into ${frameCount} frames`);
}
