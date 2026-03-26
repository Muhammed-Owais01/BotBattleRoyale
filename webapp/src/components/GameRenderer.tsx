'use client';

import { useRef, useEffect, useState, type CSSProperties } from 'react';
import {
  Application, Container, Graphics, Sprite, Text, TextStyle,
} from 'pixi.js';
import { loadTextures, getTexture, getAnimationFrames, getAllTextureKeys } from '@/lib/textureManager';
import { preloadBotTextures, getBotTexture } from '@/lib/botTextureManager';
import { getBotSpritePath, getBotFaceSpritePath } from '@/lib/botSprite';
import { Play, Pause, SkipForward, SkipBack, RotateCcw, Maximize2, Minimize2, X, Trophy } from 'lucide-react';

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
}

interface GameFrame {
  turn: number;
  bots: BotFrame[];
  obstacles?: Record<string, any>;
  items?: Record<string, any>;
  walls?: [number, number][];
  bounds?: { minX: number; maxX: number; minY: number; maxY: number };
  events?: any[];
  pulse?: { active: boolean; radius: number; cx?: number; cy?: number };
  creepers?: { id: number; x: number; y: number; hp: number; fuse: number; alive: boolean; state: 'idle' | 'aggro' }[];
  phase?: 'spawn' | 'battle';
  tunnel?: { x: number; y: number };
  // Skill zone overlays
  burningGround?: { pos: string; turnsLeft: number }[];
  stormZones?: { cx: number; cy: number; radius: number; turnsLeft: number }[];
  tempWalls?: [number, number][];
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
}

/* ───────── constants ───────── */
const CELL = 48;
const ITEM_PICKUP_SIZE = CELL * 1.25; // 60px baseline pickup size (non-damage items)
const BOT_SPRITE_SIZE = CELL * 2; // ~101px, clearly larger on-field bots
const BOT_FOOT_Y = CELL - 2; // visual foot contact point within a tile
const BOT_SPRITE_TOP_Y = BOT_FOOT_Y - BOT_SPRITE_SIZE;
const BOT_NAMEPLATE_Y = BOT_SPRITE_TOP_Y - 8;
const BOT_LEVEL_LABEL_Y = BOT_NAMEPLATE_Y - 20;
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

const OBSTACLE_COLORS: Record<string, number> = {
  rock: 0x6a5040, pit: 0xcc4400, ramp: 0x8a8a8a, mud: 0x3b2a1a, ice: 0x6ac8e8,
};

const ITEM_COLORS: Record<string, number> = {
  speed: 0x06b6d4, damage: 0xb91c1c, health: 0x10b981, shield: 0x8b5cf6, magnet: 0xf59e0b,
  treasure: 0xfbbf24, exp_bottle: 0x22d3ee,
};

interface LegendDetail {
  label: string;
  line1: string;
  line2: string;
  tex?: string;
  color?: string;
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
] as const;

const CREEPER_LEGEND_DETAIL: LegendDetail = {
  label: 'Creeper',
  color: '#2ecc40',
  line1: 'Aggros nearby bots and explodes after a 3-turn fuse.',
  line2: 'Explosion deals 25 damage in radius 2.',
};

const BUFF_INFO: Record<string, { label: string; cls: string }> = {
  speed: { label: 'SPD', cls: 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300' },
  damage: { label: 'DMG', cls: 'bg-red-500/20 border-red-500/50 text-red-300' },
  shield: { label: 'SHD', cls: 'bg-purple-500/20 border-purple-500/50 text-purple-300' },
  magnet: { label: 'MAG', cls: 'bg-amber-500/20 border-amber-500/50 text-amber-300' },
  xp_boost: { label: 'XP×2', cls: 'bg-cyan-400/20 border-cyan-400/50 text-cyan-200' },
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
    case 'skill_dash':
      return { text: `💨 ${evt.bot} dashed!`, cls: 'text-purple-400' };
    case 'skill_teleport':
      return { text: `👻 ${evt.bot} shadow-struck ${evt.target}!`, cls: 'text-purple-300 font-bold' };
    case 'skill_cone':
      return { text: `🔥 ${evt.bot} unleashed ${SKILL_NAMES[evt.skillId] ?? 'cone'}! Hit ${evt.hits?.length ?? 0}!`, cls: 'text-red-500 font-bold' };
    case 'skill_damage':
      return { text: `✦ ${evt.attacker} → ${evt.target} (${evt.amount} skill dmg)`, cls: 'text-orange-300' };
    default:
      return { text: `${evt.type}`, cls: 'text-slate-500' };
  }
}

/* ═══════════════════════════════════════════════════════ */
/*  GAME RENDERER COMPONENT                               */
/* ═══════════════════════════════════════════════════════ */
export default function GameRenderer({ frames, results, onComplete, theme = 'moss_block', onFrameChange, live = false, highlightBotId }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const appRef = useRef<Application | null>(null);
  const botTexturesReadyRef = useRef(false);
  const levelUpSoundRef = useRef<HTMLAudioElement | null>(null);
  const levelUpSoundPathRef = useRef<string>('');
  const levelUpSoundDisabledRef = useRef(false);
  const stateRef = useRef({
    frameIndex: 0,
    playing: true,
    speed: 1,
    elapsed: 0,
    particles: [] as Particle[],
    blastMarks: [] as {
      x: number; y: number; gfx: Container | Graphics; life: number; maxLife: number;
      followBotId?: string; followOffsetX?: number; followOffsetY?: number;
    }[],
    botGfx: new Map<string, {
      container: Container; sprite: Sprite; hpBar: Graphics;
      hpBg: Graphics; nameplate: Text; levelLabel: Text; shadow: Graphics;
      trail: Graphics; baseScaleX: number; baseScaleY: number;
    }>(),
    botDisplayPos: new Map<string, { x: number; y: number }>(),
    botFacing: new Map<string, 1 | -1>(),
    lastBotLevel: new Map<string, number>(),
    deathCleanupTimers: new Map<string, ReturnType<typeof setTimeout>>(),
    hitFlashTimers: new Map<string, ReturnType<typeof setTimeout>>(),
    shakeX: 0,
    shakeY: 0,
    lastStaticFrame: -1,
  });

  const MAX_PARTICLES = 200;

  const [frameIndex, setFrameIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hoveredLegendItem, setHoveredLegendItem] = useState<LegendDetail | null>(null);
  const [rankAnimations, setRankAnimations] = useState<Record<string, 'rank-up' | 'rank-down'>>({});
  const [scoreFlashBotId, setScoreFlashBotId] = useState<string | null>(null);
  const [matchSeconds, setMatchSeconds] = useState(0);
  const [leaderboardStatsByBot, setLeaderboardStatsByBot] = useState<Record<string, LeaderboardStats>>({});
  const previousRanksRef = useRef<Record<string, number>>({});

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

    const setup = async () => {
      const app = new Application();
      const canvasW = GRID_W * CELL;
      const canvasH = GRID_H * CELL;

      if (!botTexturesReadyRef.current) {
        await preloadBotTextures();
        botTexturesReadyRef.current = true;
        console.log('[Arena] Bot textures ready');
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
      const bgLayer = new Container();
      const obstacleLayer = new Container();
      const itemLayer = new Container();
      const creeperLayer = new Container();
      const botLayer = new Container();
      const particleLayer = new Container();
      const pulseLayer = new Container();
      const dangerLayer = new Container();
      const skillVfxLayer = new Container();

      worldContainer.addChild(bgLayer, dangerLayer, obstacleLayer, skillVfxLayer, itemLayer, creeperLayer, botLayer, pulseLayer, particleLayer);
      app.stage.addChild(worldContainer);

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

        /* Only re-render static layers (danger, obstacles, items, pulse) when the frame changes */
        const frameChanged = state.frameIndex !== state.lastStaticFrame;
        if (frameChanged) {
          state.lastStaticFrame = state.frameIndex;

          /* ── danger zone overlay ── */
          destroyContainerChildren(dangerLayer);
          if (frame.bounds) {
            const dg = new Graphics();
            const b = frame.bounds;
            // top
            dg.rect(0, 0, GRID_W * CELL, b.minY * CELL);
            dg.fill({ color: 0x8b0000, alpha: 0.12 });
            // bottom
            dg.rect(0, (b.maxY + 1) * CELL, GRID_W * CELL, (GRID_H - b.maxY - 1) * CELL);
            dg.fill({ color: 0x8b0000, alpha: 0.12 });
            // left
            dg.rect(0, b.minY * CELL, b.minX * CELL, (b.maxY - b.minY + 1) * CELL);
            dg.fill({ color: 0x8b0000, alpha: 0.12 });
            // right
            dg.rect((b.maxX + 1) * CELL, b.minY * CELL, (GRID_W - b.maxX - 1) * CELL, (b.maxY - b.minY + 1) * CELL);
            dg.fill({ color: 0x8b0000, alpha: 0.12 });
            // zone border lines
            dg.rect(b.minX * CELL, b.minY * CELL, (b.maxX - b.minX + 1) * CELL, 1);
            dg.fill({ color: 0xaa2222, alpha: 0.5 });
            dg.rect(b.minX * CELL, (b.maxY + 1) * CELL - 1, (b.maxX - b.minX + 1) * CELL, 1);
            dg.fill({ color: 0xaa2222, alpha: 0.5 });
            dg.rect(b.minX * CELL, b.minY * CELL, 1, (b.maxY - b.minY + 1) * CELL);
            dg.fill({ color: 0xaa2222, alpha: 0.5 });
            dg.rect((b.maxX + 1) * CELL - 1, b.minY * CELL, 1, (b.maxY - b.minY + 1) * CELL);
            dg.fill({ color: 0xaa2222, alpha: 0.5 });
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
              const itemTex = texKey ? getTexture(texKey) : null;

              if (itemTex) {
                // Slightly oversized so items pop; sword gets extra scale
                const scale = item.type === 'damage' ? 1.5 : 1.25;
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

          /* ── pulse ring ── */
          destroyContainerChildren(pulseLayer);
          if (frame.pulse?.active && frame.pulse.radius > 0) {
            const pg = new Graphics();
            const cx = (frame.pulse.cx ?? GRID_W / 2) * CELL;
            const cy = (frame.pulse.cy ?? GRID_H / 2) * CELL;
            const r = frame.pulse.radius * CELL;
            pg.circle(cx, cy, r);
            pg.stroke({ color: 0x6366f1, width: 3, alpha: 0.6 });
            pg.circle(cx, cy, r - 4);
            pg.stroke({ color: 0x818cf8, width: 1, alpha: 0.3 });
            pg.circle(cx, cy, r + 3);
            pg.stroke({ color: 0xd4440a, width: 1, alpha: 0.15 });
            pulseLayer.addChild(pg);
          }

          /* ── skill zone overlays (burning ground, storm zones, temp walls) ── */
          destroyContainerChildren(skillVfxLayer);

          // Burning ground — flickering orange/red cells
          if (frame.burningGround && frame.burningGround.length > 0) {
            for (const bg of frame.burningGround) {
              const [bx, by] = bg.pos.split(',').map(Number);
              const g = new Graphics();
              const flicker = 0.3 + Math.random() * 0.3;
              g.rect(bx * CELL + 2, by * CELL + 2, CELL - 4, CELL - 4);
              g.fill({ color: 0xff4400, alpha: flicker });
              g.rect(bx * CELL + 6, by * CELL + 6, CELL - 12, CELL - 12);
              g.fill({ color: 0xffaa00, alpha: flicker * 0.7 });
              skillVfxLayer.addChild(g);
            }
          }

          // Storm zones — swirling purple/cyan circles
          if (frame.stormZones && frame.stormZones.length > 0) {
            for (const sz of frame.stormZones) {
              const sx = sz.cx * CELL + CELL / 2;
              const sy = sz.cy * CELL + CELL / 2;
              const sr = sz.radius * CELL;
              const g = new Graphics();
              g.circle(sx, sy, sr);
              g.fill({ color: 0x4338ca, alpha: 0.12 });
              g.circle(sx, sy, sr);
              g.stroke({ color: 0x818cf8, width: 2, alpha: 0.5 });
              g.circle(sx, sy, sr * 0.6);
              g.stroke({ color: 0x06b6d4, width: 1, alpha: 0.3 });
              skillVfxLayer.addChild(g);
            }
          }

          // Temp walls — stone-colored barrier blocks
          if (frame.tempWalls && frame.tempWalls.length > 0) {
            for (const [wx, wy] of frame.tempWalls) {
              const g = new Graphics();
              g.roundRect(wx * CELL + 1, wy * CELL + 1, CELL - 2, CELL - 2, 3);
              g.fill({ color: 0x6b7280, alpha: 0.8 });
              g.roundRect(wx * CELL + 1, wy * CELL + 1, CELL - 2, CELL - 2, 3);
              g.stroke({ color: 0x9ca3af, width: 1, alpha: 0.6 });
              // Stone texture cross pattern
              g.moveTo(wx * CELL + 4, wy * CELL + CELL / 2);
              g.lineTo(wx * CELL + CELL - 4, wy * CELL + CELL / 2);
              g.stroke({ color: 0x4b5563, width: 1, alpha: 0.4 });
              g.moveTo(wx * CELL + CELL / 2, wy * CELL + 4);
              g.lineTo(wx * CELL + CELL / 2, wy * CELL + CELL - 4);
              g.stroke({ color: 0x4b5563, width: 1, alpha: 0.4 });
              skillVfxLayer.addChild(g);
            }
          }

        } /* end frameChanged */

        /* ── bots (with buff auras & stun indicator) ── */
        const activeBots = new Set<string>();
        for (const bot of frame.bots) {
          if (!bot.alive) continue;
          activeBots.add(bot.id);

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
            hpBg.roundRect(0, -6, CELL, 3, 1);
            hpBg.fill({ color: 0x000000, alpha: 0.6 });
            c.addChild(hpBg);

            const hpBar = new Graphics();
            c.addChild(hpBar);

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
            entry = { container: c, sprite, hpBar, hpBg, nameplate, levelLabel, shadow, trail, baseScaleX, baseScaleY };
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

          // HP bar
          const totalHp = bot.health + (bot.shieldHp || 0);
          const hpRatio = Math.max(0, Math.min(1, totalHp / 100));
          const hpColor = hpRatio > 0.6 ? 0x10b981 : hpRatio > 0.3 ? 0xf59e0b : 0xef4444;
          botEntry.hpBar.clear();
          botEntry.hpBar.roundRect(0, -6, CELL * hpRatio, 3, 1);
          botEntry.hpBar.fill(hpColor);

          // Shield indicator on HP bar
          if (bot.shieldHp && bot.shieldHp > 0) {
            const shieldRatio = Math.min(1, bot.shieldHp / 30);
            botEntry.hpBar.roundRect(0, -6, CELL * shieldRatio, 3, 1);
            botEntry.hpBar.fill({ color: 0x8b5cf6, alpha: 0.6 });
          }

          // Buff aura
          if (bot.buffs) {
            let auraColor = -1;
            if (bot.buffs.damage && bot.buffs.damage > 0) auraColor = 0xb91c1c;
            else if (bot.buffs.speed && bot.buffs.speed > 0) auraColor = 0x06b6d4;
            else if (bot.buffs.magnet && bot.buffs.magnet > 0) auraColor = 0xf59e0b;
            if (auraColor >= 0) {
              botEntry.hpBar.circle(CELL / 2, CELL / 2, CELL / 2 + 3);
              botEntry.hpBar.stroke({ color: auraColor, width: 2, alpha: 0.4 });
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

          // ── Skill visual modifiers ──
          botEntry.sprite.alpha = 1;
          let spriteScale = bobScale;

          // Phase Shift — ghostly transparent blue
          if (bot.phaseShift) {
            botEntry.sprite.alpha = 0.35;
            botEntry.hpBar.circle(CELL / 2, CELL / 2, CELL / 2 + 5);
            botEntry.hpBar.stroke({ color: 0x60a5fa, width: 2, alpha: 0.5 });
            botEntry.hpBar.circle(CELL / 2, CELL / 2, CELL / 2 + 8);
            botEntry.hpBar.stroke({ color: 0x93c5fd, width: 1, alpha: 0.25 });
          }

          // Iron Golem — enlarged + golden shield aura
          if (bot.ironGolem) {
            spriteScale *= 1.25;
            botEntry.hpBar.circle(CELL / 2, CELL / 2, CELL / 2 + 6);
            botEntry.hpBar.stroke({ color: 0xd97706, width: 3, alpha: 0.6 });
            botEntry.hpBar.circle(CELL / 2, CELL / 2, CELL / 2 + 3);
            botEntry.hpBar.fill({ color: 0xfbbf24, alpha: 0.1 });
          }

          // Stone Skin — earthy brown ring
          if (bot.stoneSkin && !bot.ironGolem) {
            botEntry.hpBar.circle(CELL / 2, CELL / 2, CELL / 2 + 4);
            botEntry.hpBar.stroke({ color: 0x92400e, width: 2, alpha: 0.5 });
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
              latest.nameplate.destroy();
              latest.levelLabel.destroy();
              latest.hpBar.destroy();
              latest.hpBg.destroy();
              latest.shadow.destroy();
              latest.container.destroy({ children: false });
              state.botGfx.delete(id);
              state.botDisplayPos.delete(id);
              state.botFacing.delete(id);
              state.lastBotLevel.delete(id);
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

        const playLevelUpSound = async () => {
          if (levelUpSoundDisabledRef.current) return;
          for (const path of LEVEL_UP_SOUND_CANDIDATES) {
            try {
              if (!levelUpSoundRef.current || levelUpSoundPathRef.current !== path) {
                const a = new Audio(path);
                a.preload = 'auto';
                a.volume = 0.85;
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

        /* ── events → particles (capped to prevent unbounded growth) ── */
        if (t > 0.5 && prevFrame && frame.events && state.particles.length < MAX_PARTICLES) {
          for (const evt of frame.events) {
            if (state.particles.length >= MAX_PARTICLES) break;
            if (evt.type === 'damage' && evt.pos) {
              if (typeof evt.target === 'string') flashBotHit(evt.target);
              state.particles.push(
                ...createParticles(particleLayer,
                  evt.pos[0] * CELL + CELL / 2,
                  evt.pos[1] * CELL + CELL / 2,
                  0xff4444, 6, 2, 20)
              );
              state.shakeX = (Math.random() - 0.5) * 3;
              state.shakeY = (Math.random() - 0.5) * 3;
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
            }
            if (evt.type === 'item_collect' && evt.pos) {
              const c = ITEM_COLORS[evt.itemType] ?? 0xffffff;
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
              const bx = evt.pos[0] * CELL + CELL / 2;
              const by = evt.pos[1] * CELL + CELL / 2;
              state.particles.push(
                ...createParticles(particleLayer, bx, by, 0xff4444, 20, 5, 50)
              );
              state.particles.push(
                ...createParticles(particleLayer, bx, by, 0xffaa00, 12, 3, 35)
              );
              state.shakeX = (Math.random() - 0.5) * 8;
              state.shakeY = (Math.random() - 0.5) * 8;
              const blastGfx = new Graphics();
              blastGfx.circle(bx, by, CELL * 1.5);
              blastGfx.fill({ color: 0xff4400, alpha: 0.4 });
              blastGfx.circle(bx, by, CELL);
              blastGfx.fill({ color: 0xff6600, alpha: 0.5 });
              blastGfx.circle(bx, by, CELL * 0.5);
              blastGfx.fill({ color: 0xffaa00, alpha: 0.6 });
              for (let r = 0; r < 8; r++) {
                const a = (r / 8) * Math.PI * 2;
                const len = CELL * (0.6 + Math.random() * 0.4);
                blastGfx.moveTo(bx, by);
                blastGfx.lineTo(bx + Math.cos(a) * len, by + Math.sin(a) * len);
                blastGfx.stroke({ color: 0xff8800, width: 2, alpha: 0.6 });
              }
              particleLayer.addChild(blastGfx);
              state.blastMarks.push({ x: bx, y: by, gfx: blastGfx, life: 90, maxLife: 90 });
            }
            if (evt.type === 'creeper_killed' && evt.pos) {
              const kx = evt.pos[0] * CELL + CELL / 2;
              const ky = evt.pos[1] * CELL + CELL / 2;
              state.particles.push(
                ...createParticles(particleLayer, kx, ky, 0xff2222, 12, 3, 30)
              );
              const deathGfx = new Graphics();
              deathGfx.circle(kx, ky, CELL * 0.5);
              deathGfx.fill({ color: 0xff0000, alpha: 0.5 });
              particleLayer.addChild(deathGfx);
              state.blastMarks.push({ x: kx, y: ky, gfx: deathGfx, life: 40, maxLife: 40 });
            }

            // ── Skill VFX events ──

            // Projectile (Ember Toss, Fireball travel)
            if (evt.type === 'skill_projectile' && evt.endPos) {
              const ex = evt.endPos[0] * CELL + CELL / 2;
              const ey = evt.endPos[1] * CELL + CELL / 2;
              const isInferno = evt.skillId === 'fireball' || evt.skillId === 'ember_toss';
              const color = isInferno ? 0xFF6B35 : 0x4FC3F7;
              const count = evt.skillId === 'fireball' ? 10 : 6;
              state.particles.push(
                ...createParticles(particleLayer, ex, ey, color, count, 2.5, 25)
              );
              if (evt.hitTarget) {
                state.shakeX = (Math.random() - 0.5) * 3;
                state.shakeY = (Math.random() - 0.5) * 3;
              }
            }

            // Explosion (Fireball splash)
            if (evt.type === 'skill_explosion' && evt.pos) {
              const ex = evt.pos[0] * CELL + CELL / 2;
              const ey = evt.pos[1] * CELL + CELL / 2;
              // Big orange/red burst
              state.particles.push(
                ...createParticles(particleLayer, ex, ey, 0xFF4400, 14, 4, 35)
              );
              state.particles.push(
                ...createParticles(particleLayer, ex, ey, 0xFFAA00, 8, 2.5, 28)
              );
              state.shakeX = (Math.random() - 0.5) * 5;
              state.shakeY = (Math.random() - 0.5) * 5;
              // Blast mark ring
              const blastR = new Graphics();
              blastR.circle(ex, ey, CELL * (evt.radius ?? 1) + CELL / 2);
              blastR.fill({ color: 0xff4400, alpha: 0.3 });
              blastR.circle(ex, ey, CELL * 0.6);
              blastR.fill({ color: 0xffaa00, alpha: 0.5 });
              particleLayer.addChild(blastR);
              state.blastMarks.push({ x: ex, y: ey, gfx: blastR, life: 50, maxLife: 50 });
            }

            // Bolt (Shock Bolt)
            if (evt.type === 'skill_bolt' && evt.endPos) {
              const ex = evt.endPos[0] * CELL + CELL / 2;
              const ey = evt.endPos[1] * CELL + CELL / 2;
              state.particles.push(
                ...createParticles(particleLayer, ex, ey, 0x4FC3F7, 8, 3, 22)
              );
              // Draw bolt line briefly
              if (evt.startPos) {
                const sx = evt.startPos[0] * CELL + CELL / 2;
                const sy = evt.startPos[1] * CELL + CELL / 2;
                const boltGfx = new Graphics();
                boltGfx.moveTo(sx, sy);
                // Jagged bolt: 3 segments with random offsets
                const dx = ex - sx, dy = ey - sy;
                for (let seg = 1; seg <= 3; seg++) {
                  const frac = seg / 4;
                  const mx = sx + dx * frac + (Math.random() - 0.5) * 8;
                  const my = sy + dy * frac + (Math.random() - 0.5) * 8;
                  boltGfx.lineTo(mx, my);
                }
                boltGfx.lineTo(ex, ey);
                boltGfx.stroke({ color: 0x4FC3F7, width: 2, alpha: 0.8 });
                boltGfx.stroke({ color: 0xffffff, width: 1, alpha: 0.5 });
                particleLayer.addChild(boltGfx);
                state.blastMarks.push({ x: ex, y: ey, gfx: boltGfx, life: 25, maxLife: 25 });
              }
              if (evt.hitTarget) {
                state.shakeX = (Math.random() - 0.5) * 2;
                state.shakeY = (Math.random() - 0.5) * 2;
              }
            }

            // Lightning Strike (auto-target, from sky)
            if (evt.type === 'skill_lightning' && evt.targetPos) {
              const tx = evt.targetPos[0] * CELL + CELL / 2;
              const ty = evt.targetPos[1] * CELL + CELL / 2;
              // Bright cyan sparks at target
              state.particles.push(
                ...createParticles(particleLayer, tx, ty, 0x67E8F9, 12, 4, 30)
              );
              state.particles.push(
                ...createParticles(particleLayer, tx, ty, 0xffffff, 4, 2, 15)
              );
              // Jagged lightning line from above
              const lightGfx = new Graphics();
              let lx = tx + (Math.random() - 0.5) * CELL * 3;
              let ly = Math.max(0, ty - CELL * 8);
              lightGfx.moveTo(lx, ly);
              const segs = 6;
              for (let s = 1; s <= segs; s++) {
                const frac = s / segs;
                lx = tx + (Math.random() - 0.5) * CELL * (1 - frac) * 3;
                ly = ty - CELL * 8 * (1 - frac);
                lightGfx.lineTo(lx, ly);
              }
              lightGfx.lineTo(tx, ty);
              lightGfx.stroke({ color: 0xffffff, width: 3, alpha: 0.9 });
              lightGfx.stroke({ color: 0x67E8F9, width: 6, alpha: 0.3 });
              // Bright flash circle at target
              lightGfx.circle(tx, ty, CELL * 0.6);
              lightGfx.fill({ color: 0xffffff, alpha: 0.5 });
              particleLayer.addChild(lightGfx);
              state.blastMarks.push({ x: tx, y: ty, gfx: lightGfx, life: 30, maxLife: 30 });
              state.shakeX = (Math.random() - 0.5) * 5;
              state.shakeY = (Math.random() - 0.5) * 5;
            }

            // Zone (Tempest creation)
            if (evt.type === 'skill_zone' && evt.pos) {
              const zx = evt.pos[0] * CELL + CELL / 2;
              const zy = evt.pos[1] * CELL + CELL / 2;
              state.particles.push(
                ...createParticles(particleLayer, zx, zy, 0x818CF8, 10, 3, 30)
              );
            }

            // Buff (Stone Skin, Phase Shift activation)
            if (evt.type === 'skill_buff' && evt.pos) {
              const bx = evt.pos[0] * CELL + CELL / 2;
              const by = evt.pos[1] * CELL + CELL / 2;
              const color = evt.skillId === 'stone_skin' ? 0x9E9E9E
                : evt.skillId === 'phase_shift' ? 0xAB47BC : 0xffffff;
              state.particles.push(
                ...createParticles(particleLayer, bx, by, color, 10, 2, 25)
              );
            }

            // Barrier wall placement
            if (evt.type === 'skill_barrier' && evt.positions) {
              for (const [wx, wy] of evt.positions) {
                const bx = wx * CELL + CELL / 2;
                const by = wy * CELL + CELL / 2;
                state.particles.push(
                  ...createParticles(particleLayer, bx, by, 0x9E9E9E, 4, 1.5, 20)
                );
              }
            }

            // Transform (Iron Golem)
            if (evt.type === 'skill_transform' && evt.pos) {
              const tx = evt.pos[0] * CELL + CELL / 2;
              const ty = evt.pos[1] * CELL + CELL / 2;
              state.particles.push(
                ...createParticles(particleLayer, tx, ty, 0xD97706, 14, 3, 35)
              );
              state.particles.push(
                ...createParticles(particleLayer, tx, ty, 0x9E9E9E, 8, 2, 25)
              );
              state.shakeX = (Math.random() - 0.5) * 4;
              state.shakeY = (Math.random() - 0.5) * 4;
            }

            // Dash (purple trail)
            if (evt.type === 'skill_dash' && evt.startPos && evt.endPos) {
              const sx = evt.startPos[0] * CELL + CELL / 2;
              const sy = evt.startPos[1] * CELL + CELL / 2;
              const ex = evt.endPos[0] * CELL + CELL / 2;
              const ey = evt.endPos[1] * CELL + CELL / 2;
              // Afterimage trail
              const trailGfx = new Graphics();
              trailGfx.moveTo(sx, sy);
              trailGfx.lineTo(ex, ey);
              trailGfx.stroke({ color: 0xAB47BC, width: CELL * 0.4, alpha: 0.3 });
              trailGfx.stroke({ color: 0xE1BEE7, width: 2, alpha: 0.5 });
              // Afterimage dots along the path
              for (let f = 0.2; f <= 0.8; f += 0.3) {
                trailGfx.circle(
                  sx + (ex - sx) * f,
                  sy + (ey - sy) * f,
                  CELL * 0.25
                );
                trailGfx.fill({ color: 0xAB47BC, alpha: 0.2 });
              }
              particleLayer.addChild(trailGfx);
              state.blastMarks.push({ x: ex, y: ey, gfx: trailGfx, life: 30, maxLife: 30 });
              state.particles.push(
                ...createParticles(particleLayer, ex, ey, 0xAB47BC, 6, 2, 20)
              );
            }

            // Teleport (Shadow Strike)
            if (evt.type === 'skill_teleport' && evt.fromPos && evt.toPos) {
              const fx = evt.fromPos[0] * CELL + CELL / 2;
              const fy = evt.fromPos[1] * CELL + CELL / 2;
              const tx = evt.toPos[0] * CELL + CELL / 2;
              const ty = evt.toPos[1] * CELL + CELL / 2;
              // Disappear puff at origin
              state.particles.push(
                ...createParticles(particleLayer, fx, fy, 0x7B1FA2, 10, 3, 25)
              );
              // Appear burst + slash at destination
              state.particles.push(
                ...createParticles(particleLayer, tx, ty, 0xAB47BC, 12, 3.5, 30)
              );
              state.particles.push(
                ...createParticles(particleLayer, tx, ty, 0xffffff, 4, 2, 15)
              );
              // Slash lines at destination
              const slashGfx = new Graphics();
              for (let s = 0; s < 3; s++) {
                const angle = (s / 3) * Math.PI + Math.random() * 0.5;
                const len = CELL * 0.6;
                slashGfx.moveTo(tx - Math.cos(angle) * len, ty - Math.sin(angle) * len);
                slashGfx.lineTo(tx + Math.cos(angle) * len, ty + Math.sin(angle) * len);
                slashGfx.stroke({ color: 0xE1BEE7, width: 2, alpha: 0.7 });
              }
              particleLayer.addChild(slashGfx);
              state.blastMarks.push({ x: tx, y: ty, gfx: slashGfx, life: 25, maxLife: 25 });
              state.shakeX = (Math.random() - 0.5) * 4;
              state.shakeY = (Math.random() - 0.5) * 4;
            }

            // Cone (Inferno Wave)
            if (evt.type === 'skill_cone' && evt.cells) {
              for (const [cx, cy] of evt.cells) {
                const fx = cx * CELL + CELL / 2;
                const fy = cy * CELL + CELL / 2;
                state.particles.push(
                  ...createParticles(particleLayer, fx, fy, 0xFF6B35, 3, 2, 20)
                );
              }
              // Flash overlay on all cone cells
              const coneGfx = new Graphics();
              for (const [cx, cy] of evt.cells) {
                coneGfx.rect(cx * CELL + 2, cy * CELL + 2, CELL - 4, CELL - 4);
                coneGfx.fill({ color: 0xFF4400, alpha: 0.35 });
              }
              particleLayer.addChild(coneGfx);
              state.blastMarks.push({ x: 0, y: 0, gfx: coneGfx, life: 35, maxLife: 35 });
              state.shakeX = (Math.random() - 0.5) * 6;
              state.shakeY = (Math.random() - 0.5) * 6;
            }

            // Skill unlock celebration
            if (evt.type === 'skill_unlock' && evt.pos) {
              const ux = evt.pos[0] * CELL + CELL / 2;
              const uy = evt.pos[1] * CELL + CELL / 2;
              state.particles.push(
                ...createParticles(particleLayer, ux, uy, 0x67E8F9, 10, 3, 30)
              );
              state.particles.push(
                ...createParticles(particleLayer, ux, uy, 0xFDE68A, 6, 2, 25)
              );
            }

            // Skill damage hits
            if (evt.type === 'skill_damage' && evt.pos) {
              if (typeof evt.target === 'string') flashBotHit(evt.target);
              const dx = evt.pos[0] * CELL + CELL / 2;
              const dy = evt.pos[1] * CELL + CELL / 2;
              state.particles.push(
                ...createParticles(particleLayer, dx, dy, 0xFF6B35, 6, 2, 20)
              );
              state.shakeX = (Math.random() - 0.5) * 2;
              state.shakeY = (Math.random() - 0.5) * 2;
            }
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

        const dtMS = ticker.deltaMS;

        // ── live mode (real-time trainer) ──
        if (live && framesRef.current.length > 0) {
          const lastIdx = framesRef.current.length - 1;
          if (state.frameIndex !== lastIdx) {
            state.frameIndex = lastIdx;
            setFrameIndex(lastIdx);
          }
          renderFrame(framesRef.current[state.frameIndex], state.frameIndex > 0 ? framesRef.current[state.frameIndex - 1] : null, 1, dtMS);
          return;
        }

        // ── standard playback mode ──
        if (!state.playing) {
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
            state.elapsed = SPEED_MS; // clamp so t=1
            if (onComplete) onComplete();
            break;
          }
        }

        const t = Math.min(1, state.elapsed / SPEED_MS);
        const f = framesRef.current[state.frameIndex];
        const p = state.frameIndex > 0 ? framesRef.current[state.frameIndex - 1] : null;
        renderFrame(f, p, t, dtMS);
      });
    };

    setup();

    return () => {
      destroyed = true;
      if (appRef.current) {
        appRef.current.destroy(true);
        appRef.current = null;
      }
      for (const timer of stateRef.current.deathCleanupTimers.values()) clearTimeout(timer);
      for (const timer of stateRef.current.hitFlashTimers.values()) clearTimeout(timer);
      stateRef.current.deathCleanupTimers.clear();
      stateRef.current.hitFlashTimers.clear();
      stateRef.current.botGfx.clear();
      stateRef.current.botDisplayPos.clear();
      stateRef.current.botFacing.clear();
      stateRef.current.lastBotLevel.clear();
      stateRef.current.particles = [];
      stateRef.current.blastMarks = [];
      stateRef.current.lastStaticFrame = -1;
    };
  }, [theme]); // Only recreate Pixi app if theme changes or on mount. frames are tracked via Ref.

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
      setFrameIndex(0);
      setMatchSeconds(0);
      setPlaying(true);
    } else {
      setPlaying(!playing);
    }
  };

  const stepFrame = (delta: number) => {
    setPlaying(false);
    const next = Math.max(0, Math.min(frames.length - 1, stateRef.current.frameIndex + delta));
    stateRef.current.frameIndex = next;
    stateRef.current.elapsed = SPEED_MS;
    stateRef.current.lastStaticFrame = -1;
    setFrameIndex(next);
  };

  const restart = () => {
    stateRef.current.frameIndex = 0;
    stateRef.current.elapsed = 0;
    stateRef.current.botDisplayPos.clear();
    stateRef.current.botFacing.clear();
    stateRef.current.lastStaticFrame = -1;
    setFrameIndex(0);
    setMatchSeconds(0);
    setPlaying(true);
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

  /* ── derived data for fullscreen sidebars ── */
  const currentFrame = frames[Math.min(frameIndex, frames.length - 1)];
  const aliveCount = currentFrame?.bots.filter(b => b.alive).length ?? 0;
  const totalBots = currentFrame?.bots.length ?? 0;
  const userBotId = highlightBotId;
  const mm = String(Math.floor(matchSeconds / 60)).padStart(2, '0');
  const ss = String(matchSeconds % 60).padStart(2, '0');

  // Live rankings sort: active bots by score/kills first, eliminated bots pinned to bottom.
  const rankedBots = [...(currentFrame?.bots ?? [])].sort((a, b) => {
    if (a.alive !== b.alive) return a.alive ? -1 : 1;
    const scoreDiff = (b.xp ?? 0) - (a.xp ?? 0);
    if (scoreDiff !== 0) return scoreDiff;
    const killDiff = (b.kills ?? 0) - (a.kills ?? 0);
    if (killDiff !== 0) return killDiff;
    return b.health - a.health;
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
  const isAnnouncementEvent = (evt: any) => evt?.type === 'kill' || evt?.type === 'level_up' || evt?.type === 'levelup';
  const displayEvents: any[] = [];
  const seenAnnouncementIds = new Set<string>();
  for (let i = frameIndex; i >= Math.max(0, frameIndex - 40); i--) {
    const evts = frames[i]?.events ?? [];
    for (let j = evts.length - 1; j >= 0; j--) {
      const evt = evts[j];
      if (!isAnnouncementEvent(evt)) continue;
      const key = `${i}-${j}-${evt.type}-${evt.killer ?? ''}-${evt.victim ?? ''}-${evt.bot ?? ''}-${evt.newLevel ?? ''}`;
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
              <div ref={containerRef} className="w-full h-full flex items-center justify-start" />

              <button
                onClick={() => setIsFullscreen(!isFullscreen)}
                className="absolute top-2 right-2 z-10 p-1.5 bg-mc-black mc-block-border text-mc-textMuted hover:text-mc-textPrimary hover:shadow-mc-glow transition-all group"
                title={isFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen (F)'}
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>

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
              <div className="flex-1 overflow-y-auto p-2">
                {rankedBots.map((bot, index) => {
                  const isTop = index < 3;
                  const isUser = !!userBotId && bot.id === userBotId;
                  const isEliminated = !bot.alive;
                  const rankAnim = rankAnimations[bot.id];
                  const hpPct = Math.max(0, Math.min(100, bot.health ?? 0));
                  const botLevel = Math.max(1, bot.level ?? 1);
                  const botXP = Math.max(0, bot.xp ?? 0);
                  const xpTarget = botLevel < 10
                    ? ([50, 120, 200, 300, 420, 560, 720, 900, 1100][botLevel - 1] ?? 1100)
                    : 1100;
                  const xpPct = Math.max(0, Math.min(100, (botXP / Math.max(1, xpTarget)) * 100));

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
                          }}
                        >
                          {bot.id}
                        </div>
                        <div style={{ marginTop: 3, height: 4, background: '#1a1a1a', border: '1px solid #555555', overflow: 'hidden' }}>
                          <div
                            style={{
                              height: '100%',
                              width: `${hpPct}%`,
                              background: hpPct > 60 ? '#00ff88' : hpPct > 30 ? '#FFD700' : '#ff4444',
                              transition: 'width 180ms linear',
                            }}
                          />
                        </div>
                        <div style={{ marginTop: 2, height: 3, background: '#1a1a1a', border: '1px solid #555555', overflow: 'hidden' }}>
                          <div
                            style={{
                              height: '100%',
                              width: `${xpPct}%`,
                              background: '#8ccc50',
                              transition: 'width 180ms linear',
                            }}
                          />
                        </div>
                      </div>

                      <div
                        style={{
                          fontFamily: '"VT323", monospace',
                          fontSize: '1.5rem',
                          color: '#00ff88',
                          textShadow: '0 0 8px #00ff8866',
                          minWidth: 36,
                          textAlign: 'right',
                        }}
                      >
                        {bot.xp ?? 0}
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
                      className={`w-full flex items-center gap-1 text-left rounded px-1 py-0.5 border transition-all ${
                        hoveredLegendItem?.label === item.label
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
                      className={`w-full flex items-center gap-1 text-left rounded px-1 py-0.5 border transition-all ${
                        hoveredLegendItem?.label === item.label
                          ? 'bg-mc-stone/60 border-mc-grass/70 shadow-mc-glow'
                          : 'bg-transparent border-transparent hover:bg-mc-stone/40 hover:border-mc-border/80'
                      }`}
                      onMouseEnter={() => setHoveredLegendItem(item)}
                      onMouseLeave={() => setHoveredLegendItem((current) => (current?.label === item.label ? null : current))}
                      onFocus={() => setHoveredLegendItem(item)}
                      onBlur={() => setHoveredLegendItem((current) => (current?.label === item.label ? null : current))}
                    >
                      <span style={spriteIconStyle(item.tex ?? 'sugar', 18)} />
                      <span className={`${hoveredLegendItem?.label === item.label ? 'text-mc-textPrimary' : 'text-mc-textMuted'} text-lg`}>
                        {item.label}
                      </span>
                    </button>
                  ))}

                  <button
                    type="button"
                    className={`w-full flex items-center gap-1 text-left rounded px-1 py-0.5 border transition-all ${
                      hoveredLegendItem?.label === CREEPER_LEGEND_DETAIL.label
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
                </div>

                <div className="mt-2 p-3 bg-gradient-to-b from-mc-stone/60 to-mc-black/80 mc-block-border-inset min-h-[96px] space-y-2">
                  {hoveredLegendItem ? (
                    <>
                      <div className="flex items-center gap-1.5">
                        {hoveredLegendItem.tex ? (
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
