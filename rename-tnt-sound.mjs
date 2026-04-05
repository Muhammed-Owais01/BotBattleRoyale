// Quick script to copy and rename the TNT sound file
import { copyFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

const src = join(__dirname, 'webapp', 'public', 'sounds', 'Minecraft TNT Explosion Sound Effect!.mp3');
const dest = join(__dirname, 'webapp', 'public', 'sounds', 'tnt_trigger.mp3');

if (existsSync(src)) {
  copyFileSync(src, dest);
  console.log('✅ Created tnt_trigger.mp3');
} else {
  console.log('Source file not found:', src);
}
