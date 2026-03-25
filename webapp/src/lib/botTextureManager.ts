import * as PIXI from 'pixi.js';
import { getBotSpriteKey } from './botSprite';

export type BotCharacter = string;

// Single shared cache — textures are loaded once and reused everywhere
const textureCache = new Map<string, PIXI.Texture>();

export async function preloadBotTextures(): Promise<void> {
  const allKeys = [
    'bandit', 'bandit_blue', 'bandit_dark', 'bandit_gold',
    'dwarf', 'dwarf_blue', 'dwarf_dark', 'dwarf_gold',
    'dwarf_mage', 'dwarf_mage_blue', 'dwarf_mage_dark', 'dwarf_mage_gold',
    'female_barbarian', 'female_barbarian_blue', 'female_barbarian_dark', 'female_barbarian_gold',
    'female_knight', 'female_knight_blue', 'female_knight_dark', 'female_knight_gold',
    'female_war_cleric', 'female_war_cleric_blue', 'female_war_cleric_dark', 'female_war_cleric_gold',
    'female_winter_barbarian', 'female_winter_barbarian_blue', 'female_winter_barbarian_dark', 'female_winter_barbarian_gold',
    'female_wizard', 'female_wizard_blue', 'female_wizard_dark', 'female_wizard_gold',
    'knight', 'knight_blue', 'knight_dark', 'knight_gold',
    'male_barbarian', 'male_barbarian_blue', 'male_barbarian_dark', 'male_barbarian_gold',
    'male_fighter', 'male_fighter_blue', 'male_fighter_dark', 'male_fighter_gold',
    'male_war_cleric', 'male_war_cleric_blue', 'male_war_cleric_dark', 'male_war_cleric_gold',
    'male_winter_barbarian', 'male_winter_barbarian_blue', 'male_winter_barbarian_dark', 'male_winter_barbarian_gold',
    'male_wizard', 'male_wizard_blue', 'male_wizard_dark', 'male_wizard_gold',
    'ranger', 'ranger_blue', 'ranger_dark', 'ranger_gold',
    'rogue', 'rogue_blue', 'rogue_dark', 'rogue_gold',
    'shield_knight', 'shield_knight_blue', 'shield_knight_dark', 'shield_knight_gold',
    'swordsman', 'swordsman_blue', 'swordsman_dark', 'swordsman_gold',
    'templar', 'templar_blue', 'templar_dark', 'templar_gold',
    'warlock', 'warlock_blue', 'warlock_dark', 'warlock_gold',
  ];

  await Promise.all(
    allKeys.map(async (key) => {
      if (textureCache.has(key)) return;
      try {
        const texture = await PIXI.Assets.load(`/sprites/bots/${key}.png`);
        texture.source.scaleMode = 'nearest'; // mandatory for pixel art
        textureCache.set(key, texture);
      } catch (err) {
        console.warn(`[BotTextures] Failed to load: ${key}.png`, err);
      }
    })
  );

  console.log(`[BotTextures] Preloaded ${textureCache.size} bot textures`);
}

export function getBotTexture(botName: string): PIXI.Texture {
  const key     = getBotSpriteKey(botName);
  const texture = textureCache.get(key);
  if (!texture) {
    console.warn(`[BotTextures] "${key}" not in cache — was preloadBotTextures() called?`);
    return PIXI.Texture.WHITE;
  }
  return texture;
}
