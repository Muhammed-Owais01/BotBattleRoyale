// botSprite.ts
// Shared logic for determining bot character skins and paths

const BOT_CHARACTERS: string[] = [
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

// Global registry of CUSTOM sprite assignments { botId: "bandit_blue.png" }
let customSpriteRegistry: Record<string, string> = {};

export function updateBotSpriteRegistry(map: Record<string, string>) {
  customSpriteRegistry = { ...customSpriteRegistry, ...map };
}

export function getRegisteredSprite(botId: string): string | null {
  return customSpriteRegistry[botId] || null;
}

// Deterministic hash — the same bot name always produces the same number
function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

// Returns the sprite key for a given bot name — always the same for the same name
export function getBotSpriteKey(botName: string): string {
  // Respect registry first
  const custom = customSpriteRegistry[botName];
  if (custom) return custom.replace('.png', '');
  
  return BOT_CHARACTERS[hashString(botName) % BOT_CHARACTERS.length];
}

// Returns the full public path for use in <img> tags
export function getBotSpritePath(botName: string, spriteOverride?: string): string {
  const key = spriteOverride || getBotSpriteKey(botName);
  return `/sprites/bots/${key.endsWith('.png') ? key : key + '.png'}`;
}

// Returns the face portrait path generated from bot sprites for compact UI kill feeds
export function getBotFaceSpritePath(botName: string, spriteOverride?: string): string {
  const key = spriteOverride || getBotSpriteKey(botName);
  return `/sprites/bot-faces/${key.endsWith('.png') ? key : key + '.png'}`;
}
