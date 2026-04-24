'use client';

import { useRef, useEffect, useState, useCallback, type CSSProperties, type ReactNode } from 'react';
import {
  Application, Container, Graphics, Sprite, Text, TextStyle, Assets, Texture,
} from 'pixi.js';
import { loadTextures, getTexture, getAnimationFrames, getAllTextureKeys } from '@/lib/textureManager';
import { preloadBotTextures, getBotTexture } from '@/lib/botTextureManager';
import { getBotSpritePath, getBotFaceSpritePath } from '@/lib/botSprite';
import { Play, Pause, SkipForward, SkipBack, RotateCcw, Maximize2, Minimize2, X, Trophy, Plus, Minus } from 'lucide-react';
import { AbilityVFXEngine } from './AbilityVFXEngine';

/* ───────── types ───────── */
interface BotFrame {
  id: string;
  x: number;
  y: number;
  health: number;
  shieldHp: number;
  alive: boolean;
  color: [number, number, number];
  buffs?: Record<string, number>;
  kills?: number;
  stunned?: boolean;
  xp?: number;
  level?: number;
  armor?: number;
  // Skill fields
  skillPoints?: number;
  unlockedSkills?: string[];
  skillCooldowns?: Record<string, number>;
  phaseShift?: boolean;
  ironGolem?: boolean;
  stoneSkin?: boolean;
  hasNoDamageSpeedBuff?: boolean;
  hasAetherRelic?: boolean;
}

interface GameFrame {
  turn: number;
  bots: BotFrame[];
  obstacles?: Record<string, any>;
  items?: Record<string, any>;
  walls?: [number, number][];
  bounds?: { minX: number; maxX: number; minY: number; maxY: number };
  dangerZone?: { cx: number; cy: number; safeRadius: number };
  events?: any[];
  pulse?: { active: boolean; radius: number; cx?: number; cy?: number };
  creepers?: { id: number; x: number; y: number; hp: number; fuse: number; alive: boolean; state: 'idle' | 'aggro' }[];
  ghasts?: { id: number; x: number; y: number; hp: number; maxHp: number; alive: boolean; facing?: 1 | -1 }[];
  spiders?: { id: number; x: number; y: number; hp: number; maxHp: number; alive: boolean }[];
  bombs?: { id: number; x: number; y: number; fuse: number; isBlessed?: boolean }[];
  projectiles?: { id: number; x: number; y: number; angle: number; kind?: 'fireball' | 'aether_relic' }[];
  phase?: 'spawn' | 'battle';
  tunnel?: { x: number; y: number };
  // Skill zone overlays
  burningGround?: { pos: string; turnsLeft: number }[];
  stormZones?: { cx: number; cy: number; radius: number; turnsLeft: number }[];
  tempWalls?: [number, number][];
  noiseBeacons?: { x: number; y: number; strength: number; turnsLeft: number }[];
}

export type ArenaTheme = 'moss_block' | 'end_stone';

interface ThemeConfig {
  bgTex: string;       // primary tile texture key
  scatterTex1: string; // scatter overlay 1
  scatterTex2: string; // scatter overlay 2 (warm highlights)
  bgFallback: number;  // solid color fallback
  tileAlpha: number;
  scatter1Alpha: number;
  scatter2Alpha: number;
}

const THEMES: Record<ArenaTheme, ThemeConfig> = {
  moss_block: {
    bgTex: 'moss_block',
    scatterTex1: 'mossy_cobblestone',
    scatterTex2: 'mossy_cobblestone',
    bgFallback: 0x1a2e0a,
    tileAlpha: 0.75,
    scatter1Alpha: 0.45,
    scatter2Alpha: 0.4,
  },
  end_stone: {
    bgTex: 'end_stone',
    scatterTex1: 'sand',
    scatterTex2: 'sandstone_bottom',
    bgFallback: 0x2a2a1a,
    tileAlpha: 0.78,
    scatter1Alpha: 0.4,
    scatter2Alpha: 0.35,
  },
};

interface Props {
  frames: GameFrame[];
  results: any[];
  onComplete?: () => void;
  theme?: ArenaTheme;
  onFrameChange?: (frameIndex: number) => void;
  live?: boolean;
  highlightBotId?: string;
  fullscreenLiveControls?: ReactNode;
  enableManualCamera?: boolean;
  lavaEventActive?: boolean;
  tntEventActive?: boolean;
  liveEventStartTurn?: number;
  liveEventEndTurn?: number;
}

/* ───────── constants ───────── */
const CELL = 48;
const ITEM_PICKUP_SIZE = CELL * 1.25; // 60px baseline pickup size (non-damage items)
const BOT_SPRITE_SIZE = CELL * 3; // ~101px, clearly larger on-field bots
const BOT_FOOT_Y = CELL - 2; // visual foot contact point within a tile
const BOT_SPRITE_TOP_Y = BOT_FOOT_Y - BOT_SPRITE_SIZE;
const BOT_NAMEPLATE_Y = BOT_SPRITE_TOP_Y - 8;
const BOT_LEVEL_LABEL_Y = BOT_NAMEPLATE_Y - 20;
const BOT_BAR_WIDTH = Math.round(CELL * 1.7);
const BOT_BAR_HEIGHT = 7;
const BOT_HP_BAR_Y = -22;
const BOT_SHIELD_BAR_Y = BOT_HP_BAR_Y + BOT_BAR_HEIGHT + 2;
const GRID_W = 59;
const GRID_H = 39;
const BG = 0x1a0505;
const WALL_COLOR = 0x2d1a1a;
const SPEED_MS = 120;
const LEVEL_UP_SOUND_CANDIDATES = [
  '/level up sound.mpeg',
  '/level%20up%20sound.mpeg',
  '/sounds/level-up.mp3',
  '/sounds/level_up.mp3',
  '/audio/level-up.mp3',
  '/audio/level_up.mp3',
  '/level-up.mp3',
  '/level_up.mp3',
  '/sounds/level-up.wav',
  '/sounds/level_up.wav',
];
const PLAYGROUND_BG_MUSIC_CANDIDATES = [
  '/sounds/PlaygroundBG.mpeg',
  '/PlaygroundBG.mpeg',
];
const PLAYGROUND_BG_START_SECONDS = 16;
const PLAYGROUND_BG_VOLUME = 0.05;

type EventSoundId = 'creeper_death' | 'tnt_explosion' | 'tnt_trigger' | 'lava_death' | 'bot_death' | 'bot_damage';

const EVENT_SOUND_PATH_CANDIDATES: Record<EventSoundId, string[]> = {
  creeper_death: [
    '/sounds/death.ogg',
    '/sounds/death.wav',
    '/death.ogg',
  ],
  tnt_explosion: [
    '/sounds/explosion.ogg',
    '/sounds/Explosion1.ogg',
    '/explosion.ogg',
    '/Explosion1.ogg',
  ],
  tnt_trigger: [
    '/sounds/tnt_trigger.mp3',
    '/sounds/Minecraft%20TNT%20Explosion%20Sound%20Effect!.mp3',
  ],
  lava_death: [
    '/sounds/lava_death.mp3',
    '/sounds/Minecraft%20lava%20damage%20loop.mp3',
    '/sounds/Minecraft lava damage loop.mp3',
  ],
  bot_death: [
    '/sounds/FAH.mpeg',
    '/FAH.mpeg',
  ],
  bot_damage: [
    '/sounds/Damage.mpeg',
    '/Damage.mpeg',
  ],
};

const EVENT_SOUND_VOLUMES: Record<EventSoundId, number> = {
  creeper_death: 0.48,
  tnt_explosion: 0.56,
  tnt_trigger: 0.45,
  lava_death: 0.5,
  bot_death: 0.2,  // 20% volume for death sound
  bot_damage: 0.5,
};

const EVENT_SOUND_COOLDOWNS_MS: Record<EventSoundId, number> = {
  creeper_death: 120,
  tnt_explosion: 160,
  tnt_trigger: 2000,  // 2 second cooldown to match the sound duration
  lava_death: 250,  // Increased to allow sound to finish before replaying
  bot_death: 100,
  bot_damage: 400,  // Longer cooldown to reduce simultaneous damage sounds
};

// Maximum play duration in seconds (undefined = play full audio)
const EVENT_SOUND_DURATIONS: Partial<Record<EventSoundId, number>> = {
  tnt_trigger: 2.0,  // Only play first 2 seconds of the TNT trigger sound
  lava_death: 0.22,
};

// Start time offset in seconds (undefined = start from beginning)
const EVENT_SOUND_START_OFFSETS: Partial<Record<EventSoundId, number>> = {
  bot_death: 0.9,  // Start FAH.mpeg from 0.9 seconds
};

type AbilitySoundId =
  | 'barrier_wall'
  | 'dash'
  | 'ember_toss'
  | 'fireball'
  | 'inferno_wave'
  | 'iron_golem'
  | 'lightning_strike'
  | 'phase_shift'
  | 'shadow_strike_cast'
  | 'shadow_strike_impact'
  | 'shock_bolt'
  | 'stone_skin'
  | 'tempest_area';

const ABILITY_SOUND_PATHS: Record<AbilitySoundId, string> = {
  barrier_wall: '/sounds/barrier_wall.ogg',
  dash: '/sounds/dash.ogg',
  ember_toss: '/sounds/ember_toss.ogg',
  fireball: '/sounds/fireball.ogg',
  inferno_wave: '/sounds/inferno_wave.ogg',
  iron_golem: '/sounds/iron_golem.ogg',
  lightning_strike: '/sounds/lightning_strike.ogg',
  phase_shift: '/sounds/phase_shift.ogg',
  shadow_strike_cast: '/sounds/shadow_strike_cast.ogg',
  shadow_strike_impact: '/sounds/shadow_strike_impact.ogg',
  shock_bolt: '/sounds/shock_bolt.ogg',
  stone_skin: '/sounds/stone_skin.ogg',
  tempest_area: '/sounds/tempest_area.ogg',
};

const ABILITY_SOUND_VOLUMES: Record<AbilitySoundId, number> = {
  barrier_wall: 0.2,
  dash: 0.18,
  ember_toss: 0.2,
  fireball: 0.22,
  inferno_wave: 0.24,
  iron_golem: 0.23,
  lightning_strike: 0.2,
  phase_shift: 0.18,
  shadow_strike_cast: 0.2,
  shadow_strike_impact: 0.24,
  shock_bolt: 0.22,
  stone_skin: 0.18,
  tempest_area: 0.12,
};

const ABILITY_SOUND_COOLDOWNS_MS: Record<AbilitySoundId, number> = {
  barrier_wall: 100,
  dash: 90,
  ember_toss: 90,
  fireball: 90,
  inferno_wave: 120,
  iron_golem: 150,
  lightning_strike: 120,
  phase_shift: 120,
  shadow_strike_cast: 120,
  shadow_strike_impact: 120,
  shock_bolt: 90,
  stone_skin: 120,
  tempest_area: 0,
};

interface TimedSoundEnvelope {
  castMs: number;
  fadeMs: number;
}

const ABILITY_SOUND_ENVELOPES: Partial<Record<AbilitySoundId, TimedSoundEnvelope>> = {
  dash: { castMs: 500, fadeMs: 220 },
  ember_toss: { castMs: 700, fadeMs: 300 },
  fireball: { castMs: 1450, fadeMs: 900 },
  inferno_wave: { castMs: 1800, fadeMs: 900 },
  iron_golem: { castMs: 1400, fadeMs: 700 },
  lightning_strike: { castMs: 620, fadeMs: 280 },
  shock_bolt: { castMs: 760, fadeMs: 360 },
  stone_skin: { castMs: 1050, fadeMs: 520 },
};

const TEMPEST_LOOP_FADE_OUT_MS = 1400;
const TEMPEST_LOOP_HARD_STOP_MS = 420;

const OBSTACLE_COLORS: Record<string, number> = {
  rock: 0x6a5040, pit: 0xcc4400, ramp: 0x8a8a8a, mud: 0x3b2a1a, ice: 0x6ac8e8,
};

const ITEM_COLORS: Record<string, number> = {
  speed: 0x06b6d4, damage: 0xb91c1c, health: 0x10b981, shield: 0x8b5cf6, magnet: 0xf59e0b,
  treasure: 0xfbbf24, exp_bottle: 0x22d3ee, chest: 0xc4a574, chest_empty: 0xa89070,
};

interface LegendDetail {
  label: string;
  line1: string;
  line2: string;
  tex?: string;
  color?: string;
  /** Static image under public/ (e.g. /textures/chest.png) */
  image?: string;
}

interface LeaderboardStats {
  wins: number;
  totalKills: number;
  totalDamage: number;
}

const OBSTACLE_LEGEND_DETAILS: LegendDetail[] = [
  {
    tex: 'basalt_top',
    label: 'Rock (breakable)',
    line1: 'Blocks movement and can be destroyed by repeated pushes.',
    line2: 'Rock HP ranges from 30 to 60.',
  },
  {
    tex: 'lava',
    label: 'Pit',
    line1: 'Deals 15 damage on contact.',
    line2: 'Also stuns the bot for the next turn.',
  },
  {
    tex: 'polished_blackstone',
    label: 'Ramp',
    line1: 'Launches bots 2 cells in the ramp direction.',
    line2: 'Can chain into hazards if the landing path is unsafe.',
  },
  {
    tex: 'mud',
    label: 'Mud',
    line1: 'Sticky terrain that stuns the bot.',
    line2: 'Stunned bots are forced to stay on their next turn.',
  },
  {
    tex: 'blue_ice',
    label: 'Ice',
    line1: 'Causes sliding movement in the travel direction.',
    line2: 'Slide continues until blocked by an obstacle or wall.',
  },
];

const ITEM_LEGEND_DETAILS: LegendDetail[] = [
  {
    tex: 'sugar',
    label: 'Speed',
    line1: 'Applies speed buff for 12 turns.',
    line2: 'Bot can take 2 moves per turn while active.',
  },
  {
    tex: 'iron_sword',
    label: 'Damage',
    line1: 'Applies damage buff for 12 turns.',
    line2: 'Push damage is doubled while active.',
  },
  {
    tex: 'cooked_beef',
    label: 'Health',
    line1: 'Restores up to 30 HP instantly.',
    line2: 'Healing is capped at 100 max HP.',
  },
  {
    tex: 'iron_chestplate',
    label: 'Shield',
    line1: 'Adds up to 30 shield HP (max 50).',
    line2: 'Also applies shield status for 12 turns.',
  },
  {
    tex: 'compass_12',
    label: 'Magnet',
    line1: 'Applies magnet buff for 12 turns.',
    line2: 'Pulls the nearest item each turn.',
  },
  {
    tex: 'gold_ingot',
    label: 'Treasure',
    line1: 'Grants 15-35 XP immediately.',
    line2: 'Also grants a random bonus: HP, shield, speed, or damage.',
  },
  {
    tex: 'experience_bottle',
    label: 'XP Bottle',
    line1: 'Applies XP boost for 10 turns.',
    line2: 'Doubles all XP gained while active.',
  },
  {
    image: '/textures/chest.png',
    label: 'Chests (collectable)',
    line1: 'Several chests can appear in practice round 3. Walk onto a tile to open it.',
    line2: 'Only one chest holds something useful; the rest are empty. Your bot template describes what changes when you find it.',
  },
] as const;

const CREEPER_LEGEND_DETAIL: LegendDetail = {
  label: 'Creeper',
  color: '#2ecc40',
  line1: 'Aggros nearby bots and explodes after a 3-turn fuse.',
  line2: 'Explosion deals 25 damage in radius 2.',
};

const GHAST_LEGEND_DETAIL: LegendDetail = {
  label: 'Ghast',
  color: '#f5f5f5',
  line1: 'Floats through walls and shoots fireballs at range.',
  line2: 'Fireball deals 12 damage. Kill reward: +25 HP.',
};

const SPIDER_LEGEND_DETAIL: LegendDetail = {
  label: 'Spider',
  color: '#3aaa4a',
  line1: 'Crawls toward bots and bites to apply poison.',
  line2: 'Poison: -2 HP every 5 turns for 25 turns.',
};

const BUFF_INFO: Record<string, { label: string; cls: string }> = {
  speed: { label: 'SPD', cls: 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300' },
  damage: { label: 'DMG', cls: 'bg-red-500/20 border-red-500/50 text-red-300' },
  shield: { label: 'SHD', cls: 'bg-purple-500/20 border-purple-500/50 text-purple-300' },
  magnet: { label: 'MAG', cls: 'bg-amber-500/20 border-amber-500/50 text-amber-300' },
  xp_boost: { label: 'XP×2', cls: 'bg-cyan-400/20 border-cyan-400/50 text-cyan-200' },
  tnt_immunity: { label: 'TNT⛨', cls: 'bg-blue-400/20 border-blue-400/50 text-blue-200' },
};

/* ───────── color helpers ───────── */
function rgb(c: [number, number, number]) {
  return (c[0] << 16) | (c[1] << 8) | c[2];
}

function rgbStr(c: [number, number, number]) {
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

/* ───────── sprite icon for legend ───────── */
const SPRITE_COORDS: Record<string, [number, number]> = {
  basalt_top: [0, 0], blue_ice: [68, 0], compass_12: [136, 0], cooked_beef: [170, 0],
  experience_bottle: [136, 34], gold_ingot: [204, 34],
  iron_chestplate: [0, 68], iron_sword: [34, 68], lava: [68, 68], mud: [102, 68],
  polished_blackstone: [204, 68], sugar: [102, 102],
};

function spriteIconStyle(texKey: string, size: number): CSSProperties {
  const coords = SPRITE_COORDS[texKey];
  if (!coords) return { width: size, height: size, backgroundColor: '#5a5a7a', borderRadius: 2, flexShrink: 0 };
  const scale = size / 32;
  return {
    width: size, height: size,
    backgroundImage: 'url(/sprites/minecraft-sprites.png)',
    backgroundPosition: `-${coords[0] * scale}px -${coords[1] * scale}px`,
    backgroundSize: `${272 * scale}px ${170 * scale}px`,
    imageRendering: 'pixelated',
    borderRadius: 2,
    flexShrink: 0,
  };
}

/* ───────── procedural pixel-art sprite ───────── */
function hashCode(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

const OTHER_BOT_NAME_COLORS = [
  0x67e8f9,
  0x93c5fd,
  0xa7f3d0,
  0xfde68a,
  0xf9a8d4,
  0xc4b5fd,
  0xfca5a5,
  0x86efac,
];

function getBotNameColor(botName: string, highlight: boolean): number {
  if (highlight) return 0xfacc15;
  return OTHER_BOT_NAME_COLORS[hashCode(botName) % OTHER_BOT_NAME_COLORS.length] ?? 0x67e8f9;
}

const PALETTES: [number, number, number][][] = [
  [[180, 40, 40], [240, 80, 60], [255, 180, 100]],
  [[40, 60, 180], [60, 180, 240], [200, 230, 255]],
  [[40, 150, 60], [80, 220, 100], [200, 255, 140]],
  [[120, 40, 180], [200, 80, 240], [255, 160, 220]],
  [[160, 120, 40], [240, 200, 60], [255, 240, 150]],
  [[30, 100, 160], [60, 180, 220], [180, 230, 255]],
  [[180, 30, 30], [240, 120, 40], [255, 200, 80]],
  [[30, 120, 60], [60, 200, 100], [150, 240, 160]],
  [[80, 80, 100], [140, 140, 160], [220, 220, 240]],
  [[20, 20, 40], [220, 50, 120], [50, 240, 240]],
];

function generateSpriteData(name: string): number[][] {
  const h = hashCode(name);
  const grid: number[][] = Array.from({ length: 10 }, () => Array(5).fill(0));
  for (let r = 2; r < 8; r++)
    for (let c = 0; c < 3; c++) {
      const v = ((h >> ((r * 3 + c) % 30)) & 1) ? 1 : (((h >> ((r * 3 + c + 7) % 30)) & 1) ? 2 : 0);
      grid[r][c] = v;
      grid[r][4 - c] = v;
    }
  grid[1][1] = 1; grid[1][2] = 1; grid[1][3] = 1;
  grid[2][1] = 3; grid[2][3] = 3;
  grid[8][1] = 1; grid[8][3] = 1;
  return grid;
}

function drawPixelBot(g: Graphics, name: string, color: [number, number, number], size: number) {
  const sprite = generateSpriteData(name);
  const palette = PALETTES[hashCode(name) % PALETTES.length];
  const px = size / 10;
  g.clear();
  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 5; c++) {
      const v = sprite[r][c];
      if (v === 0) continue;
      let col: [number, number, number];
      if (v === 3) col = [255, 255, 255];
      else if (v === 2) col = palette[2] ?? color;
      else col = palette[0] ?? color;
      g.rect(c * px, r * px, px, px);
      g.fill(rgb(col));
    }
  }
}

// Creates the bot sprite — call this when a bot enters the arena
function createBotSprite(
  botName: string,
  x: number,
  y: number,
  size: number = BOT_SPRITE_SIZE
): Sprite {
  const safeName = botName || 'unknown';
  const sprite = new Sprite(getBotTexture(safeName));
  sprite.width = size;
  sprite.height = size;
  sprite.anchor.set(0.5, 1); // bottom-center so feet stay on the floor tile
  sprite.x = x;
  sprite.y = y;
  sprite.texture.source.scaleMode = 'nearest';
  return sprite;
}

// Creates the cyan nameplate shown above the bot
function createBotNameplate(botName: string, highlight = false): Text {
  const safeName = botName || 'unknown';
  const fillColor = getBotNameColor(safeName, highlight);
  const plate = new Text({
    text: safeName,
    style: new TextStyle({
      fontFamily: ' "Press Start 2P", monospace',
      fontSize: highlight ? 20 : 17,
      fill: highlight ? [0xfffbeb, 0xfacc15, 0xf59e0b] : fillColor,
      stroke: { color: 0x000000, width: 3 },
      dropShadow: {
        alpha: highlight ? 0.95 : 0.8,
        blur: highlight ? 4 : 2,
        color: highlight ? 0xf59e0b : 0x000000,
        distance: highlight ? 2 : 1,
      },
      align: 'center',
    }),
  });
  // Top anchor keeps the label from shifting upward when font size increases.
  plate.anchor.set(0.5, 0);
  return plate;
}

// Cleans up a bot's sprite when eliminated — NEVER pass texture: true
function destroyBotSprite(sprite: Sprite): void {
  (sprite as any).destroy({ texture: false, baseTexture: false });
}

/* ───────── particle system ───────── */
interface Particle {
  x: number; y: number; vx: number; vy: number;
  life: number; maxLife: number; color: number; size: number; gfx: Graphics;
}

interface FloatingCombatText {
  gfx: Text;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
}

const FLOATING_TEXT_STYLES = {
  damage: new TextStyle({
    fontSize: 22,
    fill: [0xfff1f2, 0xff4d4d, 0xdc2626],
    fontWeight: 'bold',
    fontFamily: '"Press Start 2P", monospace',
    stroke: { color: 0x2a0000, width: 5 },
    dropShadow: { alpha: 0.9, blur: 2, color: 0x000000, distance: 2 },
    align: 'center',
  }),
  skillDamage: new TextStyle({
    fontSize: 20,
    fill: [0xfff7ed, 0xffa45b, 0xea580c],
    fontWeight: 'bold',
    fontFamily: '"Press Start 2P", monospace',
    stroke: { color: 0x3a1400, width: 5 },
    dropShadow: { alpha: 0.86, blur: 2, color: 0x000000, distance: 2 },
    align: 'center',
  }),
  heal: new TextStyle({
    fontSize: 20,
    fill: [0xecfdf5, 0x4ade80, 0x16a34a],
    fontWeight: 'bold',
    fontFamily: '"Press Start 2P", monospace',
    stroke: { color: 0x052e16, width: 5 },
    dropShadow: { alpha: 0.86, blur: 2, color: 0x000000, distance: 2 },
    align: 'center',
  }),
  shield: new TextStyle({
    fontSize: 20,
    fill: [0xf5f3ff, 0xc084fc, 0x9333ea],
    fontWeight: 'bold',
    fontFamily: '"Press Start 2P", monospace',
    stroke: { color: 0x2e1065, width: 5 },
    dropShadow: { alpha: 0.86, blur: 2, color: 0x000000, distance: 2 },
    align: 'center',
  }),
  buff: new TextStyle({
    fontSize: 18,
    fill: [0xecfeff, 0x67e8f9, 0x0ea5e9],
    fontWeight: 'bold',
    fontFamily: '"Press Start 2P", monospace',
    stroke: { color: 0x082f49, width: 4 },
    dropShadow: { alpha: 0.82, blur: 2, color: 0x000000, distance: 2 },
    align: 'center',
  }),
  xp: new TextStyle({
    fontSize: 20,
    fill: [0xfef9c3, 0xfacc15, 0xeab308],
    fontWeight: 'bold',
    fontFamily: '"Press Start 2P", monospace',
    stroke: { color: 0x422006, width: 5 },
    dropShadow: { alpha: 0.86, blur: 2, color: 0x000000, distance: 2 },
    align: 'center',
  }),
};

function createParticles(
  container: Container, x: number, y: number, color: number,
  count: number, speed = 3, lifetime = 30,
): Particle[] {
  const particles: Particle[] = [];
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
    const spd = speed * (0.5 + Math.random());
    const gfx = new Graphics();
    gfx.circle(0, 0, 2);
    gfx.fill(color);
    gfx.x = x;
    gfx.y = y;
    container.addChild(gfx);
    particles.push({
      x, y, vx: Math.cos(angle) * spd, vy: Math.sin(angle) * spd,
      life: lifetime, maxLife: lifetime, color, size: 2 + Math.random() * 2, gfx,
    });
  }
  return particles;
}

function createUpwardAuraParticles(
  container: Container, x: number, y: number, color: number,
  count: number, speed = 2.4, lifetime = 28,
): Particle[] {
  const particles: Particle[] = [];
  for (let i = 0; i < count; i++) {
    // Spawn from top/left/right hemispheres only (never downward)
    const angle = (-Math.PI / 2) + (Math.random() - 0.5) * Math.PI;
    const spd = speed * (0.7 + Math.random() * 0.5);
    const gfx = new Graphics();
    gfx.circle(0, 0, 2);
    gfx.fill(color);
    gfx.x = x;
    gfx.y = y;
    container.addChild(gfx);
    const vy = Math.sin(angle) * spd;
    particles.push({
      x, y,
      vx: Math.cos(angle) * spd,
      vy: vy > 0 ? -Math.abs(vy) * 0.35 : vy, // clamp to non-downward drift
      life: lifetime,
      maxLife: lifetime,
      color,
      size: 1.8 + Math.random() * 2.0,
      gfx,
    });
  }
  return particles;
}

/* ───────── easing ───────── */
function easeInOutCubic(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function cleanCombatantName(name: any): string {
  const raw = String(name ?? '').trim();
  if (!raw) return 'unknown';
  return raw.replace(/^killed\s+by\s+/i, '').trim();
}


/* ───────── skill name helpers for event log ───────── */
const SKILL_NAMES: Record<string, string> = {
  ember_toss: 'Ember Toss', fireball: 'Fireball', inferno_wave: 'Inferno Wave',
  shock_bolt: 'Shock Bolt', lightning_strike: 'Lightning Strike', tempest: 'Tempest',
  stone_skin: 'Stone Skin', barrier_wall: 'Barrier Wall', iron_golem: 'Iron Golem',
  dash: 'Dash', phase_shift: 'Phase Shift', shadow_strike: 'Shadow Strike',
};

/* ───────── format events for display ───────── */
function formatEvent(evt: any): { text: string; cls: string } {
  switch (evt.type) {
    case 'damage':
      return { text: `⚔ ${evt.attacker} → ${evt.target} (${evt.amount} dmg)`, cls: 'text-red-400' };
    case 'kill':
      return { text: `${cleanCombatantName(evt.killer)} -> ${cleanCombatantName(evt.victim)}`, cls: 'text-yellow-400 font-bold' };
    case 'item_collect':
      if (evt.itemType === 'chest') {
        return { text: `⚡ ${evt.bot} found the Aether Relic!`, cls: 'text-cyan-300 font-bold' };
      }
      if (evt.itemType === 'chest_empty') {
        return { text: `📦 ${evt.bot} opened an empty chest`, cls: 'text-amber-200' };
      }
      return { text: `✦ ${evt.bot} got ${evt.itemType}`, cls: 'text-emerald-400' };
    case 'push':
      return { text: `→ ${evt.pusher} pushed ${evt.target}`, cls: 'text-orange-400' };
    case 'pulse_damage':
      return { text: `◉ Pulse hit ${evt.bot} (${evt.amount})`, cls: 'text-indigo-400' };
    case 'zone_damage':
      return { text: `⬡ Zone dmg ${evt.bot} (${evt.amount})`, cls: 'text-red-300' };
    case 'obstacle_break':
      return { text: `✕ Rock destroyed`, cls: 'text-slate-400' };
    case 'xp_gain':
      return { text: `⭐ ${evt.bot} +${evt.amount} XP (${evt.source})`, cls: 'text-yellow-300' };
    case 'level_up':
      return { text: `⬆ ${evt.bot} has reached level ${evt.newLevel}`, cls: 'text-amber-300 font-bold' };
    case 'levelup':
      return { text: `⬆ ${evt.bot} has reached level ${evt.newLevel}`, cls: 'text-amber-300 font-bold' };
    case 'treasure_collect':
      return { text: `🎁 ${evt.bot} opened treasure! +${evt.xp}XP & ${evt.bonus}`, cls: 'text-yellow-400 font-bold' };
    case 'creeper_spawn':
      return { text: `👾 Creeper spawned!`, cls: 'text-green-400' };
    case 'creeper_fuse':
      return { text: `💣 Creeper #${evt.id} fuse: ${evt.turnsLeft}...`, cls: 'text-orange-300 font-bold animate-pulse' };
    case 'creeper_explode':
      return { text: `💥 Creeper #${evt.id} EXPLODED! Hit: ${evt.hits?.join(', ') || 'none'}`, cls: 'text-red-500 font-bold' };
    case 'creeper_killed':
      return { text: `🗡 ${evt.killer} killed Creeper #${evt.id}! +XP`, cls: 'text-emerald-400 font-bold' };
    // ── Skill events ──
    case 'skill_unlock':
      return { text: `🔓 ${evt.bot} unlocked ${SKILL_NAMES[evt.skillId] ?? evt.skillId}!`, cls: 'text-cyan-300 font-bold' };
    case 'skill_projectile':
      return { text: `🔥 ${evt.bot} fired ${SKILL_NAMES[evt.skillId] ?? evt.skillId}!`, cls: 'text-orange-400' };
    case 'skill_explosion':
      return { text: `💥 ${SKILL_NAMES[evt.skillId] ?? 'Explosion'} hit ${evt.hits?.length ?? 0}!`, cls: 'text-orange-500 font-bold' };
    case 'skill_bolt':
      return { text: `⚡ ${evt.bot} zapped with ${SKILL_NAMES[evt.skillId] ?? evt.skillId}!`, cls: 'text-cyan-400' };
    case 'skill_lightning':
      return { text: `⚡ ${evt.bot} struck ${evt.target} with Lightning!`, cls: 'text-cyan-300 font-bold' };
    case 'skill_zone':
      return { text: `🌀 ${evt.bot} summoned ${SKILL_NAMES[evt.skillId] ?? 'zone'}!`, cls: 'text-indigo-400 font-bold' };
    case 'skill_buff':
      return { text: `🛡 ${evt.bot} activated ${SKILL_NAMES[evt.skillId] ?? evt.skillId}!`, cls: 'text-gray-300' };
    case 'skill_barrier':
      return { text: `🧱 ${evt.bot} raised Barrier Wall!`, cls: 'text-gray-400' };
    case 'skill_transform':
      return { text: `🤖 ${evt.bot} transformed into Iron Golem!`, cls: 'text-amber-400 font-bold' };
    case 'skill_channel':
      return { text: `🌒 ${evt.bot} is channeling ${SKILL_NAMES[evt.skillId] ?? evt.skillId}...`, cls: 'text-violet-300 font-bold' };
    case 'skill_dash':
      return { text: `💨 ${evt.bot} dashed!`, cls: 'text-purple-400' };
    case 'skill_teleport':
      return { text: `👻 ${evt.bot} shadow-struck ${evt.target}!`, cls: 'text-purple-300 font-bold' };
    case 'skill_cone':
      return { text: `🔥 ${evt.bot} unleashed ${SKILL_NAMES[evt.skillId] ?? 'cone'}! Hit ${evt.hits?.length ?? 0}!`, cls: 'text-red-500 font-bold' };
    case 'skill_damage':
      return { text: `✦ ${evt.attacker} → ${evt.target} (${evt.amount} skill dmg)`, cls: 'text-orange-300' };
    case 'no_damage_speed_buff_gained':
      return { text: `🧊 ${evt.bot} gained no-damage speed buff!`, cls: 'text-cyan-300 font-bold' };
    case 'no_damage_speed_buff_lost':
      return { text: `💥 ${evt.bot} lost no-damage speed buff`, cls: 'text-sky-300' };
    default:
      return { text: `${evt.type}`, cls: 'text-slate-500' };
  }
}

/* ═══════════════════════════════════════════════════════ */
/*  GAME RENDERER COMPONENT                               */
/* ═══════════════════════════════════════════════════════ */
export default function GameRenderer({ frames, results, onComplete, theme = 'moss_block', onFrameChange, live = false, highlightBotId, fullscreenLiveControls, enableManualCamera = false, lavaEventActive = false, tntEventActive = false, liveEventStartTurn = 0, liveEventEndTurn }: Props) {
  const MAP_W = GRID_W * CELL;
  const MAP_H = GRID_H * CELL;
  const CAMERA_MIN_ZOOM = 1;
  const CAMERA_MAX_ZOOM = 6;
  const CAMERA_ZOOM_STEP = 0.25;
  const CAMERA_NUDGE = CELL * 2;

  const containerRef = useRef<HTMLDivElement>(null);
  const appRef = useRef<Application | null>(null);
  const worldRef = useRef<Container | null>(null);
  const botTexturesReadyRef = useRef(false);
  const enemyTexturesRef = useRef<{ ghast: Texture | null; spider: Texture | null }>({
    ghast: null,
    spider: null,
  });
  const levelUpSoundRef = useRef<HTMLAudioElement | null>(null);
  const levelUpSoundPathRef = useRef<string>('');
  const levelUpSoundDisabledRef = useRef(false);
  const playgroundBgMusicRef = useRef<HTMLAudioElement | null>(null);
  const playgroundBgMusicPathRef = useRef<string>('');
  const eventSoundCacheRef = useRef<Map<EventSoundId, HTMLAudioElement>>(new Map());
  const eventSoundPathRef = useRef<Map<EventSoundId, string>>(new Map());
  const eventSoundCooldownRef = useRef<Map<EventSoundId, number>>(new Map());
  const abilitySoundCacheRef = useRef<Map<AbilitySoundId, HTMLAudioElement>>(new Map());
  const abilitySoundCooldownRef = useRef<Map<AbilitySoundId, number>>(new Map());
  const activeAbilityLoopsRef = useRef<Map<AbilitySoundId, HTMLAudioElement>>(new Map());
  const activeTimedAbilitySoundsRef = useRef<Set<HTMLAudioElement>>(new Set());
  const abilitySoundTimeoutsRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const abilitySoundIntervalsRef = useRef<Set<ReturnType<typeof setInterval>>>(new Set());
  const tempestLoopUntilRef = useRef(0);
  const stateRef = useRef({
    frameIndex: 0,
    playing: true,
    speed: 0.5,
    elapsed: 0,
    particles: [] as Particle[],
    floatingCombatTexts: [] as FloatingCombatText[],
    blastMarks: [] as {
      x: number; y: number; gfx: Container | Graphics; life: number; maxLife: number;
      followBotId?: string; followOffsetX?: number; followOffsetY?: number;
    }[],
    botGfx: new Map<string, {
      container: Container; sprite: Sprite; hpBar: Graphics; auraBack: Graphics;
      hpBg: Graphics; nameplate: Text; levelLabel: Text; shadow: Graphics;
      trail: Graphics; baseScaleX: number; baseScaleY: number;
      hpValueLabel: Text; shieldValueLabel: Text; statusLabel: Text;
      relicSword?: Sprite;
    }>(),
    botDisplayPos: new Map<string, { x: number; y: number }>(),
    botFacing: new Map<string, 1 | -1>(),
    phaseShiftVisualUntil: new Map<string, number>(),
    lastBotLevel: new Map<string, number>(),
    lastAetherRelic: new Map<string, boolean>(),
    deathCleanupTimers: new Map<string, ReturnType<typeof setTimeout>>(),
    hitFlashTimers: new Map<string, ReturnType<typeof setTimeout>>(),
    shakeX: 0,
    shakeY: 0,
    lastStaticFrame: -1,
    lastVfxFrame: -1,
  });

  const MAX_PARTICLES = 200;

  const [frameIndex, setFrameIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(0.5);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hoveredLegendItem, setHoveredLegendItem] = useState<LegendDetail | null>(null);
  const [rankAnimations, setRankAnimations] = useState<Record<string, 'rank-up' | 'rank-down'>>({});
  const [scoreFlashBotId, setScoreFlashBotId] = useState<string | null>(null);
  const [permanentBlessedBots, setPermanentBlessedBots] = useState<Set<string>>(new Set());
  const [matchSeconds, setMatchSeconds] = useState(0);
  const [leaderboardStatsByBot, setLeaderboardStatsByBot] = useState<Record<string, LeaderboardStats>>({});
  const [cameraZoom, setCameraZoom] = useState(1);
  const [cameraCenter, setCameraCenter] = useState({ x: MAP_W / 2, y: MAP_H / 2 });
  const [cameraDragging, setCameraDragging] = useState(false);
  const dragRef = useRef({ active: false, lastX: 0, lastY: 0 });
  const previousRanksRef = useRef<Record<string, number>>({});
  const hasInitialBgMusicStartedRef = useRef(false);
  const bgMusicStartRequestIdRef = useRef(0);

  const seekPlaygroundBgToStart = useCallback(() => {
    const audio = playgroundBgMusicRef.current;
    if (!audio) return;
    try {
      audio.currentTime = PLAYGROUND_BG_START_SECONDS;
    } catch {
      // Some browsers can throw before metadata is available.
    }
  }, []);

  const pausePlaygroundBgMusic = useCallback(() => {
    bgMusicStartRequestIdRef.current += 1;
    const audio = playgroundBgMusicRef.current;
    if (!audio) return;
    audio.pause();
  }, []);

  const alignPlaygroundBgToFrame = useCallback((frame: number, frameProgress = 0) => {
    const audio = playgroundBgMusicRef.current;
    if (!audio) return;
    const clampedProgress = Math.max(0, Math.min(1, frameProgress));
    const simulationSeconds = (Math.max(0, frame) + clampedProgress) * (SPEED_MS / 1000);
    const targetTime = PLAYGROUND_BG_START_SECONDS + simulationSeconds;
    try {
      audio.currentTime = targetTime;
    } catch {
      // Ignore set-time errors when metadata is not yet loaded.
    }
  }, []);

  const startPlaygroundBgMusic = useCallback(async (): Promise<boolean> => {
    const requestId = ++bgMusicStartRequestIdRef.current;
    if (live || !stateRef.current.playing) return false;

    const existing = playgroundBgMusicRef.current;
    if (existing && !existing.paused) {
      if (requestId !== bgMusicStartRequestIdRef.current || !stateRef.current.playing || live) {
        existing.pause();
        return false;
      }
      return true;
    }

    for (const path of PLAYGROUND_BG_MUSIC_CANDIDATES) {
      try {
        if (requestId !== bgMusicStartRequestIdRef.current || !stateRef.current.playing || live) return false;

        if (!playgroundBgMusicRef.current || playgroundBgMusicPathRef.current !== path) {
          const audio = new Audio(path);
          audio.preload = 'auto';
          audio.loop = true;
          audio.volume = PLAYGROUND_BG_VOLUME;
          playgroundBgMusicRef.current = audio;
          playgroundBgMusicPathRef.current = path;
        }

        const audio = playgroundBgMusicRef.current;
        if (!audio) continue;
        audio.loop = true;
        audio.volume = PLAYGROUND_BG_VOLUME;
        audio.playbackRate = 1;
        alignPlaygroundBgToFrame(stateRef.current.frameIndex, stateRef.current.elapsed / SPEED_MS);
        await audio.play();

        if (requestId !== bgMusicStartRequestIdRef.current || !stateRef.current.playing || live) {
          audio.pause();
          return false;
        }

        return true;
      } catch {
        // Try next candidate path.
      }
    }
    return false;
  }, [alignPlaygroundBgToFrame, live]);

  const registerAbilitySoundTimeout = useCallback((fn: () => void, delayMs: number) => {
    const timeoutId = setTimeout(() => {
      abilitySoundTimeoutsRef.current.delete(timeoutId);
      fn();
    }, delayMs);
    abilitySoundTimeoutsRef.current.add(timeoutId);
    return timeoutId;
  }, []);

  const registerAbilitySoundInterval = useCallback((fn: () => void, everyMs: number) => {
    const intervalId = setInterval(fn, everyMs);
    abilitySoundIntervalsRef.current.add(intervalId);
    return intervalId;
  }, []);

  const clearAbilitySoundInterval = useCallback((intervalId: ReturnType<typeof setInterval>) => {
    clearInterval(intervalId);
    abilitySoundIntervalsRef.current.delete(intervalId);
  }, []);

  const playEventOneShot = useCallback(async (soundId: EventSoundId) => {
    const now = Date.now();
    const cooldown = EVENT_SOUND_COOLDOWNS_MS[soundId] ?? 0;
    const lastPlayed = eventSoundCooldownRef.current.get(soundId) ?? 0;
    if (now - lastPlayed < cooldown) return;
    eventSoundCooldownRef.current.set(soundId, now);

    const candidates = EVENT_SOUND_PATH_CANDIDATES[soundId] ?? [];
    const maxDuration = EVENT_SOUND_DURATIONS[soundId];
    const startOffset = EVENT_SOUND_START_OFFSETS[soundId] ?? 0;
    
    for (const path of candidates) {
      try {
        const existingPath = eventSoundPathRef.current.get(soundId);
        let audio = eventSoundCacheRef.current.get(soundId);
        if (!audio || existingPath !== path) {
          audio = new Audio(path);
          audio.preload = 'auto';
          eventSoundCacheRef.current.set(soundId, audio);
          eventSoundPathRef.current.set(soundId, path);
        }

        audio.loop = false;
        audio.volume = EVENT_SOUND_VOLUMES[soundId] ?? 0.5;
        audio.currentTime = startOffset;
        
        // If there's a max duration, stop the audio after that time
        if (maxDuration !== undefined) {
          setTimeout(() => {
            if (audio && !audio.paused) {
              audio.pause();
              audio.currentTime = startOffset;
            }
          }, maxDuration * 1000);
        }
        
        await audio.play();
        return;
      } catch {
        // Try next candidate sound path.
      }
    }
  }, []);

  const stopLavaSoundNow = useCallback(() => {
    const audio = eventSoundCacheRef.current.get('lava_death');
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
  }, []);

  const playAbilityOneShot = useCallback((soundId: AbilitySoundId) => {
    const now = Date.now();
    const cooldown = ABILITY_SOUND_COOLDOWNS_MS[soundId] ?? 0;
    const lastPlayed = abilitySoundCooldownRef.current.get(soundId) ?? 0;
    if (now - lastPlayed < cooldown) return;
    abilitySoundCooldownRef.current.set(soundId, now);

    let audio = abilitySoundCacheRef.current.get(soundId);
    if (!audio) {
      audio = new Audio(ABILITY_SOUND_PATHS[soundId]);
      audio.preload = 'auto';
      audio.volume = ABILITY_SOUND_VOLUMES[soundId] ?? 0.2;
      abilitySoundCacheRef.current.set(soundId, audio);
    }

    audio.loop = false;
    audio.volume = ABILITY_SOUND_VOLUMES[soundId] ?? 0.2;
    audio.currentTime = 0;
    void audio.play().catch(() => {
      // Browser may block autoplay until user interaction.
    });
  }, []);

  const playAbilityTimedFade = useCallback((soundId: AbilitySoundId, envelope: TimedSoundEnvelope) => {
    const now = Date.now();
    const cooldown = ABILITY_SOUND_COOLDOWNS_MS[soundId] ?? 0;
    const lastPlayed = abilitySoundCooldownRef.current.get(soundId) ?? 0;
    if (now - lastPlayed < cooldown) return;
    abilitySoundCooldownRef.current.set(soundId, now);

    const baseVolume = ABILITY_SOUND_VOLUMES[soundId] ?? 0.2;
    const audio = new Audio(ABILITY_SOUND_PATHS[soundId]);
    audio.preload = 'auto';
    audio.loop = false;
    audio.volume = baseVolume;

    activeTimedAbilitySoundsRef.current.add(audio);

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      audio.pause();
      audio.currentTime = 0;
      activeTimedAbilitySoundsRef.current.delete(audio);
      audio.onended = null;
    };

    audio.onended = () => finish();

    void audio.play().catch(() => {
      finish();
    });

    const castMs = Math.max(140, envelope.castMs);
    const fadeMs = Math.max(120, Math.min(envelope.fadeMs, castMs));
    const fadeStartMs = Math.max(0, castMs - fadeMs);

    registerAbilitySoundTimeout(() => {
      if (!activeTimedAbilitySoundsRef.current.has(audio)) return;
      const fadeStart = performance.now();
      const fadeInterval = registerAbilitySoundInterval(() => {
        if (!activeTimedAbilitySoundsRef.current.has(audio)) {
          clearAbilitySoundInterval(fadeInterval);
          return;
        }
        const elapsed = performance.now() - fadeStart;
        const progress = Math.min(1, elapsed / fadeMs);
        audio.volume = Math.max(0, baseVolume * (1 - progress));
        if (progress >= 1) {
          clearAbilitySoundInterval(fadeInterval);
          finish();
        }
      }, 40);
    }, fadeStartMs);

    registerAbilitySoundTimeout(() => {
      finish();
    }, castMs + 140);
  }, [clearAbilitySoundInterval, registerAbilitySoundInterval, registerAbilitySoundTimeout]);

  const updateTempestLoopPlayback = useCallback((playbackActive: boolean, dtMS: number) => {
    const loopId: AbilitySoundId = 'tempest_area';
    const baseVolume = ABILITY_SOUND_VOLUMES[loopId] ?? 0.12;
    const now = Date.now();
    const shouldRun = playbackActive && now < tempestLoopUntilRef.current;
    let audio = activeAbilityLoopsRef.current.get(loopId);

    if (shouldRun) {
      if (!audio) {
        audio = abilitySoundCacheRef.current.get(loopId);
        if (!audio) {
          audio = new Audio(ABILITY_SOUND_PATHS[loopId]);
          audio.preload = 'auto';
          abilitySoundCacheRef.current.set(loopId, audio);
        }
        activeAbilityLoopsRef.current.set(loopId, audio);
      }

      const remaining = tempestLoopUntilRef.current - now;
      const targetVolume = remaining < TEMPEST_LOOP_FADE_OUT_MS
        ? baseVolume * Math.max(0, remaining / TEMPEST_LOOP_FADE_OUT_MS)
        : baseVolume;

      audio.loop = true;
      audio.volume = Math.max(0.01, targetVolume);
      if (audio.paused) {
        void audio.play().catch(() => {
          // Browser may block autoplay until user interaction.
        });
      }
      return;
    }

    if (!audio) return;

    const fadeStep = (baseVolume / TEMPEST_LOOP_HARD_STOP_MS) * Math.max(16, dtMS);
    audio.volume = Math.max(0, audio.volume - fadeStep);
    if (audio.volume <= 0.005) {
      audio.pause();
      audio.currentTime = 0;
      audio.loop = false;
      audio.volume = baseVolume;
      activeAbilityLoopsRef.current.delete(loopId);
    }
  }, []);

  const stopAbilityLoopSounds = useCallback(() => {
    tempestLoopUntilRef.current = 0;
    for (const audio of activeAbilityLoopsRef.current.values()) {
      audio.pause();
      audio.currentTime = 0;
      audio.loop = false;
      audio.volume = ABILITY_SOUND_VOLUMES.tempest_area;
    }
    activeAbilityLoopsRef.current.clear();
  }, []);

  const routeAbilitySoundEvent = useCallback((evt: any) => {
    if (!evt || typeof evt !== 'object') return;

    if (evt.type === 'skill_projectile') {
      if (evt.skillId === 'fireball') playAbilityTimedFade('fireball', ABILITY_SOUND_ENVELOPES.fireball!);
      else if (evt.skillId === 'ember_toss') playAbilityTimedFade('ember_toss', ABILITY_SOUND_ENVELOPES.ember_toss!);
      return;
    }

    if (evt.type === 'skill_cone' && evt.skillId === 'inferno_wave') {
      playAbilityTimedFade('inferno_wave', ABILITY_SOUND_ENVELOPES.inferno_wave!);
      return;
    }

    if (evt.type === 'skill_bolt' && evt.skillId === 'shock_bolt') {
      playAbilityTimedFade('shock_bolt', ABILITY_SOUND_ENVELOPES.shock_bolt!);
      return;
    }

    if (evt.type === 'skill_lightning') {
      playAbilityOneShot('lightning_strike');
      return;
    }

    if (evt.type === 'skill_zone' && evt.skillId === 'tempest') {
      const durationSec = typeof evt.duration === 'number' ? evt.duration : 4;
      const windDownPaddingMs = 900;
      tempestLoopUntilRef.current = Math.max(tempestLoopUntilRef.current, Date.now() + durationSec * 1000 + windDownPaddingMs);
      return;
    }

    if (evt.type === 'skill_damage' && evt.skillId === 'tempest') {
      // Tempest hit lightning is fired the moment a bot is struck in the storm area.
      playAbilityOneShot('lightning_strike');
      return;
    }

    if (evt.type === 'skill_dash') {
      playAbilityOneShot('dash');
      return;
    }

    if (evt.type === 'skill_buff') {
      if (evt.skillId === 'phase_shift') {
        const durationSec = typeof evt.duration === 'number' ? evt.duration : 4;
        playAbilityTimedFade('phase_shift', {
          castMs: Math.max(2200, durationSec * 1000 + 400),
          fadeMs: Math.max(750, Math.round(durationSec * 260)),
        });
      }
      else if (evt.skillId === 'stone_skin') playAbilityTimedFade('stone_skin', ABILITY_SOUND_ENVELOPES.stone_skin!);
      return;
    }

    if (evt.type === 'skill_barrier') {
      playAbilityOneShot('barrier_wall');
      return;
    }

    if (evt.type === 'skill_transform' && evt.skillId === 'iron_golem') {
      playAbilityTimedFade('iron_golem', ABILITY_SOUND_ENVELOPES.iron_golem!);
      return;
    }

    if (evt.type === 'skill_channel' && evt.skillId === 'shadow_strike') {
      playAbilityOneShot('shadow_strike_cast');
      return;
    }

    if (evt.type === 'skill_teleport' && evt.skillId === 'shadow_strike') {
      playAbilityOneShot('shadow_strike_impact');
    }
  }, [playAbilityOneShot, playAbilityTimedFade]);

  const loadEnemyTextures = useCallback(async () => {
    if (enemyTexturesRef.current.ghast && enemyTexturesRef.current.spider) return;
    const urls = {
      ghast: new URL('../../../assets/textures/ghast.png', import.meta.url).href,
      spider: new URL('../../../assets/textures/spider.png', import.meta.url).href,
    };
    const [ghast, spider] = await Promise.all([
      Assets.load<Texture>(urls.ghast).catch(() => null),
      Assets.load<Texture>(urls.spider).catch(() => null),
    ]);
    enemyTexturesRef.current = { ghast, spider };
  }, []);

  const clampCamera = useCallback((x: number, y: number, zoom: number) => {
    const halfW = MAP_W / (2 * zoom);
    const halfH = MAP_H / (2 * zoom);
    return {
      x: Math.min(Math.max(x, halfW), MAP_W - halfW),
      y: Math.min(Math.max(y, halfH), MAP_H - halfH),
    };
  }, [MAP_H, MAP_W]);

  const applyCameraTransform = useCallback(() => {
    const world = worldRef.current;
    if (!world) return;

    if (!enableManualCamera || !isFullscreen) {
      world.pivot.set(0, 0);
      world.position.set(0, 0);
      world.scale.set(1, 1);
      return;
    }

    const zoom = Math.min(CAMERA_MAX_ZOOM, Math.max(CAMERA_MIN_ZOOM, cameraZoom));
    const center = clampCamera(cameraCenter.x, cameraCenter.y, zoom);
    world.pivot.set(center.x, center.y);
    world.position.set(MAP_W / 2, MAP_H / 2);
    world.scale.set(zoom, zoom);
  }, [CAMERA_MAX_ZOOM, CAMERA_MIN_ZOOM, MAP_H, MAP_W, cameraCenter.x, cameraCenter.y, cameraZoom, clampCamera, enableManualCamera, isFullscreen]);

  const nudgeCamera = useCallback((dx: number, dy: number) => {
    setCameraCenter(prev => clampCamera(prev.x + dx, prev.y + dy, cameraZoom));
  }, [cameraZoom, clampCamera]);

  const zoomCamera = useCallback((direction: 1 | -1) => {
    setCameraZoom(prev => {
      const next = Math.min(CAMERA_MAX_ZOOM, Math.max(CAMERA_MIN_ZOOM, prev + direction * CAMERA_ZOOM_STEP));
      setCameraCenter(c => clampCamera(c.x, c.y, next));
      return next;
    });
  }, [CAMERA_MAX_ZOOM, CAMERA_MIN_ZOOM, CAMERA_ZOOM_STEP, clampCamera]);

  const resetCamera = useCallback(() => {
    setCameraZoom(1);
    setCameraCenter({ x: MAP_W / 2, y: MAP_H / 2 });
  }, [MAP_H, MAP_W]);

  const handleCameraMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!enableManualCamera || !isFullscreen) return;
    dragRef.current.active = true;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;
    setCameraDragging(true);
  }, [enableManualCamera, isFullscreen]);

  const handleCameraMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || !enableManualCamera || !isFullscreen) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;
    setCameraCenter(prev => clampCamera(prev.x - dx / cameraZoom, prev.y - dy / cameraZoom, cameraZoom));
  }, [cameraZoom, clampCamera, enableManualCamera, isFullscreen]);

  const endCameraDrag = useCallback(() => {
    dragRef.current.active = false;
    setCameraDragging(false);
  }, []);

  // Keep a ref to the latest frames to avoid re-initializing Pixi whenever the array grows (important for live mode)
  const framesRef = useRef(frames);
  useEffect(() => {
    framesRef.current = frames;
  }, [frames]);

  useEffect(() => {
    let active = true;
    fetch('/api/leaderboard')
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (!active || !data?.leaderboard) return;
        const next: Record<string, LeaderboardStats> = {};
        for (const row of data.leaderboard) {
          const botId = row?.bot_id;
          if (!botId) continue;
          next[botId] = {
            wins: row.wins ?? 0,
            totalKills: row.total_kills ?? 0,
            totalDamage: row.total_damage ?? 0,
          };
        }
        setLeaderboardStatsByBot(next);
      })
      .catch(() => { });

    return () => { active = false; };
  }, []);

  /* ── initialize PixiJS ── */
  useEffect(() => {
    if (!containerRef.current || framesRef.current.length === 0) return;

    const el = containerRef.current;
    let destroyed = false;
    let vfxEngine: AbilityVFXEngine | null = null;

    const setup = async () => {
      // Create and mount application();
      const app = new Application();
      const canvasW = GRID_W * CELL;
      const canvasH = GRID_H * CELL;

      if (!botTexturesReadyRef.current) {
        await preloadBotTextures();
        botTexturesReadyRef.current = true;
      }

      await app.init({
        width: canvasW,
        height: canvasH,
        backgroundColor: BG,
        antialias: true,
        resolution: window.devicePixelRatio || 2,
        autoDensity: true,
      });

      if (destroyed) { app.destroy(); return; }

      await loadTextures();
      await loadEnemyTextures();

      let chestItemTexture: Texture | null = null;
      try {
        const loadedChest = await Assets.load('/textures/chest.png');
        loadedChest.source.scaleMode = 'nearest';
        chestItemTexture = loadedChest;
      } catch {
        chestItemTexture = null;
      }

      appRef.current = app;
      el.innerHTML = '';
      el.appendChild(app.canvas as HTMLCanvasElement);

      const canvas = app.canvas as HTMLCanvasElement;
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      canvas.style.objectFit = 'contain';
      canvas.style.objectPosition = 'center center';
      canvas.style.display = 'block';

      const state = stateRef.current;

      /* ── layers ── */
      const worldContainer = new Container();
      worldRef.current = worldContainer;
      const bgLayer = new Container();
      const obstacleLayer = new Container();
      const itemLayer = new Container();
      const creeperLayer = new Container();
      const ghastLayer = new Container();
      const spiderLayer = new Container();
      const projectileLayer = new Container();
      const botLayer = new Container();
      const particleLayer = new Container();
      const combatTextLayer = new Container();
      const pulseLayer = new Container();
      const dangerLayer = new Container();
      const skillVfxLayer = new Container();
      const lavaEventLayer = new Container();
      const tntEventLayer = new Container();
      vfxEngine = new AbilityVFXEngine(worldContainer, CELL);

      // Re-order layers to ensure correct depth: 
      // Decals (low), Spells (mid-high), Overlay (highest)
      worldContainer.addChild(
        bgLayer,
        dangerLayer,
        obstacleLayer,
        lavaEventLayer,
        skillVfxLayer,
        itemLayer,
        tntEventLayer,
        creeperLayer,
        ghastLayer,
        spiderLayer,
        botLayer,
        projectileLayer,
        pulseLayer,
        particleLayer,
        combatTextLayer,
      );
      // AbilityVFXEngine already added its containers to worldContainer in its constructor.
      // We might want to fix the order specifically for some.
      worldContainer.setChildIndex(vfxEngine.decalsContainer, 1); // Above bg
      worldContainer.setChildIndex(vfxEngine.effectsContainer, worldContainer.children.length - 2); // Above particles
      worldContainer.setChildIndex(vfxEngine.overlayContainer, worldContainer.children.length - 1); // On top

      app.stage.addChild(worldContainer);
      applyCameraTransform();

      /* ── Live Event State ── */
      let tntTexture: Texture | null = null;
      let lavaEventRendered = false;
      let tntEventRendered = false;
      interface TntBlock {
        x: number; y: number; gfx: Container; overlay: Graphics; fuse: number; alive: boolean; triggerSoundPlayed: boolean; isBlessed: boolean;
      }
      const tntBlocks: TntBlock[] = [];
      const TNT_EXPLOSION_RADIUS = 2;
      const TNT_EXPLOSION_DMG = 20;
      const TNT_FUSE_TICKS = 30;  // Faster fuse - explodes after ~0.5 seconds near a bot
      const TNT_PROXIMITY = 3;    // Trigger proximity increased for easier activation
      const TNT_PLAYER_SAFE_RADIUS = 4;
      const BLESSED_TNT_COUNT = 2;
      const BLESSED_TNT_MIN_SPACING = 10;
      const TNT_IMMUNITY_DURATION = 500;  // ~20 seconds at 25fps

      // Per-bot TNT damage and immunity tracking (persists across renders)
      const botTntDamage = new Map<string, number>();  // bot.id -> accumulated TNT damage
      const botTntImmunity = new Map<string, number>(); // bot.id -> immunity timer remaining

      // Load TNT texture
      Assets.load('/sprites/tnt_side.png').then((tex: Texture) => {
        tntTexture = tex;
      }).catch(() => {
        console.warn('[Arena] Could not load TNT texture, using fallback');
      });

      /* ── themed tiled background ── */
      const bgGfx = new Graphics();

      // Deterministic noise helper
      const noise2d = (x: number, y: number) => {
        const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
        return v - Math.floor(v);
      };

      const themeConfig = THEMES[theme];

      // Solid dark base (fallback)
      bgGfx.rect(0, 0, GRID_W * CELL, GRID_H * CELL);
      bgGfx.fill(themeConfig.bgFallback);
      bgLayer.addChild(bgGfx);

      // Tile background with themed texture + scatter
      const bgBaseTex = getTexture(themeConfig.bgTex);
      const scatter1Tex = getTexture(themeConfig.scatterTex1);
      const scatter2Tex = getTexture(themeConfig.scatterTex2);

      if (bgBaseTex) {
        const bgTileContainer = new Container();
        for (let gx = 0; gx < GRID_W; gx++) {
          for (let gy = 0; gy < GRID_H; gy++) {
            const sp = new Sprite(bgBaseTex);
            sp.x = gx * CELL;
            sp.y = gy * CELL;
            sp.width = CELL;
            sp.height = CELL;
            sp.alpha = themeConfig.tileAlpha;
            bgTileContainer.addChild(sp);

            const n = noise2d(gx * 7.31, gy * 13.17);
            // ~12% chance for scatter overlay 1
            if (scatter1Tex && n > 0.88) {
              const scatter = new Sprite(scatter1Tex);
              scatter.x = gx * CELL;
              scatter.y = gy * CELL;
              scatter.width = CELL;
              scatter.height = CELL;
              scatter.alpha = themeConfig.scatter1Alpha;
              bgTileContainer.addChild(scatter);
            }
            // ~5% chance for scatter overlay 2 (highlights)
            else if (scatter2Tex && n > 0.03 && n < 0.08) {
              const glow = new Sprite(scatter2Tex);
              glow.x = gx * CELL;
              glow.y = gy * CELL;
              glow.width = CELL;
              glow.height = CELL;
              glow.alpha = themeConfig.scatter2Alpha;
              bgTileContainer.addChild(glow);
            }
          }
        }
        bgLayer.addChild(bgTileContainer);
      }

      /* ── walls (border + inner — organic rounded look) ── */
      const wallGfx = new Graphics();
      const wallSet = new Set<string>();
      const firstFrame = framesRef.current[0];
      if (firstFrame?.walls) {
        for (const [wx, wy] of firstFrame.walls) wallSet.add(`${wx},${wy}`);
      }
      for (let x = 0; x < GRID_W; x++) { wallSet.add(`${x},0`); wallSet.add(`${x},${GRID_H - 1}`); }
      for (let y = 0; y < GRID_H; y++) { wallSet.add(`0,${y}`); wallSet.add(`${GRID_W - 1},${y}`); }

      // Wall bodies (texture sprites)
      bgLayer.addChild(wallGfx);
      const wallSpriteContainer = new Container();
      const blackstoneTex = getTexture('blackstone');
      const netherBrickTex = getTexture('cracked_stone_bricks');

      for (const key of wallSet) {
        const [wx, wy] = key.split(',').map(Number);
        const isBorder = wx === 0 || wx === GRID_W - 1 || wy === 0 || wy === GRID_H - 1;
        const tex = isBorder ? blackstoneTex : netherBrickTex;

        if (tex) {
          const s = new Sprite(tex);
          s.x = wx * CELL;
          s.y = wy * CELL;
          s.width = CELL;
          s.height = CELL;
          wallSpriteContainer.addChild(s);
        } else {
          const shade = isBorder ? 0x2d1a1a : 0x4a2a2a;
          wallGfx.roundRect(wx * CELL + 0.5, wy * CELL + 0.5, CELL - 1, CELL - 1, 2);
          wallGfx.fill(shade);
        }
      }
      bgLayer.addChild(wallSpriteContainer);

      /* ── ambient layer (floating dust motes — created once, animated in ticker) ── */
      const ambientLayer = new Container();
      worldContainer.addChildAt(ambientLayer, 1); // just above bgLayer
      interface AmbientMote { gfx: Graphics; x: number; y: number; vx: number; vy: number; phase: number; }
      const ambientMotes: AmbientMote[] = [];
      for (let i = 0; i < 40; i++) {
        const g = new Graphics();
        const sz = 1 + Math.random() * 1.5;
        g.circle(0, 0, sz);
        g.fill({ color: 0xd4440a, alpha: 0.15 + Math.random() * 0.1 });
        const mx = Math.random() * GRID_W * CELL;
        const my = Math.random() * GRID_H * CELL;
        g.x = mx; g.y = my;
        ambientLayer.addChild(g);
        ambientMotes.push({
          gfx: g, x: mx, y: my,
          vx: (Math.random() - 0.5) * 0.15,
          vy: (Math.random() - 0.5) * 0.1,
          phase: Math.random() * Math.PI * 2,
        });
      }

      /* ── helper: destroy all children of a container to free GPU memory ── */
      const destroyContainerChildren = (container: Container) => {
        for (let i = container.children.length - 1; i >= 0; i--) {
          container.children[i].destroy();
        }
        container.removeChildren();
      };

      /* ── render frame ── */
      let globalTime = 0;
      const renderFrame = (frame: GameFrame, prevFrame: GameFrame | null, t: number, deltaMS: number) => {
        const relicGainQueue = new Set<string>();

        /* Only re-render static layers (danger, obstacles, items, pulse) when the frame changes */
        const frameChanged = state.frameIndex !== state.lastStaticFrame;
        if (frameChanged) {
          state.lastStaticFrame = state.frameIndex;

          /* ── danger zone overlay (CIRCULAR) ── */
          destroyContainerChildren(dangerLayer);
          if (frame.dangerZone || frame.bounds) {
            const fallbackSide = frame.bounds ? (frame.bounds.maxX - frame.bounds.minX + 1) : GRID_W;
            const safeRadiusCells = frame.dangerZone?.safeRadius ?? fallbackSide / 2;
            const centerX = frame.dangerZone ? (frame.dangerZone.cx + 0.5) * CELL : (GRID_W * CELL) / 2;
            const centerY = frame.dangerZone ? (frame.dangerZone.cy + 0.5) * CELL : (GRID_H * CELL) / 2;
            const radius = safeRadiusCells * CELL;

            const dg = new Graphics();
            
            // Halo approach: Use a thick stroke to fill the "outside" of the circle
            const haloWidth = 1000;
            dg.circle(centerX, centerY, radius + haloWidth / 2);
            dg.stroke({ color: 0xff0000, width: haloWidth, alpha: 0.35 });

            // Glowing border ring
            const pulse = Math.sin(globalTime * 6) * 0.15;
            
            // Outer soft glow
            dg.circle(centerX, centerY, radius + 4);
            dg.stroke({ color: 0xaa0000, width: 8, alpha: 0.3 + pulse });
            
            // Main sharp border
            dg.circle(centerX, centerY, radius);
            dg.stroke({ color: 0xff3333, width: 4, alpha: 0.8 });
            
            // Inner pulsing line
            dg.circle(centerX, centerY, radius - 4);
            dg.stroke({ color: 0xff0000, width: 2, alpha: 0.4 - pulse });

            dangerLayer.addChild(dg);
          }

          /* ── obstacles (organic blob rendering) ── */
          destroyContainerChildren(obstacleLayer);
          if (frame.obstacles) {
            const obsMap = frame.obstacles as Record<string, any>;

            // Deterministic pseudo-random per coordinate
            const srand = (x: number, y: number, i: number) => {
              const v = Math.sin(x * 127.1 + y * 311.7 + i * 73.13) * 43758.5453;
              return v - Math.floor(v);
            };

            // ── Flood-fill to discover clusters of same type ──
            const visited = new Set<string>();
            const clusters: { type: string; cells: [number, number][]; obs: any }[] = [];
            for (const [key, obs] of Object.entries(obsMap)) {
              if (visited.has(key)) continue;
              const [sx, sy] = key.split(',').map(Number);
              const cells: [number, number][] = [];
              const stack = [[sx, sy]];
              while (stack.length) {
                const [x, y] = stack.pop()!;
                const k = `${x},${y}`;
                if (visited.has(k)) continue;
                if (!obsMap[k] || obsMap[k].type !== obs.type) continue;
                visited.add(k);
                cells.push([x, y]);
                stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
              }
              clusters.push({ type: obs.type, cells, obs });
            }

            // Pre-fetch obstacle textures (Nether palette)
            const mudTex = getTexture('mud');
            const iceTex = getTexture('blue_ice');
            const graniteTex = getTexture('basalt_top');
            const lavaTex = getTexture('lava');

            for (const cluster of clusters) {
              const half = CELL / 2;

              if (cluster.type === 'mud') {
                // ── MUD: Texture sprites (soul_soil) ──
                if (mudTex) {
                  for (const [cx, cy] of cluster.cells) {
                    const sp = new Sprite(mudTex);
                    sp.x = cx * CELL; sp.y = cy * CELL;
                    sp.width = CELL; sp.height = CELL;
                    obstacleLayer.addChild(sp);
                  }
                } else {
                  const g = new Graphics();
                  for (const [cx, cy] of cluster.cells) {
                    g.rect(cx * CELL, cy * CELL, CELL, CELL);
                    g.fill(0x3b2a1a);
                  }
                  obstacleLayer.addChild(g);
                }

              } else if (cluster.type === 'ice') {
                // ── ICE: Texture sprites ──
                if (iceTex) {
                  for (const [cx, cy] of cluster.cells) {
                    const sp = new Sprite(iceTex);
                    sp.x = cx * CELL; sp.y = cy * CELL;
                    sp.width = CELL; sp.height = CELL;
                    obstacleLayer.addChild(sp);
                  }
                } else {
                  const g = new Graphics();
                  for (const [cx, cy] of cluster.cells) {
                    g.rect(cx * CELL, cy * CELL, CELL, CELL);
                    g.fill(0x5ab8d8);
                  }
                  obstacleLayer.addChild(g);
                }

              } else if (cluster.type === 'pit') {
                // ── PIT: Lava texture ──
                if (lavaTex) {
                  for (const [cx, cy] of cluster.cells) {
                    const sp = new Sprite(lavaTex);
                    sp.x = cx * CELL; sp.y = cy * CELL;
                    sp.width = CELL; sp.height = CELL;
                    obstacleLayer.addChild(sp);
                  }
                } else {
                  const g = new Graphics();
                  for (const [cx, cy] of cluster.cells) {
                    g.rect(cx * CELL, cy * CELL, CELL, CELL);
                    g.fill(0xcc4400);
                  }
                  obstacleLayer.addChild(g);
                }

              } else if (cluster.type === 'ramp') {
                // ── RAMP: Polished blackstone texture with direction arrow overlay ──
                const rampTex = getTexture('polished_blackstone');
                if (rampTex) {
                  for (const [cx, cy] of cluster.cells) {
                    const sp = new Sprite(rampTex);
                    sp.x = cx * CELL; sp.y = cy * CELL;
                    sp.width = CELL; sp.height = CELL;
                    obstacleLayer.addChild(sp);
                  }
                }
                // Direction arrows per cell (overlay on top of texture)
                const arrowGfx = new Graphics();
                const dir = cluster.obs.direction || 'UP';
                for (const [cx, cy] of cluster.cells) {
                  const mx = cx * CELL + half, my = cy * CELL + half;
                  const a = CELL * 0.22;
                  if (dir === 'UP') {
                    arrowGfx.moveTo(mx - a, my + a * 0.5); arrowGfx.lineTo(mx, my - a * 0.6); arrowGfx.lineTo(mx + a, my + a * 0.5);
                  } else if (dir === 'DOWN') {
                    arrowGfx.moveTo(mx - a, my - a * 0.5); arrowGfx.lineTo(mx, my + a * 0.6); arrowGfx.lineTo(mx + a, my - a * 0.5);
                  } else if (dir === 'LEFT') {
                    arrowGfx.moveTo(mx + a * 0.5, my - a); arrowGfx.lineTo(mx - a * 0.6, my); arrowGfx.lineTo(mx + a * 0.5, my + a);
                  } else {
                    arrowGfx.moveTo(mx - a * 0.5, my - a); arrowGfx.lineTo(mx + a * 0.6, my); arrowGfx.lineTo(mx - a * 0.5, my + a);
                  }
                  arrowGfx.stroke({ color: 0xffffff, width: 2, alpha: 0.7 });
                }
                obstacleLayer.addChild(arrowGfx);

              } else {
                // ── ROCK: Texture sprites with crack overlay ──
                if (graniteTex) {
                  for (const [cx, cy] of cluster.cells) {
                    const sp = new Sprite(graniteTex);
                    sp.x = cx * CELL; sp.y = cy * CELL;
                    sp.width = CELL; sp.height = CELL;
                    obstacleLayer.addChild(sp);
                  }
                  // Crack overlay for damaged rocks
                  const crackGfx = new Graphics();
                  let hasCracks = false;
                  for (const [cx, cy] of cluster.cells) {
                    const cellObs = obsMap[`${cx},${cy}`];
                    if (!cellObs || cellObs.hp === undefined) continue;
                    const px = cx * CELL + half;
                    const py = cy * CELL + half;
                    if (cellObs.hp < 30) {
                      hasCracks = true;
                      const a1 = srand(cx, cy, 80) * Math.PI * 2;
                      const a2 = a1 + 1.5 + srand(cx, cy, 81);
                      crackGfx.moveTo(px + Math.cos(a1) * CELL * 0.35, py + Math.sin(a1) * CELL * 0.35);
                      crackGfx.lineTo(px, py);
                      crackGfx.lineTo(px + Math.cos(a2) * CELL * 0.35, py + Math.sin(a2) * CELL * 0.35);
                      crackGfx.stroke({ color: 0x3a2020, width: 1.3, alpha: 0.8 });
                    }
                    if (cellObs.hp < 15) {
                      hasCracks = true;
                      const a3 = srand(cx, cy, 82) * Math.PI * 2;
                      crackGfx.moveTo(px, py);
                      crackGfx.lineTo(px + Math.cos(a3) * CELL * 0.4, py + Math.sin(a3) * CELL * 0.4);
                      crackGfx.stroke({ color: 0x2a1515, width: 1.6, alpha: 0.9 });
                      crackGfx.circle(px + (srand(cx, cy, 83) - 0.5) * CELL * 0.3, py + (srand(cx, cy, 84) - 0.5) * CELL * 0.3, 1.3);
                      crackGfx.fill({ color: 0x6a4a3a, alpha: 0.6 });
                    }
                  }
                  if (hasCracks) obstacleLayer.addChild(crackGfx);
                  else crackGfx.destroy();
                } else {
                  const g = new Graphics();
                  for (const [cx, cy] of cluster.cells) {
                    g.rect(cx * CELL, cy * CELL, CELL, CELL);
                    g.fill(0x5a4a3a);
                  }
                  obstacleLayer.addChild(g);
                }
              }
            }
          }

          /* ── items (distinct icons per type) ── */
          destroyContainerChildren(itemLayer);
          if (frame.items) {
            for (const [key, item] of Object.entries(frame.items)) {
              const [xStr, yStr] = key.split(',');
              const ix = parseInt(xStr) * CELL + CELL / 2;
              const iy = parseInt(yStr) * CELL + CELL / 2;
              const color = ITEM_COLORS[item.type] ?? 0xffffff;
              const g = new Graphics();

              // Glow circle
              g.circle(ix, iy, CELL / 2 + 2);
              g.fill({ color, alpha: 0.15 });

              // Sprite lookup for item types
              const ITEM_TEXTURE_MAP: Record<string, string> = {
                speed: 'sugar',
                damage: 'iron_sword',
                health: 'cooked_beef',
                shield: 'iron_chestplate',
                magnet: 'compass_12',
                treasure: 'gold_ingot',
                exp_bottle: 'experience_bottle',
              };

              const texKey = ITEM_TEXTURE_MAP[item.type];
              const itemTex = (item.type === 'chest' || item.type === 'chest_empty') && chestItemTexture
                ? chestItemTexture
                : (texKey ? getTexture(texKey) : null);

              if (itemTex) {
                // Slightly oversized so items pop; sword gets extra scale
                const scale = item.type === 'damage' ? 1.5 : (item.type === 'chest' || item.type === 'chest_empty') ? 1.35 : 1.25;
                const sz = CELL * scale;
                const sp = new Sprite(itemTex);
                sp.width = sz; sp.height = sz;
                sp.x = ix - sz / 2; sp.y = iy - sz / 2;
                itemLayer.addChild(sp);
              } else {
                // Fallback: generic star icon
                g.star(ix, iy, 4, CELL / 4, CELL / 6);
                g.fill(color);
              }

              itemLayer.addChild(g);
            }
          }

          /* ── tunnel portal (spawn mode) ── */
          if (frame.tunnel) {
            const tx = frame.tunnel.x * CELL + CELL / 2;
            const ty = frame.tunnel.y * CELL + CELL / 2;
            const portalGfx = new Graphics();
            // Outer glow
            portalGfx.circle(tx, ty, CELL * 1.8);
            portalGfx.fill({ color: 0x8b5cf6, alpha: 0.12 });
            portalGfx.circle(tx, ty, CELL * 1.3);
            portalGfx.fill({ color: 0x7c3aed, alpha: 0.18 });
            // Portal ring
            portalGfx.circle(tx, ty, CELL * 0.9);
            portalGfx.stroke({ color: 0xa78bfa, width: 3, alpha: 0.8 });
            // Inner dark portal
            portalGfx.circle(tx, ty, CELL * 0.65);
            portalGfx.fill({ color: 0x1e1b4b, alpha: 0.9 });
            // Swirl lines inside
            const pulseOff = (frame.turn ?? 0) * 0.1;
            for (let i = 0; i < 4; i++) {
              const angle = (i / 4) * Math.PI * 2 + pulseOff;
              const r1 = CELL * 0.15, r2 = CELL * 0.5;
              portalGfx.moveTo(tx + Math.cos(angle) * r1, ty + Math.sin(angle) * r1);
              portalGfx.lineTo(tx + Math.cos(angle + 0.4) * r2, ty + Math.sin(angle + 0.4) * r2);
              portalGfx.stroke({ color: 0xc4b5fd, width: 1.5, alpha: 0.5 });
            }
            // Center bright dot
            portalGfx.circle(tx, ty, 2);
            portalGfx.fill({ color: 0xe9d5ff, alpha: 0.9 });
            itemLayer.addChild(portalGfx);
          }

          /* ── creepers (Minecraft creeper-style) ── */
          destroyContainerChildren(creeperLayer);
          destroyContainerChildren(ghastLayer);
          destroyContainerChildren(spiderLayer);
          destroyContainerChildren(projectileLayer);
          if (frame.creepers) {
            for (const creeper of frame.creepers) {
              if (!creeper.alive) continue;
              const cx = creeper.x * CELL + CELL / 2;
              const cy = creeper.y * CELL + CELL / 2;
              const g = new Graphics();
              const s = CELL * 0.4;

              // Creeper body — color depends on state
              // idle = grey/sleeping, aggro+no fuse = green, fuse active = red
              const bodyColor = creeper.fuse >= 0 ? 0xff4444
                : creeper.state === 'idle' ? 0x888888
                  : 0x2ecc40;
              g.roundRect(cx - s, cy - s * 1.1, s * 2, s * 2.2, 2);
              g.fill(bodyColor);

              // Face — dark eyes and frown (like Minecraft creeper)
              const eyeS = s * 0.3;
              // Left eye
              g.rect(cx - s * 0.55, cy - s * 0.5, eyeS, eyeS);
              g.fill(0x000000);
              // Right eye
              g.rect(cx + s * 0.25, cy - s * 0.5, eyeS, eyeS);
              g.fill(0x000000);
              // Mouth (sad rectangle)
              g.rect(cx - eyeS * 0.5, cy + s * 0.05, eyeS, eyeS * 0.6);
              g.fill(0x000000);
              // Mouth extension down
              g.rect(cx - eyeS, cy + s * 0.05 + eyeS * 0.6, eyeS * 2, eyeS * 0.4);
              g.fill(0x000000);

              // Fuse indicator — flashing red glow when fuse is active
              if (creeper.fuse >= 0) {
                const pulseAlpha = 0.3 + Math.sin(Date.now() * 0.015) * 0.2;
                g.circle(cx, cy, CELL * 0.7);
                g.fill({ color: 0xff0000, alpha: pulseAlpha });
                // Fuse countdown number above head
                const fuseText = new Text({
                  text: `${creeper.fuse}`,
                  style: new TextStyle({
                    fontSize: 10,
                    fill: 0xff4444,
                    fontWeight: 'bold',
                    fontFamily: 'monospace',
                  })
                });
                fuseText.anchor.set(0.5, 1);
                fuseText.x = cx;
                fuseText.y = cy - s * 1.3;
                creeperLayer.addChild(fuseText);
              } else if (creeper.state === 'idle') {
                // Sleeping indicator — "Zzz" above idle creepers
                const sleepText = new Text({
                  text: 'zzz',
                  style: new TextStyle({
                    fontSize: 8,
                    fill: 0xaaaaaa,
                    fontWeight: 'bold',
                    fontFamily: 'monospace',
                  })
                });
                sleepText.anchor.set(0.5, 1);
                sleepText.x = cx + s * 0.6;
                sleepText.y = cy - s * 1.1;
                creeperLayer.addChild(sleepText);
              }

              // HP bar above creeper
              const hpRatio = Math.max(0, creeper.hp / 5);
              g.roundRect(cx - s, cy - s * 1.5, s * 2 * hpRatio, 2, 1);
              g.fill(0x2ecc40);

              creeperLayer.addChild(g);
            }
          }

          /* ── ghasts ── */
          if (frame.ghasts) {
            for (const gh of frame.ghasts) {
              if (!gh.alive) continue;
              const cx = gh.x * CELL + CELL / 2;
              const cy = gh.y * CELL + CELL / 2;
              const hpRatio = Math.max(0, gh.hp / gh.maxHp);
              const tex = enemyTexturesRef.current.ghast;

              if (tex) {
                const sp = new Sprite(tex);
                const targetH = CELL * 2.2;
                const aspect = tex.width / tex.height || 1;
                sp.height = targetH;
                sp.width = targetH * aspect;
                sp.anchor.set(0.5, 1);
                const baseScaleX = Math.abs(sp.scale.x);
                // facing: 1 = default PNG orientation, -1 = flipped horizontally
                sp.scale.x = baseScaleX * (gh.facing ?? 1);
                sp.x = cx;
                sp.y = cy + CELL * 0.4;
                ghastLayer.addChild(sp);

                const hp = new Graphics();
                hp.roundRect(cx - CELL * 0.6, cy - CELL * 1.1, CELL * hpRatio, 3, 1.5);
                hp.fill(0xff6666);
                ghastLayer.addChild(hp);
              } else {
                const g = new Graphics();
                const s = CELL * 0.5;
                g.roundRect(cx - s, cy - s * 1.2, s * 2, s * 2.4, 4);
                g.fill(0xf5f5f5);
                g.rect(cx - s * 0.4, cy - s * 1.0, s * 0.3, s * 0.3);
                g.fill(0x222222);
                g.rect(cx + s * 0.1, cy - s * 1.0, s * 0.3, s * 0.3);
                g.fill(0x222222);
                g.rect(cx - s * 0.2, cy - s * 0.4, s * 0.4, s * 0.25);
                g.fill(0x444444);
                g.roundRect(cx - s, cy - s * 1.4, s * 2 * hpRatio, 3, 1.5);
                g.fill(0xff6666);
                ghastLayer.addChild(g);
              }
            }
          }

          /* ── spiders ── */
          if (frame.spiders) {
            for (const sp of frame.spiders) {
              if (!sp.alive) continue;
              const cx = sp.x * CELL + CELL / 2;
              const cy = sp.y * CELL + CELL / 2;
              const hpRatio = Math.max(0, sp.hp / sp.maxHp);
              const tex = enemyTexturesRef.current.spider;

              if (tex) {
                const spSprite = new Sprite(tex);
                const targetW = CELL * 1.8;
                const aspect = tex.height === 0 ? 1 : tex.width / tex.height;
                spSprite.width = targetW;
                spSprite.height = targetW / aspect;
                spSprite.anchor.set(0.5, 0.65);
                spSprite.x = cx;
                spSprite.y = cy + CELL * 0.2;
                spSprite.tint = 0xb8ffb0; // subtle poison hue
                spiderLayer.addChild(spSprite);

                const hp = new Graphics();
                hp.roundRect(cx - CELL * 0.55, cy - CELL * 0.9, CELL * hpRatio, 3, 1.5);
                hp.fill(0x2ecc40);
                spiderLayer.addChild(hp);
              } else {
                const g = new Graphics();
                const s = CELL * 0.48;

                g.ellipse(cx, cy, s * 0.9, s * 0.55);
                g.fill(0x2b1a10);
                g.ellipse(cx, cy - s * 0.25, s * 0.7, s * 0.35);
                g.fill(0x1e140d);
                g.ellipse(cx, cy, s * 0.45, s * 0.28);
                g.fill(0x3aaa4a);

                g.rect(cx - s * 0.25, cy - s * 0.35, s * 0.15, s * 0.12);
                g.fill(0x7cff8a);
                g.rect(cx + s * 0.1, cy - s * 0.35, s * 0.15, s * 0.12);
                g.fill(0x7cff8a);

                const legColor = 0x1a0f0a;
                const legLen = s * 1.2;
                for (const dir of [-1, 1]) {
                  g.moveTo(cx + dir * s * 0.6, cy - s * 0.2);
                  g.lineTo(cx + dir * (s * 0.6 + legLen * 0.4), cy - s * 0.55);
                  g.stroke({ color: legColor, width: 2 });
                  g.moveTo(cx + dir * s * 0.7, cy);
                  g.lineTo(cx + dir * (s * 0.7 + legLen * 0.35), cy + s * 0.1);
                  g.stroke({ color: legColor, width: 2 });
                  g.moveTo(cx + dir * s * 0.6, cy + s * 0.15);
                  g.lineTo(cx + dir * (s * 0.6 + legLen * 0.5), cy + s * 0.45);
                  g.stroke({ color: legColor, width: 2 });
                }

                g.roundRect(cx - s * 0.7, cy - s * 1.0, s * 1.4 * hpRatio, 2, 1);
                g.fill(0x2ecc40);

                spiderLayer.addChild(g);
              }
            }
          }

          /* ── arrows (projectiles) ── */
          if (frame.projectiles) {
            const expBottleTex = getTexture('experience_bottle');
            for (const p of frame.projectiles) {
              // Interpolate projectile position between frames for smooth movement
              let interpX = p.x;
              let interpY = p.y;
              if (prevFrame?.projectiles) {
                const prevProj = prevFrame.projectiles.find((pp: any) => pp.id === p.id);
                if (prevProj) {
                  interpX = lerp(prevProj.x, p.x, t);
                  interpY = lerp(prevProj.y, p.y, t);
                }
              }

              const px = interpX * CELL + CELL / 2;
              const py = interpY * CELL + CELL / 2;
              const ang = (p.angle * Math.PI) / 180;
              const dx = Math.cos(ang);
              const dy = Math.sin(ang);
              const pulse = Math.sin(globalTime * 10 + (p.id % 7)) * 0.5 + 0.5;

              if (p.kind === 'aether_relic') {
                const c = new Container();
                c.x = px;
                c.y = py;
                c.rotation = ang;

                const aura = new Graphics();
                aura.circle(0, 0, CELL * (0.42 + pulse * 0.08));
                aura.fill({ color: 0x6d28d9, alpha: 0.22 + pulse * 0.12 });
                aura.circle(0, 0, CELL * (0.28 + pulse * 0.05));
                aura.stroke({ color: 0x22d3ee, width: 2, alpha: 0.55 + pulse * 0.25 });
                c.addChild(aura);

                const core = new Graphics();
                const cr = CELL * 0.14;
                core.rect(-cr * 0.35, -cr, cr * 0.7, cr * 2);
                core.fill({ color: 0xc4b5fd, alpha: 0.95 });
                core.rect(-cr, -cr * 0.35, cr * 2, cr * 0.7);
                core.fill({ color: 0x67e8f9, alpha: 0.85 });
                core.circle(0, 0, cr * 0.45);
                core.fill({ color: 0xffffff, alpha: 0.95 });
                c.addChild(core);

                if (expBottleTex) {
                  const sp = new Sprite(expBottleTex);
                  sp.anchor.set(0.5, 0.5);
                  const sz = CELL * 0.38;
                  sp.width = sz;
                  sp.height = sz;
                  sp.tint = 0xa78bfa;
                  sp.alpha = 0.75;
                  c.addChild(sp);
                }

                const trail = new Graphics();
                for (let i = 1; i <= 3; i++) {
                  const tr = CELL * (0.06 - i * 0.012);
                  trail.circle(-dx * CELL * 0.22 * i, -dy * CELL * 0.22 * i, tr);
                  trail.fill({ color: i === 1 ? 0xe879f9 : 0x22d3ee, alpha: 0.35 / i });
                }
                c.addChildAt(trail, 1);

                projectileLayer.addChild(c);
              } else {
                const g = new Graphics();
                const r = CELL * 0.35;
                g.circle(px, py, r);
                g.fill({ color: 0xffaa33, alpha: 0.9 });
                g.circle(px - dx * r * 0.4, py - dy * r * 0.4, r * 0.7);
                g.fill({ color: 0xff5500, alpha: 0.8 });
                g.circle(px - dx * r * 0.7, py - dy * r * 0.7, r * 0.35);
                g.fill({ color: 0xffffff, alpha: 0.9 });
                g.rotation = ang;
                projectileLayer.addChild(g);
              }
            }
          }

          /* ── server bombs (round event) ── */
          if (frame.bombs) {
            for (const bomb of frame.bombs) {
              const bx = bomb.x * CELL + CELL / 2;
              const by = bomb.y * CELL + CELL / 2;
              const fuseProgress = Math.max(0, Math.min(1, (4 - bomb.fuse) / 4));
              const flashSpeed = 8 + fuseProgress * 18;
              const flash = Math.max(0, Math.sin(globalTime * flashSpeed));
              const pulseScale = 0.96 + flash * (0.08 + fuseProgress * 0.22);

              // Different colors for blessed vs regular TNT
              const isBlessed = bomb.isBlessed ?? false;
              const ringColor = isBlessed ? 0x3388ff : 0xff5500;  // Blue ring for blessed TNT
              const tntTint = isBlessed ? 0x66aaff : 0xffffff;    // Blue tint for blessed TNT

              const warningRing = new Graphics();
              warningRing.circle(bx, by, CELL * (0.52 + flash * 0.18));
              warningRing.stroke({ color: ringColor, width: 2 + fuseProgress * 2, alpha: 0.35 + flash * 0.35 });
              projectileLayer.addChild(warningRing);

              if (tntTexture) {
                const sp = new Sprite(tntTexture);
                sp.anchor.set(0.5, 0.5);
                sp.width = CELL * 0.95 * pulseScale;
                sp.height = CELL * 0.95 * pulseScale;
                sp.x = bx;
                sp.y = by;
                sp.alpha = 0.88 + flash * 0.12;
                sp.tint = tntTint;  // Apply blue tint for blessed TNT
                projectileLayer.addChild(sp);
              } else {
                const g = new Graphics();
                g.roundRect(bx - CELL * 0.42, by - CELL * 0.42, CELL * 0.84, CELL * 0.84, 4);
                g.fill(isBlessed ? 0x2266cc : 0xcc2222);  // Blue for blessed, red for regular
                g.roundRect(bx - CELL * 0.42, by - CELL * 0.05, CELL * 0.84, CELL * 0.18, 2);
                g.fill(0xffffff);
                g.scale.set(pulseScale, pulseScale);
                g.x = bx - (bx * pulseScale - bx);
                g.y = by - (by * pulseScale - by);
                projectileLayer.addChild(g);
              }

              const fuseText = new Text({
                text: `${Math.max(0, bomb.fuse)}`,
                style: new TextStyle({
                  fontSize: 11,
                  fill: isBlessed ? 0x66ccff : 0xffe066,  // Light blue text for blessed TNT
                  fontWeight: 'bold',
                  fontFamily: 'monospace',
                }),
              });
              fuseText.anchor.set(0.5, 1);
              fuseText.x = bx;
              fuseText.y = by - CELL * 0.45;
              fuseText.alpha = 0.8 + flash * 0.2;
              projectileLayer.addChild(fuseText);
            }
          }

          /* ── poison indicator (events) ── */
          if (frame.events) {
            for (const evt of frame.events) {
              if (evt.type === 'poison_applied') {
                const [tx, ty] = evt.pos;
                const gx = tx * CELL + CELL / 2;
                const gy = ty * CELL + CELL / 2;
                const ring = new Graphics();
                ring.circle(gx, gy, CELL * 0.55);
                ring.stroke({ color: 0x66ff77, width: 3, alpha: 0.8 });
                ring.circle(gx, gy, CELL * 0.35);
                ring.stroke({ color: 0x66ff77, width: 2, alpha: 0.6 });
                spiderLayer.addChild(ring);
              }
            }
          }

          /* ── pulse ring (enhanced visuals) ── */
          destroyContainerChildren(pulseLayer);
          if (frame.pulse?.active && frame.pulse.radius > 0) {
            const pg = new Graphics();
            const cx = (frame.pulse.cx ?? GRID_W / 2) * CELL;
            const cy = (frame.pulse.cy ?? GRID_H / 2) * CELL;
            const r = frame.pulse.radius * CELL;
            const pulseTime = globalTime * 5;

            // Outer diffuse glow ring (Vibrant Cyan/Blue)
            pg.circle(cx, cy, r + 16);
            pg.stroke({ color: 0x0ea5e9, width: 12, alpha: 0.1 });
            pg.circle(cx, cy, r + 8);
            pg.stroke({ color: 0x38bdf8, width: 6, alpha: 0.15 });

            // Main pulse ring — animated breathing
            const breathAlpha = 0.6 + Math.sin(pulseTime) * 0.2;
            pg.circle(cx, cy, r);
            pg.stroke({ color: 0x7dd3fc, width: 5, alpha: breathAlpha });

            // Radial flares
            const flares = 12;
            for (let i = 0; i < flares; i++) {
              const angle = (i / flares) * Math.PI * 2 + pulseTime * 0.1;
              const flareLen = 12 + Math.sin(pulseTime * 2 + i) * 6;
              const x1 = cx + Math.cos(angle) * (r - 4);
              const y1 = cy + Math.sin(angle) * (r - 4);
              const x2 = cx + Math.cos(angle) * (r + flareLen);
              const y2 = cy + Math.sin(angle) * (r + flareLen);
              pg.moveTo(x1, y1).lineTo(x2, y2);
              pg.stroke({ color: 0xbae6fd, width: 2, alpha: 0.4 });
            }

            // Inner bright core ring
            pg.circle(cx, cy, r - 4);
            pg.stroke({ color: 0xf0f9ff, width: 2, alpha: 0.6 });

            // Sparkle dots along the ring
            const sparkleCount = 20;
            for (let i = 0; i < sparkleCount; i++) {
              const angle = (i / sparkleCount) * Math.PI * 2 + pulseTime * 0.5;
              const sx = cx + Math.cos(angle) * r;
              const sy = cy + Math.sin(angle) * r;
              const size = 1 + Math.sin(pulseTime + i) * 1.5;
              if (size > 0) {
                pg.circle(sx, sy, size).fill({ color: 0xffffff, alpha: 0.8 });
              }
            }

            pulseLayer.addChild(pg);
          }

          /* ── skill zone overlays (burning ground, storm zones, temp walls) ── */
          destroyContainerChildren(skillVfxLayer);

          // (Grid-based burning ground and temp walls are now handled by vfxEngine)



        } /* end frameChanged */

        /* ── bots (with buff auras & stun indicator) ── */
        const activeBots = new Set<string>();
        for (const bot of frame.bots) {
          if (!bot.alive) continue;
          activeBots.add(bot.id);

          const hadRelic = state.lastAetherRelic.get(bot.id) ?? false;
          const hasRelicNow = !!bot.hasAetherRelic;
          if (hasRelicNow && !hadRelic) {
            relicGainQueue.add(bot.id);
          }
          state.lastAetherRelic.set(bot.id, hasRelicNow);

          let entry = state.botGfx.get(bot.id);
          if (!entry) {
            const c = new Container();

            const shadow = new Graphics();
            shadow.ellipse(CELL / 2, CELL - 1, CELL / 3, 3);
            shadow.fill({ color: 0x000000, alpha: 0.3 });
            c.addChild(shadow);

            const safeName = bot.id ?? 'unknown';
            const isHighlighted = !!highlightBotId && bot.id === highlightBotId;
            const sprite = createBotSprite(safeName, CELL / 2, BOT_FOOT_Y);
            c.addChild(sprite);

            const hpBg = new Graphics();
            c.addChild(hpBg);

            const auraBack = new Graphics();
            c.addChildAt(auraBack, 0); // always behind shadow + sprite

            const hpBar = new Graphics();
            c.addChild(hpBar);

            const hpValueLabel = new Text({
              text: '',
              style: new TextStyle({
                fontSize: 11,
                fill: [0xf0fdf4, 0x86efac, 0x22c55e],
                fontWeight: 'bold',
                fontFamily: '"Press Start 2P", monospace',
                stroke: { color: 0x052e16, width: 4 },
                dropShadow: { alpha: 0.9, blur: 2, color: 0x000000, distance: 1 },
                align: 'center',
              })
            });
            hpValueLabel.anchor.set(0.5, 0.5);
            c.addChild(hpValueLabel);

            const shieldValueLabel = new Text({
              text: '',
              style: new TextStyle({
                fontSize: 10,
                fill: [0xf5f3ff, 0xd8b4fe, 0xa855f7],
                fontWeight: 'bold',
                fontFamily: '"Press Start 2P", monospace',
                stroke: { color: 0x2e1065, width: 4 },
                dropShadow: { alpha: 0.82, blur: 2, color: 0x000000, distance: 1 },
                align: 'center',
              })
            });
            shieldValueLabel.anchor.set(0.5, 0.5);
            c.addChild(shieldValueLabel);

            const statusLabel = new Text({
              text: '',
              style: new TextStyle({
                fontSize: 9,
                fill: 0xcbd5e1,
                fontWeight: 'bold',
                fontFamily: '"Press Start 2P", monospace',
                stroke: { color: 0x000000, width: 2 },
              }),
            });
            statusLabel.anchor.set(0.5, 1);
            c.addChild(statusLabel);

            const nameplate = createBotNameplate(safeName.slice(0, 12), isHighlighted);
            nameplate.x = CELL / 2;
            nameplate.y = BOT_NAMEPLATE_Y;
            c.addChild(nameplate);

            const levelStyle = new TextStyle({
              fontSize: 16,
              fill: 0xfcd34d,
              fontWeight: 'bold',
              fontFamily: '"Press Start 2P", monospace',
              stroke: { color: 0x000000, width: 3 },
              dropShadow: {
                alpha: 0.8,
                blur: 2,
                color: 0x000000,
                distance: 1,
              }
            });
            const levelLabel = new Text({ text: `Lv${bot.level ?? 1}`, style: levelStyle });
            levelLabel.anchor.set(0.5, 0);
            levelLabel.x = CELL / 2;
            levelLabel.y = BOT_LEVEL_LABEL_Y;
            c.addChild(levelLabel);

            const trail = new Graphics();
            // Put trail behind bot in same container or separate layer
            // For now, let's put it in the worldContainer but behind botLayer
            worldContainer.addChildAt(trail, worldContainer.getChildIndex(botLayer));

            const baseScaleX = sprite.scale.x;
            const baseScaleY = sprite.scale.y;

            botLayer.addChild(c);
            entry = {
              container: c,
              sprite,
              hpBar,
              auraBack,
              hpBg,
              nameplate,
              levelLabel,
              shadow,
              trail,
              baseScaleX,
              baseScaleY,
              hpValueLabel,
              shieldValueLabel,
              statusLabel,
            };
            state.botGfx.set(bot.id, entry);
          }

          const botEntry = entry!; // We just ensured it's not undefined

          // Compute interpolated target position (linear — no easing for position)
          let targetX = bot.x * CELL;
          let targetY = bot.y * CELL;
          if (prevFrame) {
            const prev = prevFrame.bots.find(b => b.id === bot.id && b.alive);
            if (prev) {
              const moveT = easeInOutCubic(t);
              targetX = lerp(prev.x * CELL, bot.x * CELL, moveT);
              targetY = lerp(prev.y * CELL, bot.y * CELL, moveT);
            }
          }

          // Exponential-decay smoothing for buttery-smooth movement
          let dp = state.botDisplayPos.get(bot.id);
          if (!dp) {
            dp = { x: targetX, y: targetY };
            state.botDisplayPos.set(bot.id, dp);
          } else {
            // Frame-rate-independent smoothing: smoothness controls responsiveness
            // Higher = snappier, lower = smoother trail. 18 gives ~0.26 per frame @60fps
            const smoothness = 12;
            const factor = 1 - Math.exp(-smoothness * deltaMS / 1000);
            dp.x += (targetX - dp.x) * factor;
            dp.y += (targetY - dp.y) * factor;
          }
          state.botDisplayPos.set(bot.id, dp);

          const bx = dp.x;
          const by = dp.y;

          // Draw trail from previous position
          if (prevFrame) {
            const prev = prevFrame.bots.find(b => b.id === bot.id && b.alive);
            if (prev && t > 0.05) {
              const prevPx = prev.x * CELL + CELL / 2;
              const prevPy = prev.y * CELL + CELL / 2;
              botEntry.trail.clear();
              botEntry.trail.moveTo(prevPx, prevPy);
              botEntry.trail.lineTo(bx + CELL / 2, by + CELL / 2);
              botEntry.trail.stroke({
                color: rgb(bot.color),
                width: CELL / 2,
                alpha: 0.25 * (1 - t)
              });
            } else {
              botEntry.trail.clear();
            }
          } else {
            botEntry.trail.clear();
          }

          // Idle bobbing — gentle sine animation unique per bot
          const botHash = bot.id.charCodeAt(0) + (bot.id.charCodeAt(1) || 0) * 7;
          const bobY = Math.sin(globalTime * 2.5 + botHash) * 1.2;
          const bobScale = 1 + Math.sin(globalTime * 3 + botHash + 1) * 0.015;

          // Keep bots facing left by default; flip horizontally when moving right.
          let facingX = state.botFacing.get(bot.id) ?? 1;
          if (prevFrame) {
            const prev = prevFrame.bots.find(b => b.id === bot.id && b.alive);
            if (prev) {
              if (bot.x > prev.x) facingX = -1;
              else if (bot.x < prev.x) facingX = 1;
            }
          }
          state.botFacing.set(bot.id, facingX);

          botEntry.sprite.x = CELL / 2;
          botEntry.sprite.y = BOT_FOOT_Y + bobY;
          botEntry.sprite.scale.set(Math.abs(botEntry.baseScaleX) * facingX * bobScale, botEntry.baseScaleY * bobScale);

          botEntry.container.x = bx + state.shakeX;
          botEntry.container.y = by + state.shakeY;
          botEntry.container.visible = true;

          // Update label dynamically with current level
          const isHighlighted = !!highlightBotId && bot.id === highlightBotId;
          botEntry.nameplate.text = `${bot.id.slice(0, 12)}`;
          const nextFill = getBotNameColor(bot.id, isHighlighted);
          if (!isHighlighted) {
            botEntry.nameplate.alpha = 1;
            botEntry.nameplate.style.fill = nextFill;
          } else {
            const shinePulse = 0.9 + Math.sin(globalTime * 5 + botHash) * 0.1;
            botEntry.nameplate.alpha = shinePulse;
            botEntry.nameplate.style.fill = [0xfffbeb, 0xfacc15, 0xf59e0b];
          }
          botEntry.levelLabel.text = `Lv${bot.level ?? 1}`;

          if (bot.hasAetherRelic) {
            if (!botEntry.relicSword) {
              const st = getTexture('iron_sword');
              if (st) {
                const sw = new Sprite(st);
                sw.width = 17;
                sw.height = 17;
                sw.anchor.set(1, 0);
                botEntry.container.addChild(sw);
                botEntry.relicSword = sw;
              }
            }
            if (botEntry.relicSword) {
              botEntry.relicSword.visible = true;
              botEntry.relicSword.x = CELL / 2 - botEntry.nameplate.width / 2 - 18;
              botEntry.relicSword.y = BOT_NAMEPLATE_Y - 2;
            }
          } else if (botEntry.relicSword) {
            botEntry.relicSword.visible = false;
          }

          if (prevFrame) {
            const prev = prevFrame.bots.find(b => b.id === bot.id && b.alive);
            const moving = !!prev && (prev.x !== bot.x || prev.y !== bot.y);
            if (moving) {
              botEntry.sprite.rotation = Math.sin(Date.now() * 0.008 + botHash) * 0.06;
            } else {
              botEntry.sprite.rotation *= 0.85;
            }
          } else {
            botEntry.sprite.rotation *= 0.85;
          }

          // HP/shield bars + readable values
          const hpRatio = Math.max(0, Math.min(1, bot.health / 100));
          const shieldRatio = Math.max(0, Math.min(1, (bot.shieldHp || 0) / 100));
          const hpColor = hpRatio > 0.6 ? 0x22c55e : hpRatio > 0.3 ? 0xf59e0b : 0xef4444;
          botEntry.hpBar.clear();
          botEntry.hpBg.clear();
          botEntry.auraBack.clear();
          const barLeft = (CELL - BOT_BAR_WIDTH) / 2;
          const hpText = Math.max(0, Math.round(bot.health));
          const shieldText = Math.max(0, Math.round(bot.shieldHp || 0));

          botEntry.hpBg.roundRect(barLeft, BOT_HP_BAR_Y, BOT_BAR_WIDTH, BOT_BAR_HEIGHT, 2);
          botEntry.hpBg.fill({ color: 0x020617, alpha: 0.9 });
          botEntry.hpBg.stroke({ color: 0x334155, width: 1.4, alpha: 1 });
          botEntry.hpBg.roundRect(barLeft, BOT_SHIELD_BAR_Y, BOT_BAR_WIDTH, BOT_BAR_HEIGHT, 2);
          botEntry.hpBg.fill({ color: 0x020617, alpha: 0.9 });
          botEntry.hpBg.stroke({ color: 0x334155, width: 1.4, alpha: 1 });

          if (hpRatio > 0) {
            botEntry.hpBar.roundRect(barLeft, BOT_HP_BAR_Y, BOT_BAR_WIDTH * hpRatio, BOT_BAR_HEIGHT, 2);
            botEntry.hpBar.fill(hpColor);
            botEntry.hpBar.stroke({ color: 0xdcfce7, width: 1.2, alpha: 0.9 });
            botEntry.hpBar.roundRect(barLeft, BOT_HP_BAR_Y + 1, BOT_BAR_WIDTH * hpRatio, Math.max(1, BOT_BAR_HEIGHT * 0.35), 1);
            botEntry.hpBar.fill({ color: 0xffffff, alpha: 0.24 });
          }
          if (shieldRatio > 0) {
            botEntry.hpBar.roundRect(barLeft, BOT_SHIELD_BAR_Y, BOT_BAR_WIDTH * shieldRatio, BOT_BAR_HEIGHT, 2);
            botEntry.hpBar.fill({ color: 0xa855f7, alpha: 0.95 });
            botEntry.hpBar.stroke({ color: 0xf3e8ff, width: 1, alpha: 0.78 });
          }

          botEntry.hpValueLabel.text = `${hpText} HP`;
          botEntry.hpValueLabel.x = CELL / 2;
          botEntry.hpValueLabel.y = BOT_HP_BAR_Y + BOT_BAR_HEIGHT * 0.52;
          botEntry.hpValueLabel.visible = true;

          botEntry.shieldValueLabel.text = `${shieldText} SHD`;
          botEntry.shieldValueLabel.x = CELL / 2;
          botEntry.shieldValueLabel.y = BOT_SHIELD_BAR_Y + BOT_BAR_HEIGHT * 0.52;
          botEntry.shieldValueLabel.visible = shieldText > 0;

          // Check TNT immunity from game engine buffs OR persistent visual map
          const hasTntImmunity = (bot.buffs?.tnt_immunity && bot.buffs.tnt_immunity > 0) || 
                                 (botTntImmunity.has(bot.id) && botTntImmunity.get(bot.id)! > 0);

          // Buff aura
          if (bot.buffs || hasTntImmunity) {
            let auraColor = -1;
            if (hasTntImmunity) auraColor = 0x3b82f6;  // Blue aura for TNT immunity (highest priority)
            else if (bot.buffs?.damage && bot.buffs.damage > 0) auraColor = 0xb91c1c;
            else if ((bot.buffs?.speed && bot.buffs.speed > 0) || bot.hasNoDamageSpeedBuff) auraColor = 0x06b6d4;
            else if (bot.buffs?.magnet && bot.buffs.magnet > 0) auraColor = 0xf59e0b;
            if (auraColor >= 0) {
              botEntry.hpBar.circle(CELL / 2, CELL / 2, CELL / 2 + 3);
              botEntry.hpBar.stroke({ color: auraColor, width: 2, alpha: 0.4 });
            }
          }

          const statusTokens: string[] = [];
          if (bot.buffs?.damage && bot.buffs.damage > 0) statusTokens.push(`DMG ${bot.buffs.damage}`);
          if ((bot.buffs?.speed && bot.buffs.speed > 0) || bot.hasNoDamageSpeedBuff) {
            const speedTurns = bot.hasNoDamageSpeedBuff ? 'INF' : `${bot.buffs?.speed ?? 0}`;
            statusTokens.push(`SPD ${speedTurns}`);
          }
          if (bot.buffs?.shield && bot.buffs.shield > 0) statusTokens.push(`SHD ${bot.buffs.shield}`);
          if (bot.buffs?.magnet && bot.buffs.magnet > 0) statusTokens.push(`MAG ${bot.buffs.magnet}`);
          if (hasTntImmunity) statusTokens.push('TNT IMMUNE');
          if (bot.phaseShift) statusTokens.push('PHASE');
          if (bot.ironGolem) statusTokens.push('GOLEM');
          if (bot.stoneSkin) statusTokens.push('STONE');
          if (bot.stunned) statusTokens.push('STUN');
          botEntry.statusLabel.text = statusTokens.slice(0, 3).join('  ');
          botEntry.statusLabel.x = CELL / 2;
          botEntry.statusLabel.y = BOT_HP_BAR_Y - 2;
          botEntry.statusLabel.visible = statusTokens.length > 0;

          // Speed buff visual: fiery aura (draw for both no-damage speed buff and regular speed buff)
          if (bot.hasNoDamageSpeedBuff || (bot.buffs?.speed && bot.buffs.speed > 0)) {
            const cx = CELL / 2;
            const cy = BOT_FOOT_Y - BOT_SPRITE_SIZE * 0.48; // anchor to bot body center
            const pulse = 0.94 + Math.sin(globalTime * 10 + botHash) * 0.08;
            const baseR = BOT_SPRITE_SIZE * 0.44 * pulse;       // near full bot body size
            const topY = cy - BOT_SPRITE_SIZE * 0.48 * pulse;   // flame top near head
            const sideStretch = BOT_SPRITE_SIZE * 0.9 * pulse; // wider so flame reaches bot sides

            // Organic flame body (curved lobes; avoids triangle look)
            const lobeCount = 14;
            const baseY = cy + baseR * 0.92;
            let firstX = cx;
            let firstY = topY;
            for (let i = 0; i <= lobeCount; i++) {
              const tLobe = i / lobeCount;
              const side = tLobe * 2 - 1; // -1..1
              const widthShape = Math.sqrt(Math.max(0, 1 - side * side));
              const flicker = Math.sin(globalTime * 8.2 + botHash + i * 0.7) * 2.2 * widthShape;
              const x = cx + side * sideStretch * widthShape + flicker;
              const verticalEase = 1 - Math.pow(Math.abs(side), 1.6);
              const y = baseY - verticalEase * (baseY - topY) * (0.82 + 0.18 * pulse);
              if (i === 0) {
                botEntry.auraBack.moveTo(x, y);
                firstX = x;
                firstY = y;
              } else {
                botEntry.auraBack.quadraticCurveTo((x + cx) / 2, y - 3, x, y);
              }
            }
            botEntry.auraBack.quadraticCurveTo(cx, baseY + 4, firstX, firstY);
            botEntry.auraBack.fill({ color: 0x8f231c, alpha: 0.52 });
            botEntry.auraBack.stroke({ color: 0xf0c768, width: 2, alpha: 0.5 });

            // Inner organic core
            const innerTopY = cy - BOT_SPRITE_SIZE * 0.3 * pulse;
            const innerBaseY = cy + baseR * 0.58;
            const innerSide = BOT_SPRITE_SIZE * 0.7 * pulse;
            const innerLobes = 12;
            let innerFirstX = cx;
            let innerFirstY = innerTopY;
            for (let i = 0; i <= innerLobes; i++) {
              const tLobe = i / innerLobes;
              const side = tLobe * 2 - 1;
              const widthShape = Math.sqrt(Math.max(0, 1 - side * side));
              const flicker = Math.sin(globalTime * 10.5 + botHash + i * 0.9) * 1.2 * widthShape;
              const x = cx + side * innerSide * widthShape + flicker;
              const verticalEase = 1 - Math.pow(Math.abs(side), 1.7);
              const y = innerBaseY - verticalEase * (innerBaseY - innerTopY);
              if (i === 0) {
                botEntry.auraBack.moveTo(x, y);
                innerFirstX = x;
                innerFirstY = y;
              } else {
                botEntry.auraBack.quadraticCurveTo((x + cx) / 2, y - 2, x, y);
              }
            }
            botEntry.auraBack.quadraticCurveTo(cx, innerBaseY + 2, innerFirstX, innerFirstY);
            botEntry.auraBack.fill({ color: 0xf5d97b, alpha: 0.6 });

            // Heat sparks rising from the aura
            const sparks = 10;
            for (let si = 0; si < sparks; si++) {
              // Distribute only on top/left/right arcs (not below the bot body)
              const a = -Math.PI / 2 + (si / Math.max(1, sparks - 1)) * Math.PI + Math.sin(globalTime * 1.2 + si) * 0.08;
              const r = BOT_SPRITE_SIZE * (0.2 + (si % 3) * 0.03) * pulse;
              const sx = cx + Math.cos(a) * r;
              const sy = cy + Math.sin(a) * (r * 0.3) - BOT_SPRITE_SIZE * 0.12;
              botEntry.auraBack.circle(sx, sy, 1.2 + (si % 2) * 0.6);
              botEntry.auraBack.fill({ color: 0xffe9a6, alpha: 0.5 });
            }
          }

          // Stun indicator
          if (bot.stunned) {
            const time = Date.now() / 200;
            for (let s = 0; s < 3; s++) {
              const angle = time + (s * Math.PI * 2 / 3);
              const sx = CELL / 2 + Math.cos(angle) * 7;
              const sy = -12 + Math.sin(angle) * 2.5;
              botEntry.hpBar.circle(sx, sy, 1.5);
              botEntry.hpBar.fill(0xffd700);
            }
          }

          // TNT Immunity Shield Marker - Blue shield above head (uses persistent map)
          if (hasTntImmunity) {
            const shieldY = -CELL * 0.95;  // Above the bot's head
            const shieldPulse = 0.85 + Math.sin(globalTime * 8) * 0.15;
            
            // Shield shape (hexagon)
            const shieldSize = 8;
            botEntry.hpBar.moveTo(CELL / 2, shieldY - shieldSize);
            for (let i = 0; i <= 6; i++) {
              const angle = (i / 6) * Math.PI * 2 - Math.PI / 2;
              const px = CELL / 2 + Math.cos(angle) * shieldSize * shieldPulse;
              const py = shieldY + Math.sin(angle) * shieldSize * shieldPulse;
              botEntry.hpBar.lineTo(px, py);
            }
            botEntry.hpBar.fill({ color: 0x3399ff, alpha: 0.8 });
            
            // Shield border
            botEntry.hpBar.moveTo(CELL / 2, shieldY - shieldSize);
            for (let i = 0; i <= 6; i++) {
              const angle = (i / 6) * Math.PI * 2 - Math.PI / 2;
              const px = CELL / 2 + Math.cos(angle) * shieldSize * shieldPulse;
              const py = shieldY + Math.sin(angle) * shieldSize * shieldPulse;
              botEntry.hpBar.lineTo(px, py);
            }
            botEntry.hpBar.stroke({ color: 0x66ccff, width: 2, alpha: 1.0 });
            
            // Inner glow
            botEntry.hpBar.circle(CELL / 2, shieldY, shieldSize * 0.5);
            botEntry.hpBar.fill({ color: 0xaaddff, alpha: 0.5 });
          }

          // ── Skill visual modifiers ──
          botEntry.sprite.alpha = 1;
          botEntry.sprite.tint = 0xffffff;
          botEntry.shadow.alpha = 1;
          botEntry.shadow.tint = 0xffffff;
          let spriteScale = bobScale;
          const phaseShiftVisualUntil = state.phaseShiftVisualUntil.get(bot.id) ?? 0;
          const phaseShiftVisualActive = bot.phaseShift || globalTime < phaseShiftVisualUntil;

          // Phase Shift — ethereal body treatment (no ring overlay)
          if (phaseShiftVisualActive) {
            const phasePulse = 0.9 + Math.sin(globalTime * 10 + botHash) * 0.08;
            const stealthPulse = 0.34 + Math.sin(globalTime * 12 + botHash + 2.1) * 0.06;
            botEntry.sprite.alpha = Math.max(0.22, stealthPulse);
            botEntry.sprite.tint = 0xB778FF;
            botEntry.shadow.alpha = 0.45;
            botEntry.shadow.tint = 0x5E2B90;
            spriteScale *= phasePulse;
          }

          // Iron Golem — larger, heavier-looking body (no ring overlay)
          if (bot.ironGolem && !phaseShiftVisualActive) {
            spriteScale *= 1.45;
            botEntry.sprite.tint = 0xb9b9b9;
          }

          // Stone Skin — gray stone body
          if (bot.stoneSkin && !bot.ironGolem && !phaseShiftVisualActive) {
            // Apply the stone look to the actual sprite texture.
            botEntry.sprite.tint = 0x8a8a8a;
            botEntry.sprite.alpha = 0.97;
          }

          botEntry.sprite.scale.set(Math.abs(botEntry.baseScaleX) * facingX * spriteScale, botEntry.baseScaleY * spriteScale);
        }

        // Remove dead bots with brief white flash before cleanup.
        for (const [id, ent] of state.botGfx) {
          if (!activeBots.has(id)) {
            if (state.deathCleanupTimers.has(id)) continue;
            ent.sprite.tint = 0xffffff;
            const deathTimer = setTimeout(() => {
              const latest = state.botGfx.get(id);
              if (!latest) return;
              latest.trail.clear();
              latest.trail.destroy();
              destroyBotSprite(latest.sprite);
              if (latest.relicSword) latest.relicSword.destroy();
              latest.nameplate.destroy();
              latest.levelLabel.destroy();
              latest.hpValueLabel.destroy();
              latest.shieldValueLabel.destroy();
              latest.statusLabel.destroy();
              latest.hpBar.destroy();
              latest.hpBg.destroy();
              latest.shadow.destroy();
              latest.container.destroy({ children: false });
              state.botGfx.delete(id);
              state.botDisplayPos.delete(id);
              state.botFacing.delete(id);
              state.phaseShiftVisualUntil.delete(id);
              state.lastBotLevel.delete(id);
              state.lastAetherRelic.delete(id);
              state.deathCleanupTimers.delete(id);
            }, 150);
            state.deathCleanupTimers.set(id, deathTimer);
          }
        }

        const flashBotHit = (botId: string) => {
          const hitEntry = state.botGfx.get(botId);
          if (!hitEntry) return;
          hitEntry.sprite.tint = 0xff4444;
          const existing = state.hitFlashTimers.get(botId);
          if (existing) clearTimeout(existing);
          const timer = setTimeout(() => {
            const latest = state.botGfx.get(botId);
            if (latest) latest.sprite.tint = 0xffffff;
            state.hitFlashTimers.delete(botId);
          }, 100);
          state.hitFlashTimers.set(botId, timer);
        };

        const spawnFloatingCombatText = (
          text: string,
          x: number,
          y: number,
          style: keyof typeof FLOATING_TEXT_STYLES,
          driftX = (Math.random() - 0.5) * 0.9,
        ) => {
          const gfx = new Text({ text, style: FLOATING_TEXT_STYLES[style] });
          gfx.anchor.set(0.5, 1);
          gfx.x = x;
          gfx.y = y - 10;
          combatTextLayer.addChild(gfx);
          state.floatingCombatTexts.push({
            gfx,
            x: gfx.x,
            y: gfx.y,
            vx: driftX,
            vy: -2.2 - Math.random() * 0.6,
            life: 45,
            maxLife: 45,
          });
        };

        const spawnFloatingTextForBot = (
          botId: string,
          text: string,
          style: keyof typeof FLOATING_TEXT_STYLES,
          yOffset = 0,
          driftX?: number,
        ) => {
          const botEntry = state.botGfx.get(botId);
          if (botEntry) {
            spawnFloatingCombatText(
              text,
              botEntry.container.x + CELL / 2,
              botEntry.container.y + BOT_HP_BAR_Y + yOffset,
              style,
              driftX,
            );
            return;
          }
          const botState = frame.bots.find((b) => b.id === botId);
          if (botState) {
            spawnFloatingCombatText(
              text,
              botState.x * CELL + CELL / 2,
              botState.y * CELL + BOT_HP_BAR_Y + yOffset,
              style,
              driftX,
            );
          }
        };

        const playLevelUpSound = async () => {
          if (levelUpSoundDisabledRef.current) return;
          for (const path of LEVEL_UP_SOUND_CANDIDATES) {
            try {
              if (!levelUpSoundRef.current || levelUpSoundPathRef.current !== path) {
                const a = new Audio(path);
                a.preload = 'auto';
                a.volume = 0.085;
                a.playbackRate = 0.8;
                levelUpSoundRef.current = a;
                levelUpSoundPathRef.current = path;
              }
              const audio = levelUpSoundRef.current;
              if (!audio) continue;
              audio.currentTime = 0;
              await audio.play();
              return;
            } catch {
              // Try next candidate path.
            }
          }
          levelUpSoundDisabledRef.current = true;
        };

        const spawnLevelUpShine = (gx: number, gy: number, botId?: string) => {
          const cx = gx * CELL + CELL / 2;
          const cy = gy * CELL + CELL / 2;
          const followOffsetX = CELL / 2;
          const followOffsetY = CELL / 2 - BOT_SPRITE_SIZE * 0.28;
          const bodyTop = -BOT_SPRITE_SIZE * 0.5;
          const bodyBottom = BOT_FOOT_Y - CELL / 2 + BOT_SPRITE_SIZE * 0.28;

          state.particles.push(
            ...createParticles(particleLayer, cx, cy - BOT_SPRITE_SIZE * 0.28, 0xffffff, 16, 2.6, 32)
          );
          state.particles.push(
            ...createParticles(particleLayer, cx, cy, 0xfde68a, 16, 2.4, 30)
          );
          state.particles.push(
            ...createParticles(particleLayer, cx, cy + (BOT_FOOT_Y - CELL / 2) - CELL * 0.2, 0xfff7cc, 12, 1.9, 26)
          );

          const shineVfx = new Container();
          shineVfx.x = gx * CELL + followOffsetX;
          shineVfx.y = gy * CELL + followOffsetY;
          const shineGfx = new Graphics();

          // Beam starts at mid-body and lights the full body height.
          const beamTop = -CELL * 0.2;
          const beamHeight = (bodyBottom + CELL * 0.08) - beamTop;
          shineGfx.rect(-3, beamTop, 6, beamHeight);
          shineGfx.fill({ color: 0xffffff, alpha: 0.88 });
          shineGfx.rect(-10, beamTop + CELL * 0.08, 20, beamHeight - CELL * 0.16);
          shineGfx.fill({ color: 0xfde68a, alpha: 0.33 });

          // Lightning streaks from body-mid to random points over whole body area.
          for (let i = 0; i < 6; i++) {
            const sx = (Math.random() - 0.5) * CELL * 0.22;
            const sy = (Math.random() - 0.5) * CELL * 0.25;
            const ex = (Math.random() - 0.5) * CELL * 0.55;
            const ey = bodyTop + Math.random() * (bodyBottom - bodyTop);
            const mx = (Math.random() - 0.5) * CELL * 0.4;
            const my = (sy + ey) * 0.5 + (Math.random() - 0.5) * CELL * 0.22;
            shineGfx.moveTo(sx, sy);
            shineGfx.lineTo(mx, my);
            shineGfx.lineTo(ex, ey);
            shineGfx.stroke({ color: 0xffffff, width: 1.5, alpha: 0.9 });
            shineGfx.stroke({ color: 0xfff7cc, width: 2.6, alpha: 0.25 });
          }

          // Star-type twinkles over a wider area.
          for (let i = 0; i < 11; i++) {
            const sx = (Math.random() - 0.5) * CELL * 1.9;
            const sy = bodyTop - CELL * 0.2 + Math.random() * (bodyBottom - bodyTop + CELL * 0.6);
            const arm = CELL * (0.12 + Math.random() * 0.12);
            shineGfx.moveTo(sx - arm, sy);
            shineGfx.lineTo(sx + arm, sy);
            shineGfx.stroke({ color: 0xffffff, width: 1.6, alpha: 0.9 });
            shineGfx.moveTo(sx, sy - arm);
            shineGfx.lineTo(sx, sy + arm);
            shineGfx.stroke({ color: 0xfff7cc, width: 1.6, alpha: 0.85 });
            shineGfx.moveTo(sx - arm * 0.7, sy - arm * 0.7);
            shineGfx.lineTo(sx + arm * 0.7, sy + arm * 0.7);
            shineGfx.stroke({ color: 0xfff7cc, width: 1.1, alpha: 0.7 });
            shineGfx.moveTo(sx + arm * 0.7, sy - arm * 0.7);
            shineGfx.lineTo(sx - arm * 0.7, sy + arm * 0.7);
            shineGfx.stroke({ color: 0xfff7cc, width: 1.1, alpha: 0.7 });
          }

          shineVfx.addChild(shineGfx);
          particleLayer.addChild(shineVfx);
          state.blastMarks.push({
            x: cx,
            y: cy - BOT_SPRITE_SIZE * 0.28,
            gfx: shineVfx,
            life: 72,
            maxLife: 72,
            followBotId: botId,
            followOffsetX,
            followOffsetY,
          });

          void playLevelUpSound();

          state.shakeX = (Math.random() - 0.5) * 2;
          state.shakeY = (Math.random() - 0.5) * 2;
        };

        const levelUpShineTriggered = new Set<string>();

        if (relicGainQueue.size > 0) {
          for (const botId of relicGainQueue) {
            spawnFloatingTextForBot(botId, 'AETHER BOLT!', 'buff', -18, 0);
            spawnFloatingTextForBot(botId, 'RELIC FOUND', 'xp', -34, 0.2);

            const botEntry = state.botGfx.get(botId);
            const fallback = frame.bots.find((b) => b.id === botId);
            const px = botEntry
              ? (botEntry.container.x + CELL / 2)
              : (fallback ? fallback.x * CELL + CELL / 2 : null);
            const py = botEntry
              ? (botEntry.container.y + BOT_FOOT_Y - BOT_SPRITE_SIZE * 0.4)
              : (fallback ? fallback.y * CELL + BOT_FOOT_Y - BOT_SPRITE_SIZE * 0.4 : null);

            if (px != null && py != null) {
              state.particles.push(
                ...createParticles(particleLayer, px, py, 0x67e8f9, 20, 2.8, 34),
                ...createParticles(particleLayer, px, py, 0xfde68a, 12, 2.1, 28),
              );

              const relicPulse = new Graphics();
              relicPulse.circle(px, py, CELL * 0.7);
              relicPulse.stroke({ color: 0x67e8f9, width: 4, alpha: 0.72 });
              relicPulse.circle(px, py, CELL * 1.1);
              relicPulse.stroke({ color: 0xfde68a, width: 2, alpha: 0.55 });
              particleLayer.addChild(relicPulse);
              state.blastMarks.push({ x: px, y: py, gfx: relicPulse, life: 48, maxLife: 48 });
            }
          }
        }

        /* ── events → particles (capped to prevent unbounded growth) ── */
        /* ── ONE-TIME EVENT PROCESSING (prevents particle spam) ── */
        if (t > 0.5 && state.lastVfxFrame !== state.frameIndex) {
          state.lastVfxFrame = state.frameIndex;
          if (frame.events) {

            // Delegate all ability/spell visuals to the dedicated engine
            // Pass a proxy that always provides the current world-center position of the bot
            if (vfxEngine) vfxEngine.processEvents(frame.events, (botId: string) => {
              if (!state.botGfx.get(botId)) return undefined;
              return {
                get x() {
                  const current = state.botGfx.get(botId);
                  const container = (current as any)?.container;
                  return container ? (container.x + CELL / 2) : 0;
                },
                get y() {
                  const current = state.botGfx.get(botId);
                  const container = (current as any)?.container;
                  return container ? (container.y + CELL / 2) : 0;
                },
                get parent() {
                  const current = state.botGfx.get(botId);
                  const container = (current as any)?.container;
                  return container ? container.parent : null;
                }
              } as any;
            });

            // Handle UI/impact events directly in GameRenderer
            let lavaSoundPlayedThisFrame = false; // Track if we've played lava sound for this frame
            for (const evt of frame.events) {
              if (state.particles.length >= MAX_PARTICLES) break;

              if (evt.type === 'skill_buff' && evt.skillId === 'phase_shift' && typeof evt.bot === 'string') {
                const durationSec = typeof evt.duration === 'number' ? evt.duration : 4;
                state.phaseShiftVisualUntil.set(evt.bot, globalTime + durationSec);
              }

              if (evt.type === 'damage' && evt.pos) {
                if (typeof evt.target === 'string') flashBotHit(evt.target);
                if (typeof evt.amount === 'number') {
                  if (typeof evt.target === 'string') {
                    spawnFloatingTextForBot(evt.target, `-${Math.round(evt.amount)}`, 'damage');
                  } else {
                    spawnFloatingCombatText(
                      `-${Math.round(evt.amount)}`,
                      evt.pos[0] * CELL + CELL / 2,
                      evt.pos[1] * CELL + BOT_HP_BAR_Y,
                      'damage',
                    );
                  }
                  if (typeof evt.attacker === 'string') {
                    spawnFloatingTextForBot(evt.attacker, `+${Math.round(evt.amount)}`, 'skillDamage', -8, -0.4);
                  }
                }
                state.particles.push(
                  ...createParticles(particleLayer,
                    evt.pos[0] * CELL + CELL / 2,
                    evt.pos[1] * CELL + CELL / 2,
                    0xff4444, 6, 2, 20)
                );
                state.shakeX = (Math.random() - 0.5) * 3;
                state.shakeY = (Math.random() - 0.5) * 3;

                const damageAttacker = typeof evt.attacker === 'string' ? evt.attacker.toLowerCase() : '';
                const px = evt.pos[0];
                const py = evt.pos[1];
                // Use frame's lavaEventActive state for accurate sound triggers (fallback to prop)
                const frameLavaActive = (frame as any).lavaEventActive ?? lavaEventActive;
                const onLavaCheckerTile = frameLavaActive && (px + py) % 2 === 0 && px > 0 && py > 0 && px < GRID_W - 1 && py < GRID_H - 1;
                const cellKey = `${px},${py}`;
                const obstacleAtPos = frame.obstacles ? (frame.obstacles as Record<string, any>)[cellKey] : undefined;
                const onPitTile = obstacleAtPos?.type === 'pit';

                const isFloorLavaDamage = damageAttacker.includes('floor_is_lava') && onLavaCheckerTile;
                const isPitDamage = damageAttacker === 'pit' && onPitTile;
                // Only play lava sound once per frame, regardless of how many bots are taking lava damage
                if ((isFloorLavaDamage || isPitDamage) && !lavaSoundPlayedThisFrame) {
                  void playEventOneShot('lava_death');
                  lavaSoundPlayedThisFrame = true;
                }
              }
              if (evt.type === 'kill' && evt.pos) {
                state.particles.push(
                  ...createParticles(particleLayer,
                    evt.pos[0] * CELL + CELL / 2,
                    evt.pos[1] * CELL + CELL / 2,
                    0xffaa00, 16, 4, 40)
                );
                state.shakeX = (Math.random() - 0.5) * 6;
                state.shakeY = (Math.random() - 0.5) * 6;

                const killCause = typeof evt.killer === 'string' ? evt.killer.toLowerCase() : '';
                if (
                  killCause.includes('floor_is_lava') ||
                  killCause.includes('pit') ||
                  killCause.includes('pushed into pit')
                ) {
                  stopLavaSoundNow();
                }
              }
              if (evt.type === 'item_collect' && evt.pos) {
                const c = ITEM_COLORS[evt.itemType] ?? 0xffffff;
                if (typeof evt.bot === 'string') {
                  if (evt.itemType === 'health') spawnFloatingTextForBot(evt.bot, '+HP', 'heal');
                  else if (evt.itemType === 'shield') spawnFloatingTextForBot(evt.bot, '+SHD', 'shield');
                  else if (evt.itemType === 'damage') spawnFloatingTextForBot(evt.bot, '+DMG', 'buff');
                  else if (evt.itemType === 'speed') spawnFloatingTextForBot(evt.bot, '+SPD', 'buff');
                  else if (evt.itemType === 'magnet') spawnFloatingTextForBot(evt.bot, '+MAG', 'buff');
                  else if (evt.itemType === 'exp_bottle') spawnFloatingTextForBot(evt.bot, 'XP x2', 'xp');
                  else if (evt.itemType === 'treasure') spawnFloatingTextForBot(evt.bot, 'TREASURE!', 'heal');
                  else if (evt.itemType === 'chest') {
                    const chestBot = frame.bots.find((b) => b.id === evt.bot);
                    if (chestBot?.hasAetherRelic) {
                      spawnFloatingTextForBot(evt.bot, 'AETHER RELIC!', 'buff', -8);
                    } else {
                      spawnFloatingTextForBot(evt.bot, 'CHEST OPENED', 'xp', -8);
                    }
                  } else if (evt.itemType === 'chest_empty') {
                    spawnFloatingTextForBot(evt.bot, 'EMPTY CHEST', 'damage', -8);
                  }
                }
                state.particles.push(
                  ...createParticles(particleLayer,
                    evt.pos[0] * CELL + CELL / 2,
                    evt.pos[1] * CELL + CELL / 2,
                    c, 8, 1.5, 25)
                );
              }
              if (evt.type === 'treasure_collect' && evt.pos) {
                state.particles.push(
                  ...createParticles(particleLayer,
                    evt.pos[0] * CELL + CELL / 2,
                    evt.pos[1] * CELL + CELL / 2,
                    0xfbbf24, 14, 3, 35)
                );
              }
              if (evt.type === 'level_up' && evt.pos) {
                spawnLevelUpShine(evt.pos[0], evt.pos[1], typeof evt.bot === 'string' ? evt.bot : undefined);
                if (typeof evt.bot === 'string') levelUpShineTriggered.add(evt.bot);
              }
              if (evt.type === 'creeper_explode' && evt.pos) {
                void playEventOneShot('creeper_death');
                const bx = evt.pos[0] * CELL + CELL / 2;
                const by = evt.pos[1] * CELL + CELL / 2;
                state.particles.push(...createParticles(particleLayer, bx, by, 0xff4444, 20, 5, 50));
                state.particles.push(...createParticles(particleLayer, bx, by, 0xffaa00, 12, 3, 35));
                state.shakeX = (Math.random() - 0.5) * 8;
                state.shakeY = (Math.random() - 0.5) * 8;
                const blastGfx = new Graphics();
                blastGfx.circle(bx, by, CELL * 1.5).fill({ color: 0xff4400, alpha: 0.4 });
                blastGfx.circle(bx, by, CELL).fill({ color: 0xff6600, alpha: 0.5 });
                blastGfx.circle(bx, by, CELL * 0.5).fill({ color: 0xffaa00, alpha: 0.6 });
                for (let r = 0; r < 8; r++) {
                  const a = (r / 8) * Math.PI * 2;
                  const len = CELL * (0.6 + Math.random() * 0.4);
                  blastGfx.moveTo(bx, by).lineTo(bx + Math.cos(a) * len, by + Math.sin(a) * len).stroke({ color: 0xff8800, width: 2, alpha: 0.6 });
                }
                particleLayer.addChild(blastGfx);
                state.blastMarks.push({ x: bx, y: by, gfx: blastGfx, life: 90, maxLife: 90 });
              }
              if (evt.type === 'creeper_killed' && evt.pos) {
                const kx = evt.pos[0] * CELL + CELL / 2;
                const ky = evt.pos[1] * CELL + CELL / 2;
                state.particles.push(...createParticles(particleLayer, kx, ky, 0xff2222, 12, 3, 30));
                const deathGfx = new Graphics();
                deathGfx.circle(kx, ky, CELL * 0.5).fill({ color: 0xff0000, alpha: 0.5 });
                particleLayer.addChild(deathGfx);
                state.blastMarks.push({ x: kx, y: ky, gfx: deathGfx, life: 40, maxLife: 40 });
              }

              // Residual skill events that aren't strictly main abilities
              if (evt.type === 'skill_unlock' && evt.pos) {
                const ux = evt.pos[0] * CELL + CELL / 2;
                const uy = evt.pos[1] * CELL + CELL / 2;
                state.particles.push(...createParticles(particleLayer, ux, uy, 0x67E8F9, 10, 3, 30));
                state.particles.push(...createParticles(particleLayer, ux, uy, 0xFDE68A, 6, 2, 25));
              }
              if (evt.type === 'skill_damage' && evt.pos) {
                if (typeof evt.target === 'string') flashBotHit(evt.target);
                if (typeof evt.amount === 'number') {
                  if (typeof evt.target === 'string') {
                    spawnFloatingTextForBot(evt.target, `-${Math.round(evt.amount)}`, 'skillDamage');
                  } else {
                    spawnFloatingCombatText(
                      `-${Math.round(evt.amount)}`,
                      evt.pos[0] * CELL + CELL / 2,
                      evt.pos[1] * CELL + BOT_HP_BAR_Y,
                      'skillDamage',
                    );
                  }
                  if (typeof evt.attacker === 'string') {
                    spawnFloatingTextForBot(evt.attacker, `+${Math.round(evt.amount)}`, 'buff', -8, 0.35);
                  }
                }
                const dx = evt.pos[0] * CELL + CELL / 2;
                const dy = evt.pos[1] * CELL + CELL / 2;
                state.particles.push(...createParticles(particleLayer, dx, dy, 0xFF6B35, 6, 2, 20));
                state.shakeX = (Math.random() - 0.5) * 2;
                state.shakeY = (Math.random() - 0.5) * 2;
              }

              if (evt.type === 'zone_damage' && typeof evt.bot === 'string' && typeof evt.amount === 'number') {
                spawnFloatingTextForBot(evt.bot, `-${Math.round(evt.amount)}`, 'damage');
              }

              if (evt.type === 'pulse_damage' && typeof evt.bot === 'string' && typeof evt.amount === 'number') {
                spawnFloatingTextForBot(evt.bot, `-${Math.round(evt.amount)}`, 'skillDamage');
              }

              if (evt.type === 'xp_gain' && typeof evt.bot === 'string') {
                if (typeof evt.amount === 'number' && evt.amount > 0) {
                  spawnFloatingTextForBot(evt.bot, `+${Math.round(evt.amount)} XP`, 'xp', -12);
                } else if (evt.source === 'exp_bottle_buff') {
                  spawnFloatingTextForBot(evt.bot, 'XP x2 BUFF', 'xp', -12);
                }
              }

              if (evt.type === 'treasure_collect' && typeof evt.bot === 'string' && typeof evt.xp === 'number' && evt.xp > 0) {
                spawnFloatingTextForBot(evt.bot, `+${Math.round(evt.xp)} XP`, 'xp', -16);
              }

              if (evt.type === 'no_damage_speed_buff_gained' && evt.pos) {
                if (typeof evt.bot === 'string') spawnFloatingTextForBot(evt.bot, 'SPEED UP', 'buff', -4);
                const centerX = evt.pos[0] * CELL + CELL / 2;
                const centerY = evt.pos[1] * CELL + BOT_FOOT_Y - BOT_SPRITE_SIZE * 0.42;
                state.particles.push(
                  ...createUpwardAuraParticles(particleLayer, centerX, centerY, 0xff3b30, 20, 3.0, 26)
                );
                state.particles.push(
                  ...createUpwardAuraParticles(particleLayer, centerX, centerY - 4, 0xffe9a6, 12, 1.9, 22)
                );
              }

              routeAbilitySoundEvent(evt);
            }
          }

          if (vfxEngine) {
            vfxEngine.syncNoise(frame.noiseBeacons ?? []);
          }
        }

        // Safety trigger: still play shine if a frame contains a level jump but no level_up event.
        for (const bot of frame.bots) {
          if (!bot.alive) continue;
          const currentLevel = bot.level ?? 1;
          const prevLevel = state.lastBotLevel.get(bot.id) ?? currentLevel;
          if (currentLevel > prevLevel && !levelUpShineTriggered.has(bot.id)) {
            spawnLevelUpShine(bot.x, bot.y, bot.id);
          }
          state.lastBotLevel.set(bot.id, currentLevel);
        }

        // Detect bot deaths and bot-vs-bot damage from events
        if (t > 0.5 && state.lastVfxFrame === state.frameIndex) {
          // Play damage sound when a bot pushes/hits another bot
          if (frame.events) {
            for (const evt of frame.events) {
              // Play damage sound on push events (bot hitting bot) or damage from bot
              if (evt.type === 'push' && typeof evt.pusher === 'string' && typeof evt.target === 'string') {
                void playEventOneShot('bot_damage');
              } else if (evt.type === 'damage' && typeof evt.target === 'string' && typeof evt.attacker === 'string') {
                // Check if attacker is a bot (not environment/enemy)
                const attackerIsBot = frame.bots.some(b => b.id === evt.attacker);
                if (attackerIsBot) {
                  void playEventOneShot('bot_damage');
                }
              }
            }
          }

          // Detect bot deaths by comparing with previous frame
          if (prevFrame) {
            for (const bot of frame.bots) {
              const prevBot = prevFrame.bots.find(b => b.id === bot.id);
              if (prevBot && prevBot.alive && !bot.alive) {
                void playEventOneShot('bot_death');
              }
            }
          }
        }
      };

      /* ── ticker ── */
      app.ticker.add((ticker) => {
        if (destroyed) return;
        globalTime += ticker.deltaMS * 0.001;

        // Ambient mote animation
        for (const m of ambientMotes) {
          m.x += m.vx;
          m.y += m.vy;
          // Gentle sine drift
          m.gfx.x = m.x + Math.sin(globalTime * 0.7 + m.phase) * 3;
          m.gfx.y = m.y + Math.cos(globalTime * 0.5 + m.phase) * 2;
          m.gfx.alpha = 0.12 + Math.sin(globalTime * 1.2 + m.phase) * 0.06;
          // Wrap around
          if (m.x < -10) m.x = GRID_W * CELL + 10;
          if (m.x > GRID_W * CELL + 10) m.x = -10;
          if (m.y < -10) m.y = GRID_H * CELL + 10;
          if (m.y > GRID_H * CELL + 10) m.y = -10;
        }

        // Screen shake decay
        state.shakeX *= 0.85;
        state.shakeY *= 0.85;
        if (Math.abs(state.shakeX) < 0.1) state.shakeX = 0;
        if (Math.abs(state.shakeY) < 0.1) state.shakeY = 0;

        // Blast marks (explosion visuals that fade over time)
        for (let i = state.blastMarks.length - 1; i >= 0; i--) {
          const bm = state.blastMarks[i];
          if (bm.followBotId) {
            const dp = state.botDisplayPos.get(bm.followBotId);
            if (dp) {
              bm.gfx.x = dp.x + (bm.followOffsetX ?? 0);
              bm.gfx.y = dp.y + (bm.followOffsetY ?? 0);
            }
          }
          bm.life--;
          bm.gfx.alpha = Math.max(0, bm.life / bm.maxLife);
          if (bm.life <= 0) {
            particleLayer.removeChild(bm.gfx);
            bm.gfx.destroy();
            state.blastMarks.splice(i, 1);
          }
        }

        // Particles
        for (let i = state.particles.length - 1; i >= 0; i--) {
          const p = state.particles[i];
          p.x += p.vx;
          p.y += p.vy;
          p.vy += 0.1;
          p.life--;
          p.gfx.x = p.x;
          p.gfx.y = p.y;
          p.gfx.alpha = p.life / p.maxLife;
          p.gfx.scale.set(p.life / p.maxLife);
          if (p.life <= 0) {
            particleLayer.removeChild(p.gfx);
            p.gfx.destroy();
            state.particles.splice(i, 1);
          }
        }

        // Floating combat text
        for (let i = state.floatingCombatTexts.length - 1; i >= 0; i--) {
          const ft = state.floatingCombatTexts[i];
          ft.x += ft.vx;
          ft.y += ft.vy;
          ft.vy += 0.03;
          ft.life--;
          ft.gfx.x = ft.x;
          ft.gfx.y = ft.y;
          const lifeRatio = Math.max(0, ft.life / ft.maxLife);
          ft.gfx.alpha = lifeRatio;
          const scale = 0.8 + (1 - lifeRatio) * 0.4;
          ft.gfx.scale.set(scale);
          if (ft.life <= 0) {
            combatTextLayer.removeChild(ft.gfx);
            ft.gfx.destroy();
            state.floatingCombatTexts.splice(i, 1);
          }
        }

        // Advance VFX Engine
        if (vfxEngine) vfxEngine.update(ticker.deltaMS / 1000);

        const liveEventFrame = framesRef.current[state.frameIndex];
        const currentTurn = liveEventFrame?.turn ?? 0;
        const liveEventWindowOpen =
          currentTurn >= liveEventStartTurn &&
          (liveEventEndTurn == null || currentTurn <= liveEventEndTurn);
        // Use frame's lavaEventActive state if available (accurate to game state), fallback to prop
        const frameLavaActive = (liveEventFrame as any)?.lavaEventActive ?? lavaEventActive;
        const lavaEnabledNow = (frameLavaActive || (lavaEventActive && liveEventWindowOpen));
        const tntEnabledNow = tntEventActive && liveEventWindowOpen;

        /* ── Live Event: Floor is Lava ── */
        if (lavaEnabledNow && !lavaEventRendered) {
          lavaEventRendered = true;
          destroyContainerChildren(lavaEventLayer);
          const lavaTex = getTexture('lava');
          const currentFrame = framesRef.current[state.frameIndex];
          const wallSetLocal = new Set<string>();
          if (currentFrame?.walls) {
            for (const [wx, wy] of currentFrame.walls) wallSetLocal.add(`${wx},${wy}`);
          }
          for (let x = 0; x < GRID_W; x++) { wallSetLocal.add(`${x},0`); wallSetLocal.add(`${x},${GRID_H - 1}`); }
          for (let y = 0; y < GRID_H; y++) { wallSetLocal.add(`0,${y}`); wallSetLocal.add(`${GRID_W - 1},${y}`); }

          for (let gx = 1; gx < GRID_W - 1; gx++) {
            for (let gy = 1; gy < GRID_H - 1; gy++) {
              // Checkerboard: place lava on cells where (x+y) is even
              if ((gx + gy) % 2 !== 0) continue;
              const cellKey = `${gx},${gy}`;
              if (wallSetLocal.has(cellKey)) continue;
              if (currentFrame?.obstacles && (currentFrame.obstacles as Record<string, any>)[cellKey]) continue;

              if (lavaTex) {
                const sp = new Sprite(lavaTex);
                sp.x = gx * CELL;
                sp.y = gy * CELL;
                sp.width = CELL;
                sp.height = CELL;
                // Same appearance as pit obstacles - no transparency
                lavaEventLayer.addChild(sp);
              } else {
                const g = new Graphics();
                g.rect(gx * CELL, gy * CELL, CELL, CELL);
                g.fill(0xcc4400);
                lavaEventLayer.addChild(g);
              }
            }
          }
        } else if (!lavaEnabledNow && lavaEventRendered) {
          lavaEventRendered = false;
          destroyContainerChildren(lavaEventLayer);
        }

        // Lava damage: if active, damage bots standing on lava cells (every 15 ticks)
        if (lavaEnabledNow && state.frameIndex % 15 === 0) {
          const currentFrame = framesRef.current[state.frameIndex];
          if (currentFrame?.bots) {
            for (const bot of currentFrame.bots) {
              if (!bot.alive) continue;
              if ((bot.x + bot.y) % 2 === 0 && bot.x > 0 && bot.y > 0 && bot.x < GRID_W - 1 && bot.y < GRID_H - 1) {
                // Visual: flash bot red and create lava particles
                const botEntry = state.botGfx.get(bot.id);
                if (botEntry) {
                  botEntry.sprite.tint = 0xff4444;
                  setTimeout(() => {
                    const latest = state.botGfx.get(bot.id);
                    if (latest) latest.sprite.tint = 0xffffff;
                  }, 200);
                }
                const bx = bot.x * CELL + CELL / 2;
                const by = bot.y * CELL + CELL / 2;
                if (state.particles.length < MAX_PARTICLES) {
                  state.particles.push(
                    ...createParticles(particleLayer, bx, by, 0xff4400, 4, 1.5, 15)
                  );
                }
              }
            }
          }
        }

        /* ── Live Event: TNT Rain ── */
        if (tntEnabledNow && !tntEventRendered) {
          tntEventRendered = true;
          // Spawn initial TNT blocks
          const currentFrame = framesRef.current[state.frameIndex];
          const wallSetLocal = new Set<string>();
          if (currentFrame?.walls) {
            for (const [wx, wy] of currentFrame.walls) wallSetLocal.add(`${wx},${wy}`);
          }
          for (let x = 0; x < GRID_W; x++) { wallSetLocal.add(`${x},0`); wallSetLocal.add(`${x},${GRID_H - 1}`); }
          for (let y = 0; y < GRID_H; y++) { wallSetLocal.add(`0,${y}`); wallSetLocal.add(`${GRID_W - 1},${y}`); }

          const tntCount = 35;
          const aliveBotsAtSpawn = currentFrame?.bots?.filter((b) => b.alive) ?? [];
          
          // Track blessed TNT positions for spawn
          const spawnedPositions: { x: number; y: number }[] = [];
          
          // First pass: spawn all TNTs and collect positions
          for (let i = 0; i < tntCount; i++) {
            let tx: number, ty: number, attempts = 0;
            do {
              tx = 2 + Math.floor(Math.random() * (GRID_W - 4));
              ty = 2 + Math.floor(Math.random() * (GRID_H - 4));
              attempts++;
            } while (
              (
                wallSetLocal.has(`${tx},${ty}`) ||
                aliveBotsAtSpawn.some((b) => b.x === tx && b.y === ty) ||
                aliveBotsAtSpawn.some((b) => Math.abs(b.x - tx) + Math.abs(b.y - ty) <= TNT_PLAYER_SAFE_RADIUS) ||
                spawnedPositions.some(p => p.x === tx && p.y === ty)
              ) &&
              attempts < 80
            );
            
            spawnedPositions.push({ x: tx, y: ty });
          }
          
          // Select 2 blessed TNT indices with minimum spacing
          const blessedIndices: number[] = [];
          const shuffled = [...spawnedPositions.keys()].sort(() => Math.random() - 0.5);
          
          for (const idx of shuffled) {
            if (blessedIndices.length >= BLESSED_TNT_COUNT) break;
            const pos = spawnedPositions[idx];
            // Check spacing from already selected blessed TNTs
            const tooClose = blessedIndices.some(bi => {
              const blessedPos = spawnedPositions[bi];
              return Math.abs(pos.x - blessedPos.x) + Math.abs(pos.y - blessedPos.y) < BLESSED_TNT_MIN_SPACING;
            });
            if (!tooClose) {
              blessedIndices.push(idx);
            }
          }
          
          // Create TNT blocks with blessed flag
          for (let i = 0; i < spawnedPositions.length; i++) {
            const { x: tx, y: ty } = spawnedPositions[i];
            const isBlessed = blessedIndices.includes(i);

            const tntContainer = new Container();
            // Center pivot for clean scaling
            tntContainer.x = tx * CELL + CELL / 2;
            tntContainer.y = ty * CELL + CELL / 2;
            tntContainer.pivot.set(CELL / 2, CELL / 2);

            if (tntTexture) {
              const sp = new Sprite(tntTexture);
              sp.width = CELL;
              sp.height = CELL;
              sp.texture.source.scaleMode = 'nearest';
              // Apply blue tint for blessed TNTs
              if (isBlessed) {
                sp.tint = 0x66aaff;  // Blue tint for blessed TNT
              }
              tntContainer.addChild(sp);
            } else {
              // Fallback: draw a block with TNT label
              const g = new Graphics();
              g.rect(0, 0, CELL, CELL);
              g.fill(isBlessed ? 0x2266cc : 0xcc2222);  // Blue for blessed, red for regular
              g.rect(4, CELL * 0.3, CELL - 8, CELL * 0.4);
              g.fill(0xffffff);
              tntContainer.addChild(g);
              const label = new Text({
                text: 'TNT',
                style: new TextStyle({
                  fontSize: 10, fill: isBlessed ? 0x2266cc : 0xcc2222, fontWeight: 'bold', fontFamily: 'monospace',
                })
              });
              label.anchor.set(0.5, 0.5);
              label.x = CELL / 2;
              label.y = CELL / 2;
              tntContainer.addChild(label);
            }

            // White overlay for classic Minecraft TNT flashing
            const flashOverlay = new Graphics();
            flashOverlay.rect(0, 0, CELL, CELL);
            flashOverlay.fill({ color: 0xffffff, alpha: 1 });
            flashOverlay.alpha = 0; // hide initially
            tntContainer.addChild(flashOverlay);

            tntEventLayer.addChild(tntContainer);
            tntBlocks.push({ x: tx, y: ty, gfx: tntContainer, overlay: flashOverlay, fuse: TNT_FUSE_TICKS, alive: true, triggerSoundPlayed: false, isBlessed });
          }
        } else if (!tntEnabledNow && tntEventRendered) {
          tntEventRendered = false;
          destroyContainerChildren(tntEventLayer);
          tntBlocks.length = 0;
        }

        // TNT proximity check and explosion logic
        if (tntEnabledNow) {
          const currentFrame = framesRef.current[state.frameIndex];
          const aliveBots = currentFrame?.bots?.filter(b => b.alive) ?? [];

          // Decrement TNT immunity timers for each bot (per-bot countdown using persistent map)
          for (const [botId, timer] of botTntImmunity) {
            const newTimer = timer - 1;
            if (newTimer <= 0) {
              botTntImmunity.delete(botId);  // Immunity expired
            } else {
              botTntImmunity.set(botId, newTimer);
            }
          }

          for (let i = tntBlocks.length - 1; i >= 0; i--) {
            const tnt = tntBlocks[i];
            if (!tnt.alive) continue;

            // Check if any bot is nearby
            let botNear = false;
            for (const bot of aliveBots) {
              const d = Math.abs(bot.x - tnt.x) + Math.abs(bot.y - tnt.y);
              if (d <= TNT_PROXIMITY) {
                botNear = true;
                break;
              }
            }

            if (botNear) {
              // Play trigger sound when TNT first starts flickering
              if (!tnt.triggerSoundPlayed) {
                tnt.triggerSoundPlayed = true;
                void playEventOneShot('tnt_trigger');
              }
              
              tnt.fuse--;
              
              // Escalating flash and scale as fuse runs out
              const fuseProgress = 1 - (tnt.fuse / TNT_FUSE_TICKS); // 0.0 to 1.0
              
              // Flash rate gets faster as it approaches explosion
              const flashSpeed = 8 + (fuseProgress * 25);
              
              // Sharp on/off white overlay for classic TNT flicker
              const flashVal = Math.sin(globalTime * flashSpeed);
              tnt.overlay.alpha = flashVal > 0 ? 0.75 : 0;
              
              // Scale pushes outward more as it gets closer to zero
              const pulseScale = 1.0 + Math.max(0, flashVal) * (0.1 + fuseProgress * 0.25);
              tnt.gfx.scale.set(pulseScale, pulseScale);

              if (tnt.fuse <= 0) {
                // EXPLODE!
                tnt.alive = false;
                void playEventOneShot('tnt_explosion');
                const bx = tnt.x * CELL + CELL / 2;
                const by = tnt.y * CELL + CELL / 2;

                // Explosion particles
                if (state.particles.length < MAX_PARTICLES) {
                  state.particles.push(...createParticles(particleLayer, bx, by, 0xff4444, 20, 5, 45));
                  state.particles.push(...createParticles(particleLayer, bx, by, 0xffaa00, 14, 3.5, 35));
                  state.particles.push(...createParticles(particleLayer, bx, by, 0xffffff, 8, 2, 25));
                }

                // Screen shake
                state.shakeX = (Math.random() - 0.5) * 10;
                state.shakeY = (Math.random() - 0.5) * 10;

                // Explosion blast mark
                const blastGfx = new Graphics();
                blastGfx.circle(bx, by, CELL * 2).fill({ color: 0xff4400, alpha: 0.45 });
                blastGfx.circle(bx, by, CELL * 1.3).fill({ color: 0xff6600, alpha: 0.55 });
                blastGfx.circle(bx, by, CELL * 0.6).fill({ color: 0xffcc00, alpha: 0.7 });
                // Explosion rays
                for (let r = 0; r < 10; r++) {
                  const a = (r / 10) * Math.PI * 2;
                  const len = CELL * (0.8 + Math.random() * 0.6);
                  blastGfx.moveTo(bx, by).lineTo(bx + Math.cos(a) * len, by + Math.sin(a) * len)
                    .stroke({ color: 0xff8800, width: 2.5, alpha: 0.65 });
                }
                particleLayer.addChild(blastGfx);
                state.blastMarks.push({ x: bx, y: by, gfx: blastGfx, life: 80, maxLife: 80 });

                // Visual feedback for nearby bots (no damage - game engine handles that)
                for (const bot of aliveBots) {
                  const d = Math.abs(bot.x - tnt.x) + Math.abs(bot.y - tnt.y);
                  if (d <= TNT_EXPLOSION_RADIUS) {
                    // Check if bot has immunity from persistent map
                    const hasImmunity = botTntImmunity.has(bot.id) && botTntImmunity.get(bot.id)! > 0;
                    
                    // Show visual feedback only
                    const botEntry = state.botGfx.get(bot.id);
                    if (botEntry) {
                      botEntry.sprite.tint = hasImmunity ? 0x66aaff : 0xff4444;
                      setTimeout(() => {
                        const latest = state.botGfx.get(bot.id);
                        if (latest) latest.sprite.tint = 0xffffff;
                      }, 200);
                    }
                    
                    // Track blessed TNT hits for immunity (visual only - game engine handles actual buff)
                    if (tnt.isBlessed && !hasImmunity) {
                      botTntImmunity.set(bot.id, TNT_IMMUNITY_DURATION);
                    }
                  }
                }

                // Track if this was a blessed TNT before removing
                const wasBlessed = tnt.isBlessed;

                // Remove TNT visual
                tntEventLayer.removeChild(tnt.gfx);
                tnt.gfx.destroy();
                tntBlocks.splice(i, 1);

                // Respawn a new TNT after explosion (preserve blessed status)
                setTimeout(() => {
                  if (!tntEnabledNow) return;
                  const wallSetLocal = new Set<string>();
                  const frame = framesRef.current[state.frameIndex];
                  const aliveBotsAtRespawn = frame?.bots?.filter((b) => b.alive) ?? [];
                  if (frame?.walls) {
                    for (const [wx, wy] of frame.walls) wallSetLocal.add(`${wx},${wy}`);
                  }
                  let nx: number, ny: number, attempts = 0;
                  do {
                    nx = 2 + Math.floor(Math.random() * (GRID_W - 4));
                    ny = 2 + Math.floor(Math.random() * (GRID_H - 4));
                    attempts++;
                  } while (
                    (
                      wallSetLocal.has(`${nx},${ny}`) ||
                      aliveBotsAtRespawn.some((b) => b.x === nx && b.y === ny) ||
                      aliveBotsAtRespawn.some((b) => Math.abs(b.x - nx) + Math.abs(b.y - ny) <= TNT_PLAYER_SAFE_RADIUS)
                    ) &&
                    attempts < 80
                  );

                  const tntC = new Container();
                  // Center pivot
                  tntC.x = nx * CELL + CELL / 2;
                  tntC.y = ny * CELL + CELL / 2;
                  tntC.pivot.set(CELL / 2, CELL / 2);

                  if (tntTexture) {
                    const sp = new Sprite(tntTexture);
                    sp.width = CELL;
                    sp.height = CELL;
                    sp.texture.source.scaleMode = 'nearest';
                    // Apply blue tint for blessed TNTs
                    if (wasBlessed) {
                      sp.tint = 0x66aaff;
                    }
                    tntC.addChild(sp);
                  } else {
                    const g = new Graphics();
                    g.rect(0, 0, CELL, CELL);
                    g.fill(wasBlessed ? 0x2266cc : 0xcc2222);
                    tntC.addChild(g);
                  }

                  const flashOverlay = new Graphics();
                  flashOverlay.rect(0, 0, CELL, CELL);
                  flashOverlay.fill({ color: 0xffffff, alpha: 1 });
                  flashOverlay.alpha = 0;
                  tntC.addChild(flashOverlay);

                  tntEventLayer.addChild(tntC);
                  tntBlocks.push({ x: nx, y: ny, gfx: tntC, overlay: flashOverlay, fuse: TNT_FUSE_TICKS, alive: true, triggerSoundPlayed: false, isBlessed: wasBlessed });
                }, 2000 + Math.random() * 3000);
              }
            } else {
              // Reset fuse & appearance when no bot nearby
              tnt.fuse = TNT_FUSE_TICKS;
              tnt.triggerSoundPlayed = false;  // Reset so sound plays again next time
              tnt.gfx.alpha = 1;
              tnt.gfx.scale.set(1, 1);
              if (tnt.overlay) tnt.overlay.alpha = 0;
            }
          }
        }

        const dtMS = ticker.deltaMS;

        // ── live mode (real-time trainer) ──
        if (live && framesRef.current.length > 0) {
          const lastIdx = framesRef.current.length - 1;
          if (state.frameIndex !== lastIdx) {
            state.frameIndex = lastIdx;
            setFrameIndex(lastIdx);
          }
          updateTempestLoopPlayback(true, dtMS);
          renderFrame(framesRef.current[state.frameIndex], state.frameIndex > 0 ? framesRef.current[state.frameIndex - 1] : null, 1, dtMS);
          return;
        }

        // ── standard playback mode ──
        if (!state.playing) {
          updateTempestLoopPlayback(false, dtMS);
          const f = framesRef.current[state.frameIndex];
          const p = state.frameIndex > 0 ? framesRef.current[state.frameIndex - 1] : null;
          renderFrame(f, p, 1, dtMS);
          return;
        }

        state.elapsed += dtMS * state.speed;
        // Carry over excess time instead of discarding it (avoids micro-stutters)
        while (state.elapsed >= SPEED_MS) {
          state.elapsed -= SPEED_MS;
          if (state.frameIndex < framesRef.current.length - 1) {
            state.frameIndex++;
            setFrameIndex(state.frameIndex);
          } else {
            state.playing = false;
            setPlaying(false);
            if (playgroundBgMusicRef.current) playgroundBgMusicRef.current.pause();
            state.elapsed = SPEED_MS; // clamp so t=1
            if (onComplete) onComplete();
            break;
          }
        }

        const t = Math.min(1, state.elapsed / SPEED_MS);
        const f = framesRef.current[state.frameIndex];
        const p = state.frameIndex > 0 ? framesRef.current[state.frameIndex - 1] : null;
        updateTempestLoopPlayback(true, dtMS);
        renderFrame(f, p, t, dtMS);
      });
    };

    setup();

    return () => {
      destroyed = true;
      worldRef.current = null;
      if (appRef.current) {
        appRef.current.destroy(true);
        appRef.current = null;
      }
      stopAbilityLoopSounds();
      for (const intervalId of abilitySoundIntervalsRef.current) clearInterval(intervalId);
      abilitySoundIntervalsRef.current.clear();
      for (const timeoutId of abilitySoundTimeoutsRef.current) clearTimeout(timeoutId);
      abilitySoundTimeoutsRef.current.clear();
      for (const timedAudio of activeTimedAbilitySoundsRef.current) {
        timedAudio.pause();
        timedAudio.currentTime = 0;
      }
      activeTimedAbilitySoundsRef.current.clear();
      for (const audio of abilitySoundCacheRef.current.values()) {
        audio.pause();
        audio.currentTime = 0;
      }
      abilitySoundCacheRef.current.clear();
      abilitySoundCooldownRef.current.clear();
      for (const audio of eventSoundCacheRef.current.values()) {
        audio.pause();
        audio.currentTime = 0;
      }
      eventSoundCacheRef.current.clear();
      eventSoundPathRef.current.clear();
      eventSoundCooldownRef.current.clear();
      if (playgroundBgMusicRef.current) {
        playgroundBgMusicRef.current.pause();
        playgroundBgMusicRef.current.currentTime = 0;
      }
      playgroundBgMusicRef.current = null;
      playgroundBgMusicPathRef.current = '';
      for (const timer of stateRef.current.deathCleanupTimers.values()) clearTimeout(timer);
      for (const timer of stateRef.current.hitFlashTimers.values()) clearTimeout(timer);
      stateRef.current.deathCleanupTimers.clear();
      stateRef.current.hitFlashTimers.clear();
      stateRef.current.botGfx.clear();
      stateRef.current.botDisplayPos.clear();
      stateRef.current.botFacing.clear();
      stateRef.current.lastBotLevel.clear();
      stateRef.current.particles = [];
      stateRef.current.floatingCombatTexts = [];
      stateRef.current.blastMarks = [];
      stateRef.current.lastStaticFrame = -1;
      stateRef.current.lastVfxFrame = -1;
      if (vfxEngine) vfxEngine.destroy();
    };
  }, [theme, lavaEventActive, tntEventActive, playEventOneShot, routeAbilitySoundEvent, stopAbilityLoopSounds, stopLavaSoundNow, updateTempestLoopPlayback]); // Only recreate Pixi app if theme changes or on mount. frames are tracked via Ref.

  useEffect(() => {
    applyCameraTransform();
  }, [applyCameraTransform]);

  useEffect(() => {
    if (!enableManualCamera || !isFullscreen) return;
    const onMouseUp = () => endCameraDrag();
    window.addEventListener('mouseup', onMouseUp);
    return () => window.removeEventListener('mouseup', onMouseUp);
  }, [enableManualCamera, endCameraDrag, isFullscreen]);

  /* ── sync state refs ── */
  useEffect(() => { stateRef.current.playing = playing; }, [playing]);
  useEffect(() => { stateRef.current.speed = speed; }, [speed]);
  useEffect(() => { if (onFrameChange) onFrameChange(frameIndex); }, [frameIndex, onFrameChange]);

  /* ── playback controls ── */
  const togglePlay = () => {
    if (stateRef.current.frameIndex >= frames.length - 1) {
      stateRef.current.frameIndex = 0;
      stateRef.current.elapsed = 0;
      stateRef.current.botDisplayPos.clear();
      stateRef.current.botFacing.clear();
      stateRef.current.lastStaticFrame = -1;
      stateRef.current.playing = true;
      setFrameIndex(0);
      setMatchSeconds(0);
      setPlaying(true);
      seekPlaygroundBgToStart();
      void startPlaygroundBgMusic();
    } else {
      const nextPlaying = !stateRef.current.playing;
      stateRef.current.playing = nextPlaying;
      if (!nextPlaying) {
        pausePlaygroundBgMusic();
      } else {
        alignPlaygroundBgToFrame(stateRef.current.frameIndex, stateRef.current.elapsed / SPEED_MS);
        void startPlaygroundBgMusic();
      }
      setPlaying(nextPlaying);
    }
  };

  const stepFrame = (delta: number) => {
    pausePlaygroundBgMusic();
    stateRef.current.playing = false;
    setPlaying(false);
    const next = Math.max(0, Math.min(frames.length - 1, stateRef.current.frameIndex + delta));
    stateRef.current.frameIndex = next;
    stateRef.current.elapsed = SPEED_MS;
    stateRef.current.lastStaticFrame = -1;
    setFrameIndex(next);
    alignPlaygroundBgToFrame(next, 1);
  };

  const restart = () => {
    stateRef.current.frameIndex = 0;
    stateRef.current.elapsed = 0;
    stateRef.current.botDisplayPos.clear();
    stateRef.current.botFacing.clear();
    stateRef.current.lastStaticFrame = -1;
    stateRef.current.playing = true;
    setFrameIndex(0);
    setMatchSeconds(0);
    setPlaying(true);
    seekPlaygroundBgToStart();
    void startPlaygroundBgMusic();
  };

  const cycleSpeed = () => {
    const speeds = [0.5, 1, 2, 4];
    const idx = speeds.indexOf(speed);
    setSpeed(speeds[(idx + 1) % speeds.length]);
  };

  // Handle Escape key to exit fullscreen
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) setIsFullscreen(false);
      if (e.key === 'f' && !isFullscreen) setIsFullscreen(true);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isFullscreen]);

  // Lock body scroll when fullscreen
  useEffect(() => {
    if (isFullscreen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => { document.body.style.overflow = ''; };
  }, [isFullscreen]);

  // Signal global layout when game fullscreen is active (used to hide top navbar).
  useEffect(() => {
    document.body.classList.toggle('game-renderer-fullscreen', isFullscreen);
    return () => {
      document.body.classList.remove('game-renderer-fullscreen');
    };
  }, [isFullscreen]);

  // In fullscreen, render the map slightly smaller so top/bottom boundaries
  // are always visible across browser zoom and display scaling differences.
  useEffect(() => {
    const app = appRef.current;
    if (!app) return;
    const canvas = app.canvas as HTMLCanvasElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.objectFit = 'contain';
    canvas.style.objectPosition = isFullscreen ? 'left center' : 'center center';
    canvas.style.transformOrigin = 'center center';
    canvas.style.transform = isFullscreen ? 'scale(0.96)' : 'scale(1)';
    app.stage.y = isFullscreen ? 4 : 0;
  }, [isFullscreen]);

  useEffect(() => {
    if (!isFullscreen || !playing) return;
    const tick = window.setInterval(() => {
      setMatchSeconds(prev => prev + 1);
    }, 1000);
    return () => window.clearInterval(tick);
  }, [isFullscreen, playing]);

  useEffect(() => {
    if (!playing) pausePlaygroundBgMusic();
  }, [playing, pausePlaygroundBgMusic]);

  useEffect(() => {
    if (frames.length === 0) {
      hasInitialBgMusicStartedRef.current = false;
      return;
    }
    if (live || !playing) return;
    if (hasInitialBgMusicStartedRef.current) return;

    let cancelled = false;
    const tryStart = async () => {
      const started = await startPlaygroundBgMusic();
      if (!cancelled && started) {
        hasInitialBgMusicStartedRef.current = true;
      }
    };
    void tryStart();

    return () => {
      cancelled = true;
    };
  }, [frameIndex, frames.length, live, playing, startPlaygroundBgMusic]);

  useEffect(() => {
    if (live || frames.length === 0) {
      pausePlaygroundBgMusic();
    }
  }, [frames.length, live, pausePlaygroundBgMusic]);

  /* ── derived data for fullscreen sidebars ── */
  const currentFrame = frames[Math.min(frameIndex, frames.length - 1)];
  const aliveCount = currentFrame?.bots.filter(b => b.alive).length ?? 0;
  const totalBots = currentFrame?.bots.length ?? 0;
  const userBotId = highlightBotId;
  const mm = String(Math.floor(matchSeconds / 60)).padStart(2, '0');
  const ss = String(matchSeconds % 60).padStart(2, '0');

  // Live ranking formula (most to least impact): alive state > xp > kills > level > effective health.
  const LIVE_RANK_WEIGHTS = {
    aliveBonus: 1000,
    xp: 300,
    kills: 220,
    level: 140,
    health: 60,
  } as const;

  const botsForRanking = currentFrame?.bots ?? [];
  const maxXp = Math.max(1, ...botsForRanking.map((bot) => bot.xp ?? 0));
  const maxKills = Math.max(1, ...botsForRanking.map((bot) => bot.kills ?? 0));
  const maxLevel = Math.max(1, ...botsForRanking.map((bot) => bot.level ?? 1));
  const maxEffectiveHealth = Math.max(
    1,
    ...botsForRanking.map((bot) => (bot.health ?? 0) + (bot.shieldHp ?? 0)),
  );

  const getLiveRankingScore = (bot: BotFrame): number => {
    const xpNorm = Math.max(0, (bot.xp ?? 0) / maxXp);
    const killsNorm = Math.max(0, (bot.kills ?? 0) / maxKills);
    const levelNorm = Math.max(0, (bot.level ?? 1) / maxLevel);
    const effectiveHealth = (bot.health ?? 0) + (bot.shieldHp ?? 0);
    const healthNorm = Math.max(0, effectiveHealth / maxEffectiveHealth);

    return (bot.alive ? LIVE_RANK_WEIGHTS.aliveBonus : 0)
      + xpNorm * LIVE_RANK_WEIGHTS.xp
      + killsNorm * LIVE_RANK_WEIGHTS.kills
      + levelNorm * LIVE_RANK_WEIGHTS.level
      + healthNorm * LIVE_RANK_WEIGHTS.health;
  };

  const rankedBots = [...botsForRanking].sort((a, b) => {
    const scoreDiff = getLiveRankingScore(b) - getLiveRankingScore(a);
    if (scoreDiff !== 0) return scoreDiff;

    // Deterministic tie-breakers for stable UI ranking.
    const effectiveA = (a.health ?? 0) + (a.shieldHp ?? 0);
    const effectiveB = (b.health ?? 0) + (b.shieldHp ?? 0);
    if (effectiveB !== effectiveA) return effectiveB - effectiveA;
    return a.id.localeCompare(b.id);
  });

  // Scoreboard rows: keep current match order and merge available lifetime aggregates.
  const scoreboardRows = rankedBots.map((bot) => {
    const lifetime = leaderboardStatsByBot[bot.id] ?? { wins: 0, totalKills: 0, totalDamage: 0 };
    return {
      bot,
      wins: lifetime.wins,
      lifetimeKills: lifetime.totalKills,
      lifetimeDamage: lifetime.totalDamage,
      lifetimeXp: null as number | null,
    };
  });

  // Announcements: prioritize current frame, then backfill recent history.
  const isAnnouncementEvent = (evt: any) =>
    evt?.type === 'kill' ||
    evt?.type === 'level_up' ||
    evt?.type === 'levelup' ||
    (evt?.type === 'item_collect' && (evt?.itemType === 'chest' || evt?.itemType === 'chest_empty'));
  const displayEvents: any[] = [];
  const seenAnnouncementIds = new Set<string>();
  for (let i = frameIndex; i >= Math.max(0, frameIndex - 40); i--) {
    const evts = frames[i]?.events ?? [];
    for (let j = evts.length - 1; j >= 0; j--) {
      const evt = evts[j];
      if (!isAnnouncementEvent(evt)) continue;
      const key = `${i}-${j}-${evt.type}-${evt.killer ?? ''}-${evt.victim ?? ''}-${evt.bot ?? ''}-${evt.newLevel ?? ''}-${evt.itemType ?? ''}`;
      if (seenAnnouncementIds.has(key)) continue;
      seenAnnouncementIds.add(key);
      displayEvents.unshift(evt);
      if (displayEvents.length >= 8) break;
    }
    if (displayEvents.length >= 8) break;
  }

  useEffect(() => {
    const newRanks: Record<string, number> = {};
    for (let i = 0; i < rankedBots.length; i++) {
      newRanks[rankedBots[i].id] = i + 1;
    }

    const previous = previousRanksRef.current;
    const movement: Record<string, 'rank-up' | 'rank-down'> = {};
    for (const [id, rank] of Object.entries(newRanks)) {
      const prevRank = previous[id];
      if (!prevRank || prevRank === rank) continue;
      movement[id] = rank < prevRank ? 'rank-up' : 'rank-down';
    }

    previousRanksRef.current = newRanks;
    if (Object.keys(movement).length === 0) return;

    setRankAnimations(movement);
    const timer = window.setTimeout(() => setRankAnimations({}), 400);
    return () => window.clearTimeout(timer);
  }, [frameIndex, currentFrame]);

  useEffect(() => {
    const events = currentFrame?.events ?? [];
    if (events.length === 0) return;

    const scoringEvent = [...events].reverse().find((evt: any) => {
      return [
        'kill',
        'damage',
        'skill_damage',
        'xp_gain',
        'treasure_collect',
        'item_collect',
        'creeper_killed',
      ].includes(evt?.type);
    });

    if (!scoringEvent) return;
    const actorId = scoringEvent.killer ?? scoringEvent.attacker ?? scoringEvent.bot ?? null;
    if (!actorId) return;

    setScoreFlashBotId(actorId);
    const timer = window.setTimeout(() => setScoreFlashBotId(null), 500);
    return () => window.clearTimeout(timer);
  }, [frameIndex, currentFrame]);

  // Permanent blue TNT blessed marker: once granted, keep marker until bot dies.
  useEffect(() => {
    if (!currentFrame?.bots) return;
    setPermanentBlessedBots(prev => {
      const next = new Set(prev);
      const currentBotsById = new Map(currentFrame.bots.map(b => [b.id, b]));

      for (const bot of currentFrame.bots) {
        if (bot.buffs?.tnt_immunity && bot.buffs.tnt_immunity > 0) {
          next.add(bot.id);
        }
      }

      // Remove marker when bot is dead
      for (const id of [...next]) {
        const bot = currentBotsById.get(id);
        if (!bot || !bot.alive) next.delete(id);
      }

      return next;
    });
  }, [frameIndex, currentFrame]);

  if (frames.length === 0) return null;

  return (
    <div className={isFullscreen
      ? 'fixed inset-0 z-[9999] bg-mc-black flex flex-col'
      : 'flex flex-col h-full'
    }>
      <div className="flex-1 min-h-0">
        {isFullscreen ? (
          <div
            className="h-full"
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 280px 280px',
              gap: '12px',
              height: '100%',
              padding: '12px',
              alignItems: 'start',
            }}
          >
            <div className="relative bg-mc-black mc-block-border h-full overflow-hidden flex items-center justify-start shadow-mc-raised">
              <div
                ref={containerRef}
                className="w-full h-full flex items-center justify-start"
                onMouseDown={handleCameraMouseDown}
                onMouseMove={handleCameraMouseMove}
                onMouseUp={endCameraDrag}
                onMouseLeave={endCameraDrag}
                style={{ cursor: enableManualCamera ? (cameraDragging ? 'grabbing' : 'grab') : 'default' }}
              />

              <button
                onClick={() => setIsFullscreen(!isFullscreen)}
                className="absolute top-2 right-2 z-10 p-1.5 bg-mc-black mc-block-border text-mc-textMuted hover:text-mc-textPrimary hover:shadow-mc-glow transition-all group"
                title={isFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen (F)'}
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>

              {enableManualCamera ? (
                <div className="absolute top-2 right-14 z-10 p-2 bg-mc-black/90 mc-block-border text-mc-textPrimary">
                  <div className="font-pixel text-[8px] text-mc-gold mb-1 text-center">CAM</div>
                  <div className="flex items-center gap-1 mb-1">
                    <button onClick={() => zoomCamera(1)} className="p-1 bg-mc-stone mc-block-border hover:shadow-mc-glow" title="Zoom In">
                      <Plus className="w-3 h-3" />
                    </button>
                    <button onClick={() => zoomCamera(-1)} className="p-1 bg-mc-stone mc-block-border hover:shadow-mc-glow" title="Zoom Out">
                      <Minus className="w-3 h-3" />
                    </button>
                    <button onClick={resetCamera} className="px-1.5 py-1 text-[9px] font-pixel bg-mc-stone mc-block-border hover:shadow-mc-glow" title="Reset Camera">
                      R
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    <span />
                    <button onClick={() => nudgeCamera(0, -CAMERA_NUDGE)} className="p-1 bg-mc-stone mc-block-border hover:shadow-mc-glow text-[10px]">^</button>
                    <span />
                    <button onClick={() => nudgeCamera(-CAMERA_NUDGE, 0)} className="p-1 bg-mc-stone mc-block-border hover:shadow-mc-glow text-[10px]">{'<'}</button>
                    <span className="text-[9px] font-pixel text-center leading-5">{cameraZoom.toFixed(2)}x</span>
                    <button onClick={() => nudgeCamera(CAMERA_NUDGE, 0)} className="p-1 bg-mc-stone mc-block-border hover:shadow-mc-glow text-[10px]">{'>'}</button>
                    <span />
                    <button onClick={() => nudgeCamera(0, CAMERA_NUDGE)} className="p-1 bg-mc-stone mc-block-border hover:shadow-mc-glow text-[10px]">v</button>
                    <span />
                  </div>
                </div>
              ) : null}

              <div className="absolute top-3 left-3 pointer-events-none max-w-[48%] flex flex-col gap-1">
                {displayEvents.length === 0 ? (
                  <div className="font-mono text-mc-textPrimary leading-tight text-lg tracking-wide drop-shadow-[2px_2px_0_rgba(0,0,0,0.95)]">
                    Waiting for events...
                  </div>
                ) : (
                  displayEvents.map((evt: any, i: number) => {
                    const { text, cls } = formatEvent(evt);
                    if (evt?.type === 'kill') {
                      const killer = cleanCombatantName(evt.killer);
                      const victim = cleanCombatantName(evt.victim);
                      return (
                        <div
                          key={i}
                          className="flex items-center gap-1.5 leading-tight text-lg font-bold tracking-wide drop-shadow-[2px_2px_0_rgba(0,0,0,0.95)] text-yellow-400"
                        >
                          <div
                            style={{
                              width: 24,
                              height: 24,
                              border: '1px solid #6a6a6a',
                              background: '#1a1a1a',
                              flexShrink: 0,
                              overflow: 'hidden',
                            }}
                          >
                            <img
                              src={getBotFaceSpritePath(killer)}
                              alt={killer}
                              width={24}
                              height={24}
                              style={{ imageRendering: 'pixelated', width: 24, height: 24 }}
                            />
                          </div>
                          <span className="truncate max-w-[120px]">{killer}</span>
                          <span>{'->'}</span>
                          <div
                            style={{
                              width: 24,
                              height: 24,
                              border: '1px solid #6a6a6a',
                              background: '#1a1a1a',
                              flexShrink: 0,
                              overflow: 'hidden',
                            }}
                          >
                            <img
                              src={getBotFaceSpritePath(victim)}
                              alt={victim}
                              width={24}
                              height={24}
                              style={{ imageRendering: 'pixelated', width: 24, height: 24 }}
                            />
                          </div>
                          <span className="truncate max-w-[120px]">{victim}</span>
                        </div>
                      );
                    }
                    return (
                      <div
                        key={i}
                        className={`font-mono ${cls} truncate leading-tight text-lg font-bold tracking-wide drop-shadow-[2px_2px_0_rgba(0,0,0,0.95)]`}
                      >
                        {text}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="flex flex-col h-full overflow-hidden bg-mc-cobble mc-block-border shadow-mc-raised">
              <div
                className="flex items-center gap-2 justify-between"
                style={{ background: '#1a1a1a', borderBottom: '3px solid #8ccc50', padding: '10px 14px' }}
              >
                <span
                  style={{
                    fontFamily: '"Press Start 2P", monospace',
                    fontSize: '0.65rem',
                    color: '#8ccc50',
                    textShadow: '2px 2px 0 #1a5c00',
                  }}
                >
                  ⚔ LIVE RANKINGS
                </span>
                <span style={{ fontFamily: '"VT323", monospace', fontSize: '1.1rem', color: '#FFD700' }}>
                  {mm}:{ss} T{currentFrame?.turn ?? 0}
                </span>
              </div>
              {fullscreenLiveControls ? (
                <div style={{ borderBottom: '2px solid #35511d', padding: '8px', background: 'rgba(0,0,0,0.35)' }}>
                  {fullscreenLiveControls}
                </div>
              ) : null}
              <div className="flex-1 overflow-y-auto p-2">
                {rankedBots.map((bot, index) => {
                  const isTop = index < 3;
                  const isUser = !!userBotId && bot.id === userBotId;
                  const isEliminated = !bot.alive;
                  const rankAnim = rankAnimations[bot.id];
                  const hpValue = Math.max(0, Math.round(bot.health ?? 0));
                  const shieldValue = Math.max(0, Math.round(bot.shieldHp ?? 0));
                  const hpPct = Math.max(0, Math.min(100, hpValue));
                  const shieldPct = Math.max(0, Math.min(100, shieldValue));
                  const botLevel = Math.max(1, bot.level ?? 1);
                  const botXP = Math.max(0, bot.xp ?? 0);
                  const xpTarget = botLevel < 10
                    ? ([50, 120, 200, 300, 420, 560, 720, 900, 1100][botLevel - 1] ?? 1100)
                    : 1100;
                  const xpPct = Math.max(0, Math.min(100, (botXP / Math.max(1, xpTarget)) * 100));
                  const activeEffects: string[] = [];
                  if (bot.buffs?.damage && bot.buffs.damage > 0) activeEffects.push(`DMG ${bot.buffs.damage}`);
                  if (bot.buffs?.speed && bot.buffs.speed > 0) activeEffects.push(`SPD ${bot.buffs.speed}`);
                  if (bot.hasNoDamageSpeedBuff) activeEffects.push('SPD INF');
                  if (bot.buffs?.shield && bot.buffs.shield > 0) activeEffects.push(`SHD ${bot.buffs.shield}`);
                  if (bot.buffs?.magnet && bot.buffs.magnet > 0) activeEffects.push(`MAG ${bot.buffs.magnet}`);
                  if (bot.buffs?.xp_boost && bot.buffs.xp_boost > 0) activeEffects.push(`XPx2 ${bot.buffs.xp_boost}`);
                  if (bot.buffs?.tnt_immunity && bot.buffs.tnt_immunity > 0) activeEffects.push('TNT IMMUNE');
                  if (bot.hasAetherRelic) activeEffects.push('AETHER BOLT');
                  if (bot.phaseShift) activeEffects.push('PHASE');
                  if (bot.ironGolem) activeEffects.push('GOLEM');
                  if (bot.stoneSkin) activeEffects.push('STONE');
                  if (bot.stunned) activeEffects.push('STUN');

                  let rowBorder = '#555555';
                  let rowBg = '#2d2d2d';
                  let rowShadow = 'none';
                  if (index === 0) {
                    rowBorder = '#FFD700';
                    rowBg = 'linear-gradient(to right, #4a3a12, #2d2d2d)';
                    rowShadow = 'inset 0 0 0 1px #8a6200';
                  } else if (index === 1) {
                    rowBorder = '#9b9b9b';
                    rowBg = 'linear-gradient(to right, #3a3a3a, #2d2d2d)';
                  } else if (index === 2) {
                    rowBorder = '#b77a3a';
                    rowBg = 'linear-gradient(to right, #463020, #2d2d2d)';
                  }
                  if (isUser) {
                    rowBorder = '#8ccc50';
                    rowBg = 'linear-gradient(to right, #2a3a1a, #2d2d2d)';
                    rowShadow = 'inset 0 0 0 1px #6aaa3a';
                  }

                  return (
                    <div
                      key={bot.id}
                      className={`${rankAnim === 'rank-up' ? 'sw-rank-up' : ''} ${rankAnim === 'rank-down' ? 'sw-rank-down' : ''}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '8px 10px',
                        marginBottom: '6px',
                        background: rowBg,
                        border: `2px solid ${isEliminated ? '#7b241c' : rowBorder}`,
                        transition: 'all 0.3s ease',
                        boxShadow: rowShadow,
                        opacity: isEliminated ? 0.4 : 1,
                      }}
                    >
                      <div style={{ width: 28, textAlign: 'center' }}>
                        <span style={{ marginRight: isEliminated ? 2 : 0 }}>{isEliminated ? '☠' : ''}</span>
                        {isTop ? (
                          <Trophy size={14} color={index === 0 ? '#FFD700' : index === 1 ? '#aaaaaa' : '#cd7f32'} style={{ display: 'inline' }} />
                        ) : (
                          <span style={{ fontFamily: '"Press Start 2P", monospace', fontSize: '0.5rem', color: '#4a6070' }}>{index + 1}</span>
                        )}
                      </div>

                      <div style={{ width: 28, height: 28, border: '1px solid #6a6a6a', background: '#1a1a1a', flexShrink: 0 }}>
                        <img
                          src={getBotSpritePath(bot.id ?? 'unknown')}
                          alt={bot.id ?? 'unknown'}
                          width={28}
                          height={28}
                          style={{ imageRendering: 'pixelated', width: 28, height: 28 }}
                        />
                      </div>

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontFamily: '"Press Start 2P", monospace',
                            fontSize: '0.55rem',
                            color: '#f5f5f5',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            textDecoration: isEliminated ? 'line-through' : 'none',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                          }}
                        >
                          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {bot.id}
                          </span>
                          {bot.hasAetherRelic && (
                            <span
                              title="Aether Relic Collected"
                              style={{
                                fontSize: '0.78rem',
                                color: '#a5f3fc',
                                textShadow: '0 0 6px rgba(34,211,238,0.9), 0 0 10px rgba(125,211,252,0.7)',
                                animation: 'pulse 1.15s ease-in-out infinite',
                                flexShrink: 0,
                              }}
                            >
                              ⚡
                            </span>
                          )}
                          {permanentBlessedBots.has(bot.id) && (
                            <span
                              title="Blue TNT Blessed (Permanent until death)"
                              style={{
                                fontSize: '0.78rem',
                                color: '#67e8f9',
                                textShadow: '0 0 6px rgba(34,211,238,0.9), 0 0 10px rgba(59,130,246,0.7)',
                                animation: 'pulse 1.2s ease-in-out infinite',
                                flexShrink: 0,
                              }}
                            >
                              🔥
                            </span>
                          )}
                        </div>
                        <div style={{ marginTop: 3, height: 6, background: '#1a1a1a', border: '1px solid #555555', overflow: 'hidden' }}>
                          <div
                            style={{
                              height: '100%',
                              width: `${hpPct}%`,
                              background: hpPct > 60 ? '#00ff88' : hpPct > 30 ? '#FFD700' : '#ff4444',
                              boxShadow: '0 0 6px rgba(0,255,136,0.45)',
                              transition: 'width 70ms linear',
                            }}
                          />
                        </div>
                        <div style={{ marginTop: 2, height: 4, background: '#1a1a1a', border: '1px solid #555555', overflow: 'hidden' }}>
                          <div
                            style={{
                              height: '100%',
                              width: `${shieldPct}%`,
                              background: '#a855f7',
                              transition: 'width 70ms linear',
                            }}
                          />
                        </div>
                        <div style={{ marginTop: 2, height: 3, background: '#1a1a1a', border: '1px solid #555555', overflow: 'hidden' }}>
                          <div
                            style={{
                              height: '100%',
                              width: `${xpPct}%`,
                              background: '#8ccc50',
                              transition: 'width 70ms linear',
                            }}
                          />
                        </div>
                        <div
                          style={{
                            marginTop: 3,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 6,
                            fontFamily: '"VT323", monospace',
                            fontSize: '1rem',
                          }}
                        >
                          <span style={{ color: '#86efac' }}>HP {hpValue}</span>
                          <span style={{ color: '#d8b4fe' }}>SHD {shieldValue}</span>
                        </div>
                        {activeEffects.length > 0 && (
                          <div style={{ marginTop: 3, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                            {activeEffects.slice(0, 4).map((effect) => (
                              <span
                                key={`${bot.id}-${effect}`}
                                style={{
                                  fontFamily: '"Press Start 2P", monospace',
                                  fontSize: '0.42rem',
                                  color: '#d1fae5',
                                  background: '#1f2937',
                                  border: '1px solid #4b5563',
                                  padding: '2px 3px',
                                  lineHeight: 1.25,
                                }}
                              >
                                {effect}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div
                        style={{
                          fontFamily: '"VT323", monospace',
                          fontSize: '1.1rem',
                          color: '#ff4444',
                          minWidth: 36,
                          textAlign: 'right',
                        }}
                      >
                        ☠ {bot.kills ?? 0}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col h-full overflow-y-auto overflow-x-hidden bg-mc-cobble mc-block-border shadow-mc-raised">
              <div style={{ background: '#1a1a1a', borderBottom: '3px solid #8ccc50', padding: '12px 14px', fontFamily: '"Press Start 2P", monospace', fontSize: '0.8rem', color: '#8ccc50', textShadow: '2px 2px 0 #1a5c00' }}>
                📖 ARENA LEGEND
              </div>

              <div className="p-3">
                <div className="space-y-0.5 mb-1">
                  {OBSTACLE_LEGEND_DETAILS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      className={`w-full flex items-center gap-1 text-left rounded px-1 py-0.5 border transition-all ${hoveredLegendItem?.label === item.label
                          ? 'bg-mc-stone/60 border-mc-grass/70 shadow-mc-glow'
                          : 'bg-transparent border-transparent hover:bg-mc-stone/40 hover:border-mc-border/80'
                        }`}
                      onMouseEnter={() => setHoveredLegendItem(item)}
                      onMouseLeave={() => setHoveredLegendItem((current) => (current?.label === item.label ? null : current))}
                      onFocus={() => setHoveredLegendItem(item)}
                      onBlur={() => setHoveredLegendItem((current) => (current?.label === item.label ? null : current))}
                    >
                      <span style={spriteIconStyle(item.tex ?? 'basalt_top', 18)} />
                      <span className={`${hoveredLegendItem?.label === item.label ? 'text-mc-textPrimary' : 'text-mc-textMuted'} text-lg`}>
                        {item.label}
                      </span>
                    </button>
                  ))}
                </div>

                <div className="space-y-0.5">
                  {ITEM_LEGEND_DETAILS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      className={`w-full flex items-center gap-1 text-left rounded px-1 py-0.5 border transition-all ${hoveredLegendItem?.label === item.label
                          ? 'bg-mc-stone/60 border-mc-grass/70 shadow-mc-glow'
                          : 'bg-transparent border-transparent hover:bg-mc-stone/40 hover:border-mc-border/80'
                        }`}
                      onMouseEnter={() => setHoveredLegendItem(item)}
                      onMouseLeave={() => setHoveredLegendItem((current) => (current?.label === item.label ? null : current))}
                      onFocus={() => setHoveredLegendItem(item)}
                      onBlur={() => setHoveredLegendItem((current) => (current?.label === item.label ? null : current))}
                    >
                      {item.image ? (
                        <span
                          className="flex-shrink-0 w-[18px] h-[18px] rounded-sm border border-mc-border/40 bg-cover bg-center"
                          style={{ backgroundImage: `url('${item.image}')` }}
                        />
                      ) : (
                        <span style={spriteIconStyle(item.tex ?? 'sugar', 18)} />
                      )}
                      <span className={`${hoveredLegendItem?.label === item.label ? 'text-mc-textPrimary' : 'text-mc-textMuted'} text-lg`}>
                        {item.label}
                      </span>
                    </button>
                  ))}

                  <button
                    type="button"
                    className={`w-full flex items-center gap-1 text-left rounded px-1 py-0.5 border transition-all ${hoveredLegendItem?.label === CREEPER_LEGEND_DETAIL.label
                        ? 'bg-mc-stone/60 border-mc-grass/70 shadow-mc-glow'
                        : 'bg-transparent border-transparent hover:bg-mc-stone/40 hover:border-mc-border/80'
                      }`}
                    onMouseEnter={() => setHoveredLegendItem(CREEPER_LEGEND_DETAIL)}
                    onMouseLeave={() => setHoveredLegendItem((current) => (current?.label === CREEPER_LEGEND_DETAIL.label ? null : current))}
                    onFocus={() => setHoveredLegendItem(CREEPER_LEGEND_DETAIL)}
                    onBlur={() => setHoveredLegendItem((current) => (current?.label === CREEPER_LEGEND_DETAIL.label ? null : current))}
                  >
                    <span className="flex-shrink-0 w-[18px] h-[18px]" style={{ backgroundColor: CREEPER_LEGEND_DETAIL.color, borderRadius: 2 }} />
                    <span className={`${hoveredLegendItem?.label === CREEPER_LEGEND_DETAIL.label ? 'text-mc-textPrimary' : 'text-mc-textMuted'} text-lg`}>
                      {CREEPER_LEGEND_DETAIL.label}
                    </span>
                  </button>

                  <button
                    type="button"
                    className={`w-full flex items-center gap-1 text-left rounded px-1 py-0.5 border transition-all ${hoveredLegendItem?.label === GHAST_LEGEND_DETAIL.label
                        ? 'bg-mc-stone/60 border-mc-grass/70 shadow-mc-glow'
                        : 'bg-transparent border-transparent hover:bg-mc-stone/40 hover:border-mc-border/80'
                      }`}
                    onMouseEnter={() => setHoveredLegendItem(GHAST_LEGEND_DETAIL)}
                    onMouseLeave={() => setHoveredLegendItem((current) => (current?.label === GHAST_LEGEND_DETAIL.label ? null : current))}
                    onFocus={() => setHoveredLegendItem(GHAST_LEGEND_DETAIL)}
                    onBlur={() => setHoveredLegendItem((current) => (current?.label === GHAST_LEGEND_DETAIL.label ? null : current))}
                  >
                    <span className="flex-shrink-0 w-[18px] h-[18px]" style={{ backgroundColor: GHAST_LEGEND_DETAIL.color, borderRadius: 2 }} />
                    <span className={`${hoveredLegendItem?.label === GHAST_LEGEND_DETAIL.label ? 'text-mc-textPrimary' : 'text-mc-textMuted'} text-lg`}>
                      {GHAST_LEGEND_DETAIL.label}
                    </span>
                  </button>

                  <button
                    type="button"
                    className={`w-full flex items-center gap-1 text-left rounded px-1 py-0.5 border transition-all ${hoveredLegendItem?.label === SPIDER_LEGEND_DETAIL.label
                        ? 'bg-mc-stone/60 border-mc-grass/70 shadow-mc-glow'
                        : 'bg-transparent border-transparent hover:bg-mc-stone/40 hover:border-mc-border/80'
                      }`}
                    onMouseEnter={() => setHoveredLegendItem(SPIDER_LEGEND_DETAIL)}
                    onMouseLeave={() => setHoveredLegendItem((current) => (current?.label === SPIDER_LEGEND_DETAIL.label ? null : current))}
                    onFocus={() => setHoveredLegendItem(SPIDER_LEGEND_DETAIL)}
                    onBlur={() => setHoveredLegendItem((current) => (current?.label === SPIDER_LEGEND_DETAIL.label ? null : current))}
                  >
                    <span className="flex-shrink-0 w-[18px] h-[18px]" style={{ backgroundColor: SPIDER_LEGEND_DETAIL.color, borderRadius: 2 }} />
                    <span className={`${hoveredLegendItem?.label === SPIDER_LEGEND_DETAIL.label ? 'text-mc-textPrimary' : 'text-mc-textMuted'} text-lg`}>
                      {SPIDER_LEGEND_DETAIL.label}
                    </span>
                  </button>
                </div>

                <div className="mt-2 p-3 bg-gradient-to-b from-mc-stone/60 to-mc-black/80 mc-block-border-inset min-h-[96px] space-y-2">
                  {hoveredLegendItem ? (
                    <>
                      <div className="flex items-center gap-1.5">
                        {hoveredLegendItem.image ? (
                          <span
                            className="flex-shrink-0 w-[20px] h-[20px] rounded-sm border border-mc-border/40 bg-cover bg-center"
                            style={{ backgroundImage: `url('${hoveredLegendItem.image}')` }}
                          />
                        ) : hoveredLegendItem.tex ? (
                          <span style={spriteIconStyle(hoveredLegendItem.tex, 20)} />
                        ) : (
                          <span className="flex-shrink-0 w-[20px] h-[20px]" style={{ backgroundColor: hoveredLegendItem.color, borderRadius: 2 }} />
                        )}
                        <div className="font-pixel text-mc-gold text-sm">{hoveredLegendItem.label}</div>
                      </div>
                      <div className="font-mono text-mc-textPrimary leading-tight text-base">{hoveredLegendItem.line1}</div>
                      <div className="font-mono text-mc-textMuted leading-tight text-base">{hoveredLegendItem.line2}</div>
                    </>
                  ) : (
                    <div className="font-mono text-mc-textMuted leading-tight text-base">Hover an item to see exact effects.</div>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex h-full">
            <div className="flex-1 relative bg-[#050510] flex items-center overflow-hidden justify-center">
              <div ref={containerRef} className="w-full h-full flex items-center justify-center" />
              <button
                onClick={() => setIsFullscreen(!isFullscreen)}
                className="absolute top-2 right-2 z-10 p-1.5 bg-mc-black mc-block-border text-mc-textMuted hover:text-mc-textPrimary hover:shadow-mc-glow transition-all group"
                title={isFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen (F)'}
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
              <div className="absolute top-2 left-2 pointer-events-none max-w-[52%] flex flex-col gap-0.5">
                {displayEvents.length === 0 ? (
                  <div className="font-mono text-mc-textPrimary leading-tight text-sm tracking-wide drop-shadow-[2px_2px_0_rgba(0,0,0,0.95)]">Waiting for events...</div>
                ) : (
                  displayEvents.map((evt: any, i: number) => {
                    const { text, cls } = formatEvent(evt);
                    if (evt?.type === 'kill') {
                      const killer = cleanCombatantName(evt.killer);
                      const victim = cleanCombatantName(evt.victim);
                      return (
                        <div
                          key={i}
                          className="flex items-center gap-1.5 leading-tight text-sm font-bold tracking-wide drop-shadow-[2px_2px_0_rgba(0,0,0,0.95)] text-yellow-400"
                        >
                          <div
                            style={{
                              width: 22,
                              height: 22,
                              border: '1px solid #6a6a6a',
                              background: '#1a1a1a',
                              flexShrink: 0,
                              overflow: 'hidden',
                            }}
                          >
                            <img
                              src={getBotFaceSpritePath(killer)}
                              alt={killer}
                              width={22}
                              height={22}
                              style={{ imageRendering: 'pixelated', width: 22, height: 22 }}
                            />
                          </div>
                          <span className="truncate max-w-[96px]">{killer}</span>
                          <span>{'->'}</span>
                          <div
                            style={{
                              width: 22,
                              height: 22,
                              border: '1px solid #6a6a6a',
                              background: '#1a1a1a',
                              flexShrink: 0,
                              overflow: 'hidden',
                            }}
                          >
                            <img
                              src={getBotFaceSpritePath(victim)}
                              alt={victim}
                              width={22}
                              height={22}
                              style={{ imageRendering: 'pixelated', width: 22, height: 22 }}
                            />
                          </div>
                          <span className="truncate max-w-[96px]">{victim}</span>
                        </div>
                      );
                    }
                    return (
                      <div key={i} className={`font-mono ${cls} truncate leading-tight text-sm font-bold tracking-wide drop-shadow-[2px_2px_0_rgba(0,0,0,0.95)]`}>
                        {text}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ── Controls Bar ── */}
      <div className="flex items-center gap-2 px-3 py-2 bg-mc-black border-t-4 border-mc-grass">
        <button onClick={() => stepFrame(-1)} className="text-mc-textMuted hover:text-mc-textPrimary transition-colors p-1">
          <SkipBack className="w-4 h-4" />
        </button>
        <button onClick={togglePlay} className="text-mc-textPrimary hover:text-mc-grass transition-colors p-1">
          {playing ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
        </button>
        <button onClick={() => stepFrame(1)} className="text-mc-textMuted hover:text-mc-textPrimary transition-colors p-1">
          <SkipForward className="w-4 h-4" />
        </button>
        <button onClick={restart} className="text-mc-textMuted hover:text-mc-textPrimary transition-colors p-1">
          <RotateCcw className="w-4 h-4" />
        </button>
        <button
          onClick={cycleSpeed}
          className="text-xs font-pixel px-2 py-1 mc-block-border bg-mc-stone text-mc-grass hover:shadow-mc-glow transition-colors"
        >
          {speed}x
        </button>

        {/* Progress bar */}
        <div
          className="flex-1 mx-2 h-1.5 bg-mc-stone overflow-hidden cursor-pointer"
          onClick={e => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = (e.clientX - rect.left) / rect.width;
            const idx = Math.floor(ratio * (frames.length - 1));
            stateRef.current.frameIndex = idx;
            stateRef.current.elapsed = SPEED_MS;
            stateRef.current.botDisplayPos.clear();
            stateRef.current.botFacing.clear();
            stateRef.current.lastStaticFrame = -1;
            setFrameIndex(idx);
            alignPlaygroundBgToFrame(idx, 1);
          }}
        >
          <div
            className="h-full bg-mc-grass transition-all duration-100"
            style={{ width: `${(frameIndex / Math.max(1, frames.length - 1)) * 100}%` }}
          />
        </div>

        <span className="text-xs text-mc-textMuted font-mono min-w-[80px] text-right">
          T{currentFrame?.turn ?? 0} | {aliveCount} alive
        </span>
      </div>
    </div>
  );
}
