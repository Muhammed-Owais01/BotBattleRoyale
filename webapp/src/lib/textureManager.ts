import { Assets, Spritesheet, Texture } from 'pixi.js';

const SPRITESHEET_JSON = '/sprites/minecraft-sprites.json';
const SPRITESHEET_IMG  = '/sprites/minecraft-sprites.png';

let sheet: Spritesheet | null = null;

export async function loadTextures(): Promise<void> {
  if (sheet) return;

  const atlasData = await fetch(SPRITESHEET_JSON).then(r => r.json());
  const baseTexture = await Assets.load(SPRITESHEET_IMG);

  sheet = new Spritesheet(baseTexture, atlasData);
  await sheet.parse();
  console.log('[TextureManager] Loaded:', Object.keys(sheet.textures));
}

export function getTexture(name: string): Texture | null {
  if (!sheet) return null;
  const t = sheet.textures[name];
  if (!t) {
    console.warn(`[TextureManager] "${name}" not found — returning null`);
    return null;
  }
  return t;
}

export function getAnimationFrames(baseName: string): Texture[] {
  if (!sheet) return [];
  const frames: Texture[] = [];
  let i = 0;
  while (sheet.textures[`${baseName}_${i}`]) {
    frames.push(sheet.textures[`${baseName}_${i}`]);
    i++;
  }
  return frames;
}

export function getAllTextureKeys(): string[] {
  return sheet ? Object.keys(sheet.textures) : [];
}
