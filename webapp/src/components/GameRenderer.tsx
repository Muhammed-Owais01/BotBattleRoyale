'use client';

import { useRef, useEffect, useState } from 'react';
import {
  Application, Container, Graphics, Text, TextStyle,
} from 'pixi.js';
import { Play, Pause, SkipForward, SkipBack, RotateCcw, Maximize2, Minimize2, X } from 'lucide-react';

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
}

interface Props {
  frames: GameFrame[];
  results: any[];
  onComplete?: () => void;
}

/* ───────── constants ───────── */
const CELL = 18;
const GRID_W = 59;
const GRID_H = 39;
const BG = 0x050510;
const WALL_COLOR = 0x3b3b6e;
const SPEED_MS = 120;

const OBSTACLE_COLORS: Record<string, number> = {
  rock: 0x5a5a7a, pit: 0x1a0a2e, ramp: 0x2a6a4a, mud: 0x5a4a2a, ice: 0x6ac8e8,
};

const ITEM_COLORS: Record<string, number> = {
  speed: 0x06b6d4, damage: 0xef4444, health: 0x10b981, shield: 0x8b5cf6, magnet: 0xf59e0b,
  treasure: 0xfbbf24, exp_bottle: 0x22d3ee,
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

/* ───────── procedural pixel-art sprite ───────── */
function hashCode(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  return Math.abs(h);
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

/* ───────── format events for display ───────── */
function formatEvent(evt: any): { text: string; cls: string } {
  switch (evt.type) {
    case 'damage':
      return { text: `⚔ ${evt.attacker} → ${evt.target} (${evt.amount} dmg)`, cls: 'text-red-400' };
    case 'kill':
      return { text: `💀 ${evt.killer} eliminated ${evt.victim}!`, cls: 'text-yellow-400 font-bold' };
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
      return { text: `🌟 ${evt.bot} reached Level ${evt.newLevel}! (${evt.bonus || 'Armor Up'})`, cls: 'text-amber-300 font-bold' };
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
    default:
      return { text: `${evt.type}`, cls: 'text-slate-500' };
  }
}

/* ═══════════════════════════════════════════════════════ */
/*  GAME RENDERER COMPONENT                               */
/* ═══════════════════════════════════════════════════════ */
export default function GameRenderer({ frames, results, onComplete }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const appRef = useRef<Application | null>(null);
  const stateRef = useRef({
    frameIndex: 0,
    playing: true,
    speed: 1,
    elapsed: 0,
    particles: [] as Particle[],
    blastMarks: [] as { x: number; y: number; gfx: Graphics; life: number; maxLife: number }[],
    botGfx: new Map<string, {
      container: Container; sprite: Graphics; hpBar: Graphics;
      hpBg: Graphics; label: Text; levelLabel: Text; shadow: Graphics;
      trail: Graphics;
    }>(),
    botDisplayPos: new Map<string, { x: number; y: number }>(),
    shakeX: 0,
    shakeY: 0,
    lastStaticFrame: -1,
  });

  const MAX_PARTICLES = 200;

  const [frameIndex, setFrameIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);

  /* ── initialize PixiJS ── */
  useEffect(() => {
    if (!containerRef.current || frames.length === 0) return;

    const el = containerRef.current;
    let destroyed = false;

    const setup = async () => {
      const app = new Application();
      const canvasW = GRID_W * CELL;
      const canvasH = GRID_H * CELL;

      await app.init({
        width: canvasW,
        height: canvasH,
        backgroundColor: BG,
        antialias: true,
        resolution: window.devicePixelRatio || 2,
        autoDensity: true,
      });

      if (destroyed) { app.destroy(); return; }

      appRef.current = app;
      el.innerHTML = '';
      el.appendChild(app.canvas as HTMLCanvasElement);

      const canvas = app.canvas as HTMLCanvasElement;
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      canvas.style.objectFit = 'contain';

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

      worldContainer.addChild(bgLayer, dangerLayer, obstacleLayer, itemLayer, creeperLayer, botLayer, pulseLayer, particleLayer);
      app.stage.addChild(worldContainer);

      /* ── organic background (no visible grid) ── */
      const bgGfx = new Graphics();

      // Deterministic noise helper
      const noise2d = (x: number, y: number) => {
        const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
        return v - Math.floor(v);
      };

      // Solid dark base
      bgGfx.rect(0, 0, GRID_W * CELL, GRID_H * CELL);
      bgGfx.fill(BG);

      // Subtle terrain variation — organic color patches (no grid alignment)
      for (let px = 0; px < GRID_W * CELL; px += 6) {
        for (let py = 0; py < GRID_H * CELL; py += 6) {
          const n = noise2d(px * 0.017, py * 0.021);
          const n2 = noise2d(px * 0.009 + 50, py * 0.013 + 80);
          if (n > 0.55) {
            bgGfx.circle(px + n2 * 4, py + n * 4, 3 + n2 * 3);
            bgGfx.fill({ color: 0x0a0a20, alpha: 0.3 + n2 * 0.15 });
          }
          if (n > 0.78) {
            bgGfx.circle(px + n * 3, py + n2 * 3, 2);
            bgGfx.fill({ color: 0x12123a, alpha: 0.2 });
          }
        }
      }

      // Sparse subtle ground markings (scratches / scuff marks — not aligned to grid)
      for (let i = 0; i < 60; i++) {
        const sx = noise2d(i + 1, 0.3) * GRID_W * CELL;
        const sy = noise2d(0.3, i + 1) * GRID_H * CELL;
        const angle = noise2d(i, i) * Math.PI * 2;
        const len = 8 + noise2d(i * 3, 7) * 20;
        bgGfx.moveTo(sx, sy);
        bgGfx.lineTo(sx + Math.cos(angle) * len, sy + Math.sin(angle) * len);
        bgGfx.stroke({ color: 0x1a1a3e, width: 0.5, alpha: 0.15 });
      }

      // Faint vignette glow at center
      const vcx = GRID_W * CELL / 2, vcy = GRID_H * CELL / 2;
      bgGfx.circle(vcx, vcy, GRID_W * CELL * 0.4);
      bgGfx.fill({ color: 0x0c0c2a, alpha: 0.15 });

      bgLayer.addChild(bgGfx);

      /* ── walls (border + inner — organic rounded look) ── */
      const wallGfx = new Graphics();
      const wallSet = new Set<string>();
      const firstFrame = frames[0];
      if (firstFrame?.walls) {
        for (const [wx, wy] of firstFrame.walls) wallSet.add(`${wx},${wy}`);
      }
      for (let x = 0; x < GRID_W; x++) { wallSet.add(`${x},0`); wallSet.add(`${x},${GRID_H - 1}`); }
      for (let y = 0; y < GRID_H; y++) { wallSet.add(`0,${y}`); wallSet.add(`${GRID_W - 1},${y}`); }

      // Noise helper for wall variation
      const wrand = (x: number, y: number, s: number) => {
        const v = Math.sin(x * 127.1 + y * 311.7 + s * 73.13) * 43758.5453;
        return v - Math.floor(v);
      };

      // First pass: soft glow halos behind walls
      for (const key of wallSet) {
        const [wx, wy] = key.split(',').map(Number);
        const isBorder = wx === 0 || wx === GRID_W - 1 || wy === 0 || wy === GRID_H - 1;
        if (isBorder) continue;
        const cx = wx * CELL + CELL / 2, cy = wy * CELL + CELL / 2;
        wallGfx.circle(cx, cy, CELL * 0.75);
        wallGfx.fill({ color: 0x2a2a60, alpha: 0.12 });
      }

      // Second pass: wall bodies
      for (const key of wallSet) {
        const [wx, wy] = key.split(',').map(Number);
        const isBorder = wx === 0 || wx === GRID_W - 1 || wy === 0 || wy === GRID_H - 1;
        const cx = wx * CELL + CELL / 2, cy = wy * CELL + CELL / 2;

        if (isBorder) {
          // Border walls: solid with slight color variation
          const shade = wrand(wx, wy, 0) > 0.5 ? 0x3b3b6e : 0x353568;
          wallGfx.roundRect(wx * CELL + 0.5, wy * CELL + 0.5, CELL - 1, CELL - 1, 2);
          wallGfx.fill(shade);
        } else {
          // Inner walls: organic rounded blob style
          const r = CELL * (0.52 + wrand(wx, wy, 1) * 0.12);
          const jx = (wrand(wx, wy, 2) - 0.5) * 2;
          const jy = (wrand(wx, wy, 3) - 0.5) * 2;

          // Main body
          wallGfx.circle(cx + jx, cy + jy, r);
          wallGfx.fill(0x4a4a7e);

          // Highlight (top-left)
          wallGfx.circle(cx + jx - 2, cy + jy - 2, r * 0.6);
          wallGfx.fill({ color: 0x6a6a9e, alpha: 0.2 });

          // Dark crevice (bottom-right)
          wallGfx.circle(cx + jx + 1.5, cy + jy + 1.5, r * 0.55);
          wallGfx.fill({ color: 0x2a2a5a, alpha: 0.15 });

          // Texture dots
          for (let d = 0; d < 2; d++) {
            const da = wrand(wx, wy, d + 10) * Math.PI * 2;
            const dd = r * 0.3 * wrand(wx, wy, d + 20);
            wallGfx.circle(cx + jx + Math.cos(da) * dd, cy + jy + Math.sin(da) * dd, 1);
            wallGfx.fill({ color: 0x3a3a6a, alpha: 0.4 });
          }
        }
      }
      bgLayer.addChild(wallGfx);

      /* ── ambient layer (floating dust motes — created once, animated in ticker) ── */
      const ambientLayer = new Container();
      worldContainer.addChildAt(ambientLayer, 1); // just above bgLayer
      interface AmbientMote { gfx: Graphics; x: number; y: number; vx: number; vy: number; phase: number; }
      const ambientMotes: AmbientMote[] = [];
      for (let i = 0; i < 40; i++) {
        const g = new Graphics();
        const sz = 1 + Math.random() * 1.5;
        g.circle(0, 0, sz);
        g.fill({ color: 0x4f46e5, alpha: 0.15 + Math.random() * 0.1 });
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
          dg.fill({ color: 0xff0000, alpha: 0.08 });
          // bottom
          dg.rect(0, (b.maxY + 1) * CELL, GRID_W * CELL, (GRID_H - b.maxY - 1) * CELL);
          dg.fill({ color: 0xff0000, alpha: 0.08 });
          // left
          dg.rect(0, b.minY * CELL, b.minX * CELL, (b.maxY - b.minY + 1) * CELL);
          dg.fill({ color: 0xff0000, alpha: 0.08 });
          // right
          dg.rect((b.maxX + 1) * CELL, b.minY * CELL, (GRID_W - b.maxX - 1) * CELL, (b.maxY - b.minY + 1) * CELL);
          dg.fill({ color: 0xff0000, alpha: 0.08 });
          // zone border lines
          dg.rect(b.minX * CELL, b.minY * CELL, (b.maxX - b.minX + 1) * CELL, 1);
          dg.fill({ color: 0xff4444, alpha: 0.4 });
          dg.rect(b.minX * CELL, (b.maxY + 1) * CELL - 1, (b.maxX - b.minX + 1) * CELL, 1);
          dg.fill({ color: 0xff4444, alpha: 0.4 });
          dg.rect(b.minX * CELL, b.minY * CELL, 1, (b.maxY - b.minY + 1) * CELL);
          dg.fill({ color: 0xff4444, alpha: 0.4 });
          dg.rect((b.maxX + 1) * CELL - 1, b.minY * CELL, 1, (b.maxY - b.minY + 1) * CELL);
          dg.fill({ color: 0xff4444, alpha: 0.4 });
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

          for (const cluster of clusters) {
            const g = new Graphics();
            const half = CELL / 2;

            if (cluster.type === 'mud') {
              // ── MUD: Organic brown blobs with puddles ──
              // Base layer: opaque overlapping circles → merged blob shape
              for (const [cx, cy] of cluster.cells) {
                const px = cx * CELL + half;
                const py = cy * CELL + half;
                const jx = (srand(cx, cy, 0) - 0.5) * CELL * 0.2;
                const jy = (srand(cx, cy, 1) - 0.5) * CELL * 0.2;
                // Main blob circle (opaque so overlaps merge seamlessly)
                g.circle(px + jx, py + jy, CELL * 0.62);
                g.fill(0x4a3a1a);
                // Outer splatter blobs for irregular edges
                for (let s = 0; s < 4; s++) {
                  const a = srand(cx, cy, s + 10) * Math.PI * 2;
                  const d = CELL * (0.3 + srand(cx, cy, s + 20) * 0.35);
                  const r = CELL * (0.12 + srand(cx, cy, s + 30) * 0.18);
                  g.circle(px + Math.cos(a) * d, py + Math.sin(a) * d, r);
                  g.fill(0x4a3a1a);
                }
              }
              // Darker interior variation
              for (const [cx, cy] of cluster.cells) {
                const px = cx * CELL + half;
                const py = cy * CELL + half;
                const jx = (srand(cx, cy, 3) - 0.5) * CELL * 0.35;
                const jy = (srand(cx, cy, 4) - 0.5) * CELL * 0.35;
                g.ellipse(px + jx, py + jy, CELL * 0.32, CELL * 0.24);
                g.fill({ color: 0x3a2510, alpha: 0.6 });
              }
              // Wet puddle highlights
              for (const [cx, cy] of cluster.cells) {
                const px = cx * CELL + half;
                const py = cy * CELL + half;
                const jx = (srand(cx, cy, 5) - 0.5) * CELL * 0.3;
                const jy = (srand(cx, cy, 6) - 0.5) * CELL * 0.3;
                // Dark puddle
                g.ellipse(px + jx, py + jy, CELL * 0.2, CELL * 0.14);
                g.fill({ color: 0x1a1005, alpha: 0.45 });
                // Ripple ring
                g.circle(px + jx, py + jy, CELL * 0.13);
                g.stroke({ color: 0x7a6a3a, width: 0.6, alpha: 0.35 });
                // Small specks around puddle
                for (let s = 0; s < 2; s++) {
                  const sa = srand(cx, cy, s + 40) * Math.PI * 2;
                  const sd = CELL * 0.22;
                  g.circle(px + jx + Math.cos(sa) * sd, py + jy + Math.sin(sa) * sd, 1);
                  g.fill({ color: 0x6a5a2a, alpha: 0.5 });
                }
              }

            } else if (cluster.type === 'ice') {
              // ── ICE: Frozen patches with soft glow edges ──
              // Base icy blobs (opaque, merge seamlessly)
              for (const [cx, cy] of cluster.cells) {
                const px = cx * CELL + half;
                const py = cy * CELL + half;
                const jx = (srand(cx, cy, 0) - 0.5) * CELL * 0.15;
                const jy = (srand(cx, cy, 1) - 0.5) * CELL * 0.15;
                // Outer glow
                g.circle(px + jx, py + jy, CELL * 0.72);
                g.fill({ color: 0x3a8aaa, alpha: 0.25 });
                // Main ice body
                g.circle(px + jx, py + jy, CELL * 0.58);
                g.fill(0x5ab8d8);
                // Edge splatters for irregular shape
                for (let s = 0; s < 3; s++) {
                  const a = srand(cx, cy, s + 10) * Math.PI * 2;
                  const d = CELL * (0.28 + srand(cx, cy, s + 20) * 0.3);
                  const r = CELL * (0.1 + srand(cx, cy, s + 30) * 0.15);
                  g.circle(px + Math.cos(a) * d, py + Math.sin(a) * d, r);
                  g.fill(0x5ab8d8);
                }
              }
              // Highlights — bright patches on surface
              for (const [cx, cy] of cluster.cells) {
                const px = cx * CELL + half;
                const py = cy * CELL + half;
                const hx = (srand(cx, cy, 3) - 0.5) * CELL * 0.25;
                const hy = (srand(cx, cy, 4) - 0.5) * CELL * 0.25;
                g.ellipse(px + hx - CELL * 0.1, py + hy - CELL * 0.12, CELL * 0.18, CELL * 0.1);
                g.fill({ color: 0xffffff, alpha: 0.3 });
              }
              // Crystalline crack lines across cluster
              for (const [cx, cy] of cluster.cells) {
                const px = cx * CELL + half;
                const py = cy * CELL + half;
                const a1 = srand(cx, cy, 5) * Math.PI * 2;
                const a2 = a1 + 1.2 + srand(cx, cy, 6) * 1.5;
                const r1 = CELL * 0.3;
                g.moveTo(px + Math.cos(a1) * r1, py + Math.sin(a1) * r1);
                g.lineTo(px, py);
                g.lineTo(px + Math.cos(a2) * r1, py + Math.sin(a2) * r1);
                g.stroke({ color: 0xffffff, width: 0.5, alpha: 0.2 });
                // Sparkle dot
                g.circle(px + (srand(cx, cy, 7) - 0.5) * CELL * 0.3, py + (srand(cx, cy, 8) - 0.5) * CELL * 0.3, 1.2);
                g.fill({ color: 0xffffff, alpha: 0.45 });
              }

            } else if (cluster.type === 'pit') {
              // ── PIT: Dark abyssal voids with glow rim ──
              for (const [cx, cy] of cluster.cells) {
                const px = cx * CELL + half;
                const py = cy * CELL + half;
                const jx = (srand(cx, cy, 0) - 0.5) * CELL * 0.1;
                const jy = (srand(cx, cy, 1) - 0.5) * CELL * 0.1;
                // Outer purple glow haze
                g.circle(px + jx, py + jy, CELL * 0.7);
                g.fill({ color: 0x1a0a30, alpha: 0.5 });
              }
              for (const [cx, cy] of cluster.cells) {
                const px = cx * CELL + half;
                const py = cy * CELL + half;
                const jx = (srand(cx, cy, 0) - 0.5) * CELL * 0.1;
                const jy = (srand(cx, cy, 1) - 0.5) * CELL * 0.1;
                // Dark void circle
                g.circle(px + jx, py + jy, CELL * 0.52);
                g.fill(0x050010);
                // Deepest center
                g.circle(px + jx, py + jy, CELL * 0.3);
                g.fill(0x020008);
              }
              // Glow rim on each cell
              for (const [cx, cy] of cluster.cells) {
                const px = cx * CELL + half;
                const py = cy * CELL + half;
                const jx = (srand(cx, cy, 0) - 0.5) * CELL * 0.1;
                const jy = (srand(cx, cy, 1) - 0.5) * CELL * 0.1;
                g.circle(px + jx, py + jy, CELL * 0.48);
                g.stroke({ color: 0x7a3acc, width: 1.3, alpha: 0.35 });
                // Central glow spec
                g.circle(px + jx, py + jy, 1.5);
                g.fill({ color: 0xaa66ff, alpha: 0.25 });
              }

            } else if (cluster.type === 'ramp') {
              // ── RAMP: Organic raised green mound with direction indicator ──
              for (const [cx, cy] of cluster.cells) {
                const px = cx * CELL + half;
                const py = cy * CELL + half;
                const jx = (srand(cx, cy, 0) - 0.5) * CELL * 0.12;
                const jy = (srand(cx, cy, 1) - 0.5) * CELL * 0.12;
                // Green mound blob
                g.circle(px + jx, py + jy, CELL * 0.58);
                g.fill(0x1a5a3a);
                for (let s = 0; s < 2; s++) {
                  const a = srand(cx, cy, s + 10) * Math.PI * 2;
                  const d = CELL * 0.25;
                  g.circle(px + Math.cos(a) * d, py + Math.sin(a) * d, CELL * 0.18);
                  g.fill(0x1a5a3a);
                }
              }
              // Lighter raised center
              for (const [cx, cy] of cluster.cells) {
                const px = cx * CELL + half;
                const py = cy * CELL + half;
                g.circle(px, py, CELL * 0.35);
                g.fill({ color: 0x2a7a4a, alpha: 0.5 });
              }
              // Direction arrows per cell
              const dir = cluster.obs.direction || 'UP';
              for (const [cx, cy] of cluster.cells) {
                const mx = cx * CELL + half, my = cy * CELL + half;
                const a = CELL * 0.22;
                if (dir === 'UP') {
                  g.moveTo(mx - a, my + a * 0.5); g.lineTo(mx, my - a * 0.6); g.lineTo(mx + a, my + a * 0.5);
                } else if (dir === 'DOWN') {
                  g.moveTo(mx - a, my - a * 0.5); g.lineTo(mx, my + a * 0.6); g.lineTo(mx + a, my - a * 0.5);
                } else if (dir === 'LEFT') {
                  g.moveTo(mx + a * 0.5, my - a); g.lineTo(mx - a * 0.6, my); g.lineTo(mx + a * 0.5, my + a);
                } else {
                  g.moveTo(mx - a * 0.5, my - a); g.lineTo(mx + a * 0.6, my); g.lineTo(mx - a * 0.5, my + a);
                }
                g.stroke({ color: 0xffffff, width: 1.2, alpha: 0.45 });
              }

            } else {
              // ── ROCK: Irregular stone shapes with cracks ──
              // First pass: big irregular blobs per cell
              for (const [cx, cy] of cluster.cells) {
                const px = cx * CELL + half;
                const py = cy * CELL + half;
                const jx = (srand(cx, cy, 0) - 0.5) * CELL * 0.15;
                const jy = (srand(cx, cy, 1) - 0.5) * CELL * 0.15;
                // Draw rock as irregular polygon (6-8 vertices)
                const verts = 6 + Math.floor(srand(cx, cy, 2) * 3);
                const baseR = CELL * 0.52;
                g.moveTo(
                  px + jx + Math.cos(0) * (baseR + (srand(cx, cy, 100) - 0.5) * CELL * 0.2),
                  py + jy + Math.sin(0) * (baseR + (srand(cx, cy, 101) - 0.5) * CELL * 0.2),
                );
                for (let v = 1; v <= verts; v++) {
                  const angle = (v / verts) * Math.PI * 2;
                  const rr = baseR + (srand(cx, cy, v + 50) - 0.5) * CELL * 0.25;
                  g.lineTo(px + jx + Math.cos(angle) * rr, py + jy + Math.sin(angle) * rr);
                }
                g.closePath();
                g.fill(0x5a5a7a);
              }
              // Highlight edges on top-left
              for (const [cx, cy] of cluster.cells) {
                const px = cx * CELL + half;
                const py = cy * CELL + half;
                g.ellipse(px - CELL * 0.1, py - CELL * 0.12, CELL * 0.22, CELL * 0.16);
                g.fill({ color: 0x7a7a9a, alpha: 0.35 });
              }
              // Cracks based on HP
              for (const [cx, cy] of cluster.cells) {
                const cellObs = obsMap[`${cx},${cy}`];
                if (!cellObs || cellObs.hp === undefined) continue;
                const px = cx * CELL + half;
                const py = cy * CELL + half;
                if (cellObs.hp < 30) {
                  const a1 = srand(cx, cy, 80) * Math.PI * 2;
                  const a2 = a1 + 1.5 + srand(cx, cy, 81);
                  g.moveTo(px + Math.cos(a1) * CELL * 0.35, py + Math.sin(a1) * CELL * 0.35);
                  g.lineTo(px, py);
                  g.lineTo(px + Math.cos(a2) * CELL * 0.35, py + Math.sin(a2) * CELL * 0.35);
                  g.stroke({ color: 0x2a2a4a, width: 1.3, alpha: 0.8 });
                }
                if (cellObs.hp < 15) {
                  const a3 = srand(cx, cy, 82) * Math.PI * 2;
                  g.moveTo(px, py);
                  g.lineTo(px + Math.cos(a3) * CELL * 0.4, py + Math.sin(a3) * CELL * 0.4);
                  g.stroke({ color: 0x1a1a3a, width: 1.6, alpha: 0.9 });
                  // Debris chips
                  g.circle(px + (srand(cx, cy, 83) - 0.5) * CELL * 0.3, py + (srand(cx, cy, 84) - 0.5) * CELL * 0.3, 1.3);
                  g.fill({ color: 0x4a4a6a, alpha: 0.6 });
                }
              }
            }
            obstacleLayer.addChild(g);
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
            const s = CELL / 3; // scale factor for icons

            // Glow circle
            g.circle(ix, iy, CELL / 2 + 2);
            g.fill({ color, alpha: 0.15 });

            if (item.type === 'speed') {
              g.moveTo(ix + s * 0.3, iy - s);
              g.lineTo(ix - s * 0.3, iy - s * 0.15);
              g.lineTo(ix + s * 0.3, iy);
              g.lineTo(ix - s * 0.3, iy + s);
              g.stroke({ color, width: 2 });
            } else if (item.type === 'damage') {
              g.moveTo(ix - s, iy - s);
              g.lineTo(ix + s, iy + s);
              g.stroke({ color, width: 2 });
              g.moveTo(ix + s, iy - s);
              g.lineTo(ix - s, iy + s);
              g.stroke({ color, width: 2 });
            } else if (item.type === 'health') {
              const t = s * 0.35;
              g.rect(ix - t, iy - s, t * 2, s * 2);
              g.fill(color);
              g.rect(ix - s, iy - t, s * 2, t * 2);
              g.fill(color);
            } else if (item.type === 'shield') {
              g.circle(ix, iy, s);
              g.stroke({ color, width: 2 });
              g.circle(ix, iy, s * 0.35);
              g.fill(color);
            } else if (item.type === 'magnet') {
              g.moveTo(ix - s, iy + s);
              g.lineTo(ix - s, iy - s * 0.3);
              g.lineTo(ix - s * 0.3, iy - s);
              g.lineTo(ix + s * 0.3, iy - s);
              g.lineTo(ix + s, iy - s * 0.3);
              g.lineTo(ix + s, iy + s);
              g.stroke({ color, width: 2 });
            } else if (item.type === 'treasure') {
              // Treasure chest icon — golden box with lid
              const bw = s * 1.4, bh = s * 0.9;
              // Chest body
              g.rect(ix - bw / 2, iy - bh / 4, bw, bh);
              g.fill(0xb8860b);
              // Chest lid (trapezoid top)
              g.moveTo(ix - bw / 2 - 1, iy - bh / 4);
              g.lineTo(ix - bw / 2 + 1, iy - bh / 4 - bh * 0.5);
              g.lineTo(ix + bw / 2 - 1, iy - bh / 4 - bh * 0.5);
              g.lineTo(ix + bw / 2 + 1, iy - bh / 4);
              g.closePath();
              g.fill(0xdaa520);
              // Lock / clasp in center
              g.circle(ix, iy + bh * 0.15, s * 0.2);
              g.fill(0xffd700);
              // Sparkle particles
              g.circle(ix - s * 0.5, iy - s * 0.8, 1.2);
              g.fill({ color: 0xfff8dc, alpha: 0.8 });
              g.circle(ix + s * 0.6, iy - s * 0.6, 1);
              g.fill({ color: 0xfff8dc, alpha: 0.6 });
              // Outer golden glow
              g.circle(ix, iy, CELL / 2 + 3);
              g.stroke({ color: 0xfbbf24, width: 1.5, alpha: 0.3 });
            } else if (item.type === 'exp_bottle') {
              // EXP bottle icon — potion bottle shape
              const bw = s * 0.5, bh = s * 1.2;
              // Bottle body (rounded rect)
              g.roundRect(ix - bw / 2, iy - bh / 4, bw, bh, 2);
              g.fill(0x06b6d4);
              // Bottle neck
              g.rect(ix - bw / 4, iy - bh / 4 - bh * 0.3, bw / 2, bh * 0.35);
              g.fill(0x0891b2);
              // Cork
              g.roundRect(ix - bw / 3, iy - bh / 4 - bh * 0.35, bw * 0.66, bh * 0.12, 1);
              g.fill(0x92400e);
              // Liquid shimmer inside bottle
              g.roundRect(ix - bw / 2 + 1, iy + bh * 0.15, bw - 2, bh * 0.4, 1);
              g.fill({ color: 0x67e8f9, alpha: 0.6 });
              // XP label star
              g.star(ix, iy + bh * 0.05, 4, s * 0.2, s * 0.1);
              g.fill(0xffffff);
              // Cyan glow
              g.circle(ix, iy, CELL / 2 + 3);
              g.stroke({ color: 0x22d3ee, width: 1.5, alpha: 0.3 });
            } else {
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
          pg.stroke({ color: 0x4f46e5, width: 1, alpha: 0.15 });
          pulseLayer.addChild(pg);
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

            const sprite = new Graphics();
            drawPixelBot(sprite, bot.id, bot.color, CELL);
            c.addChild(sprite);

            const hpBg = new Graphics();
            hpBg.roundRect(0, -6, CELL, 3, 1);
            hpBg.fill({ color: 0x000000, alpha: 0.6 });
            c.addChild(hpBg);

            const hpBar = new Graphics();
            c.addChild(hpBar);

            const style = new TextStyle({
              fontSize: 10,
              fill: 0xffffff,
              fontWeight: 'bold',
              fontFamily: '"Press Start 2P", monospace',
              dropShadow: {
                alpha: 0.5,
                blur: 2,
                color: 0x000000,
                distance: 1,
              }
            });
            const label = new Text({ text: bot.id.slice(0, 8), style });
            label.anchor.set(0.5, 1);
            label.x = CELL / 2;
            label.y = -8;
            c.addChild(label);

            const levelStyle = new TextStyle({
              fontSize: 8,
              fill: 0xfbbf24,
              fontWeight: 'bold',
              fontFamily: '"Press Start 2P", monospace',
              dropShadow: {
                alpha: 0.5,
                blur: 2,
                color: 0x000000,
                distance: 1,
              }
            });
            const levelLabel = new Text({ text: `Lv${bot.level ?? 1}`, style: levelStyle });
            levelLabel.anchor.set(0.5, 1);
            levelLabel.x = CELL / 2;
            levelLabel.y = -16;
            c.addChild(levelLabel);

            const trail = new Graphics();
            // Put trail behind bot in same container or separate layer
            // For now, let's put it in the worldContainer but behind botLayer
            worldContainer.addChildAt(trail, worldContainer.getChildIndex(botLayer));

            botLayer.addChild(c);
            entry = { container: c, sprite, hpBar, hpBg, label, levelLabel, shadow, trail };
            state.botGfx.set(bot.id, entry);
          }

          const botEntry = entry!; // We just ensured it's not undefined

          // Compute interpolated target position (linear — no easing for position)
          let targetX = bot.x * CELL;
          let targetY = bot.y * CELL;
          if (prevFrame) {
            const prev = prevFrame.bots.find(b => b.id === bot.id && b.alive);
            if (prev) {
              targetX = lerp(prev.x * CELL, bot.x * CELL, t);
              targetY = lerp(prev.y * CELL, bot.y * CELL, t);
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
            const smoothness = 18;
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
          botEntry.sprite.y = bobY;
          botEntry.sprite.scale.set(bobScale);

          botEntry.container.x = bx + state.shakeX;
          botEntry.container.y = by + state.shakeY;
          botEntry.container.visible = true;

          // Update label dynamically with current level
          botEntry.label.text = `${bot.id.slice(0, 8)}`;
          botEntry.levelLabel.text = `Lv${bot.level ?? 1}`;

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
            if (bot.buffs.damage && bot.buffs.damage > 0) auraColor = 0xef4444;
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

          botEntry.sprite.alpha = 1;
        }

        // Hide dead bots
        for (const [id, ent] of state.botGfx) {
          if (!activeBots.has(id)) {
            ent.container.visible = false;
            ent.trail.clear();
          }
        }

        /* ── events → particles (capped to prevent unbounded growth) ── */
        if (t > 0.5 && prevFrame && frame.events && state.particles.length < MAX_PARTICLES) {
          for (const evt of frame.events) {
            if (state.particles.length >= MAX_PARTICLES) break;
            if (evt.type === 'damage' && evt.pos) {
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
              // Big golden particle burst for treasure
              state.particles.push(
                ...createParticles(particleLayer,
                  evt.pos[0] * CELL + CELL / 2,
                  evt.pos[1] * CELL + CELL / 2,
                  0xfbbf24, 14, 3, 35)
              );
            }
            if (evt.type === 'level_up' && evt.pos) {
              // Bright burst for level up
              state.particles.push(
                ...createParticles(particleLayer,
                  evt.pos[0] * CELL + CELL / 2,
                  evt.pos[1] * CELL + CELL / 2,
                  0xfde68a, 12, 3.5, 40)
              );
            }
            if (evt.type === 'creeper_explode' && evt.pos) {
              // Big red/orange explosion burst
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
              // Blast mark that persists ~1.5 sec (90 frames at 60fps)
              const blastGfx = new Graphics();
              blastGfx.circle(bx, by, CELL * 1.5);
              blastGfx.fill({ color: 0xff4400, alpha: 0.4 });
              blastGfx.circle(bx, by, CELL);
              blastGfx.fill({ color: 0xff6600, alpha: 0.5 });
              blastGfx.circle(bx, by, CELL * 0.5);
              blastGfx.fill({ color: 0xffaa00, alpha: 0.6 });
              // Blast icon: explosion star shape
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
              // Red flash then fade when creeper is killed
              const kx = evt.pos[0] * CELL + CELL / 2;
              const ky = evt.pos[1] * CELL + CELL / 2;
              // Red death burst
              state.particles.push(
                ...createParticles(particleLayer, kx, ky, 0xff2222, 12, 3, 30)
              );
              // Small red fade mark
              const deathGfx = new Graphics();
              deathGfx.circle(kx, ky, CELL * 0.5);
              deathGfx.fill({ color: 0xff0000, alpha: 0.5 });
              particleLayer.addChild(deathGfx);
              state.blastMarks.push({ x: kx, y: ky, gfx: deathGfx, life: 40, maxLife: 40 });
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

        // Frame advancement
        if (!state.playing) {
          const f = frames[state.frameIndex];
          const p = state.frameIndex > 0 ? frames[state.frameIndex - 1] : null;
          renderFrame(f, p, 1, dtMS);
          return;
        }

        state.elapsed += dtMS * state.speed;
        // Carry over excess time instead of discarding it (avoids micro-stutters)
        while (state.elapsed >= SPEED_MS) {
          state.elapsed -= SPEED_MS;
          if (state.frameIndex < frames.length - 1) {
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
        const f = frames[state.frameIndex];
        const p = state.frameIndex > 0 ? frames[state.frameIndex - 1] : null;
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
      stateRef.current.botGfx.clear();
      stateRef.current.botDisplayPos.clear();
      stateRef.current.particles = [];
      stateRef.current.blastMarks = [];
      stateRef.current.lastStaticFrame = -1;
    };
  }, [frames]);

  /* ── sync state refs ── */
  useEffect(() => { stateRef.current.playing = playing; }, [playing]);
  useEffect(() => { stateRef.current.speed = speed; }, [speed]);

  /* ── playback controls ── */
  const togglePlay = () => {
    if (stateRef.current.frameIndex >= frames.length - 1) {
      stateRef.current.frameIndex = 0;
      stateRef.current.elapsed = 0;
      stateRef.current.botDisplayPos.clear();
      stateRef.current.lastStaticFrame = -1;
      setFrameIndex(0);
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
    stateRef.current.lastStaticFrame = -1;
    setFrameIndex(0);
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

  if (frames.length === 0) return null;

  /* ── derived data for scoreboard ── */
  const currentFrame = frames[Math.min(frameIndex, frames.length - 1)];
  const aliveCount = currentFrame?.bots.filter(b => b.alive).length ?? 0;
  const totalBots = currentFrame?.bots.length ?? 0;

  // Sort: alive first (by health desc), then dead
  const sortedBots = [...(currentFrame?.bots ?? [])].sort((a, b) => {
    if (a.alive !== b.alive) return a.alive ? -1 : 1;
    return b.health - a.health;
  });

  // Accumulate recent events from nearby frames
  const recentEvents: any[] = [];
  for (let i = Math.max(0, frameIndex - 4); i <= frameIndex; i++) {
    const evts = frames[i]?.events;
    if (evts) recentEvents.push(...evts);
  }
  const displayEvents = recentEvents.slice(-8);

  return (
    <div className={isFullscreen
      ? 'fixed inset-0 z-[9999] bg-[#050510] flex flex-col'
      : 'flex flex-col h-full'
    }>
      <div className="flex flex-1 min-h-0">

        {/* ── Game Canvas + Event Overlay ── */}
        <div className="flex-1 relative bg-[#050510] flex items-center justify-center overflow-hidden">
          <div ref={containerRef} className="w-full h-full flex items-center justify-center" />

          {/* Fullscreen Toggle */}
          <button
            onClick={() => setIsFullscreen(!isFullscreen)}
            className="absolute top-2 right-2 z-10 p-1.5 bg-mc-black mc-block-border text-mc-textMuted hover:text-mc-textPrimary hover:shadow-mc-glow transition-all group"
            title={isFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen (F)'}
          >
            {isFullscreen
              ? <Minimize2 className="w-4 h-4" />
              : <Maximize2 className="w-4 h-4" />
            }
          </button>

          {/* Event Log Overlay */}
          {displayEvents.length > 0 && (
            <div className={`absolute bottom-1 left-1 bg-mc-black/90 mc-block-border pointer-events-none ${isFullscreen ? 'p-3 max-w-[40%]' : 'p-1.5 max-w-[50%]'
              }`}>
              <div className={`font-pixel text-mc-gold mb-0.5 ${isFullscreen ? 'text-xs' : 'text-[8px]'}`}>═ EVENTS ═</div>
              {displayEvents.map((evt: any, i: number) => {
                const { text, cls } = formatEvent(evt);
                return (
                  <div key={i} className={`font-mono ${cls} truncate leading-tight ${isFullscreen ? 'text-sm' : 'text-[9px]'}`}>
                    {text}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* ── Scoreboard Panel ── */}
        <div className={`bg-mc-black border-l-4 border-mc-grass overflow-y-auto flex-shrink-0 ${isFullscreen ? 'w-72' : 'w-52'
          }`}>
          <div className={isFullscreen ? 'p-4' : 'p-2.5'}>
            {/* Title */}
            <div className={`font-pixel text-mc-gold tracking-widest text-center mb-2 ${isFullscreen ? 'text-sm' : 'text-[10px]'
              }`}>
              ═══ SCOREBOARD ═══
            </div>

            {/* Game Info */}
            <div className={`font-mono space-y-0.5 mb-2 ${isFullscreen ? 'text-sm' : 'text-[10px]'}`}>
              {currentFrame?.phase && (
                <div className="flex justify-between">
                  <span className="text-mc-textMuted">Phase:</span>
                  <span className={currentFrame.phase === 'spawn' ? 'text-purple-400' : 'text-mc-gold'}>
                    {currentFrame.phase === 'spawn' ? '🌀 SPAWN' : '⚔️ BATTLE'}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-mc-textMuted">Turn:</span>
                <span className="text-mc-textPrimary">{currentFrame?.turn ?? 0}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-mc-textMuted">Alive:</span>
                <span className="text-mc-grass">
                  {aliveCount}<span className="text-mc-cobbleLight">/{totalBots}</span>
                </span>
              </div>
            </div>

            {/* Pulse Status */}
            {currentFrame?.pulse?.active && (
              <div className={`font-mono text-mc-redstone text-center py-1 mb-2 bg-mc-redstone/10 mc-block-border animate-pulse ${isFullscreen ? 'text-sm' : 'text-[10px]'
                }`}>
                ⚠ PULSE ACTIVE ⚠
                <div className={isFullscreen ? 'text-xs text-mc-redstone/70' : 'text-[9px] text-mc-redstone/70'}>
                  radius: {Math.round(currentFrame.pulse.radius ?? 0)}
                </div>
              </div>
            )}

            {/* Divider */}
            <div className="border-t border-mc-border my-2" />

            {/* Rankings */}
            <div className={`font-pixel text-mc-textMuted mb-1.5 ${isFullscreen ? 'text-xs' : 'text-[9px]'}`}>Rankings:</div>
            <div className={isFullscreen ? 'space-y-2' : 'space-y-1'}>
              {sortedBots.slice(0, 16).map((bot, i) => {
                const hpPct = Math.max(0, Math.min(100, bot.health));
                const hpColor = hpPct > 60
                  ? 'bg-emerald-500'
                  : hpPct > 30
                    ? 'bg-amber-500'
                    : 'bg-red-500';
                const botLevel = bot.level ?? 1;
                const botXP = bot.xp ?? 0;
                return (
                  <div key={bot.id} className={bot.alive ? '' : 'opacity-30'}>
                    <div className="flex items-center gap-1.5">
                      <span className={`font-mono text-right ${isFullscreen ? 'text-xs w-4' : 'text-[9px] w-3'} ${i === 0 ? 'text-mc-gold' :
                        i === 1 ? 'text-mc-textMuted' :
                          i === 2 ? 'text-mc-dirt' :
                            'text-mc-cobbleLight'
                        }`}>{i + 1}</span>
                      <span
                        className={`rounded-sm flex-shrink-0 ${isFullscreen ? 'w-3 h-3' : 'w-2 h-2'}`}
                        style={{ backgroundColor: rgbStr(bot.color) }}
                      />
                      <span className={`font-mono text-mc-textPrimary truncate flex-1 ${isFullscreen ? 'text-sm' : 'text-[9px]'}`}>
                        {bot.id.length > 12 ? bot.id.slice(0, 11) + '\u2026' : bot.id}
                        <span className={`font-mono font-bold text-mc-gold ml-1 ${isFullscreen ? 'text-[10px]' : 'text-[8px]'}`}>Lv{botLevel}</span>
                      </span>
                      <span className={`font-mono text-mc-textMuted tabular-nums ${isFullscreen ? 'text-xs' : 'text-[9px]'}`}>
                        {Math.round(bot.health)}
                      </span>
                    </div>
                    {/* HP Bar */}
                    <div className="ml-4 mt-0.5 flex items-center gap-1">
                      <div className={`flex-1 bg-mc-stone overflow-hidden ${isFullscreen ? 'h-[5px]' : 'h-[3px]'}`}>
                        <div
                          className={`h-full rounded-full transition-all duration-200 ${hpColor}`}
                          style={{ width: `${hpPct}%` }}
                        />
                      </div>
                      {(bot.armor ?? 0) > 0 && (
                        <span className={`text-sky-400 font-mono ${isFullscreen ? 'text-[9px]' : 'text-[7px]'}`}>{Math.round((bot.armor ?? 0) * 100)}%🛡</span>
                      )}
                      {(bot.kills ?? 0) > 0 && (
                        <span className={`text-red-400 font-mono ${isFullscreen ? 'text-xs' : 'text-[8px]'}`}>{bot.kills}💀</span>
                      )}
                    </div>
                    {/* XP Bar */}
                    <div className="ml-4 mt-0.5 flex items-center gap-1">
                      <div className={`flex-1 bg-mc-stone/50 overflow-hidden ${isFullscreen ? 'h-[3px]' : 'h-[2px]'}`}>
                        <div
                          className="h-full bg-mc-gold/70 transition-all duration-200"
                          style={{ width: `${Math.min(100, (botXP / Math.max(1, botLevel < 10 ? [50,120,200,300,420,560,720,900,1100][botLevel - 1] ?? 1100 : 1100)) * 100)}%` }}
                        />
                      </div>
                      <span className={`text-mc-gold/70 font-mono ${isFullscreen ? 'text-[9px]' : 'text-[7px]'}`}>{botXP}xp</span>
                    </div>
                    {/* Shield Bar */}
                    {bot.shieldHp > 0 && (
                      <div className="ml-4 mt-0.5 h-[2px] bg-mc-stone overflow-hidden">
                        <div
                          className="h-full bg-mc-sky/70"
                          style={{ width: `${Math.min(100, (bot.shieldHp / 30) * 100)}%` }}
                        />
                      </div>
                    )}
                    {/* Buff Tags */}
                    {bot.alive && bot.buffs && (
                      <div className="ml-4 mt-0.5 flex gap-0.5 flex-wrap">
                        {Object.entries(bot.buffs).map(([key, val]) => {
                          const info = BUFF_INFO[key];
                          if (!info || !val || val <= 0) return null;
                          return (
                            <span
                              key={key}
                              className={`leading-none px-0.5 rounded border ${info.cls} ${isFullscreen ? 'text-[9px]' : 'text-[7px]'}`}
                            >
                              {info.label}
                            </span>
                          );
                        })}
                      </div>
                    )}
                    {/* Stunned */}
                    {bot.stunned && bot.alive && (
                      <div className={`ml-4 text-yellow-400 font-mono animate-pulse ${isFullscreen ? 'text-xs' : 'text-[8px]'}`}>
                        ⭐ STUNNED
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Legend */}
            <div className="border-t border-mc-border my-2" />
            <div className={`font-pixel text-mc-gold/70 mb-1 ${isFullscreen ? 'text-xs' : 'text-[9px]'}`}>── Legend ──</div>
            <div className="space-y-0.5 mb-1">
              {[
                ['#5a5a7a', 'Rock (breakable)'],
                ['#1a0a2e', 'Pit (dmg+stun)'],
                ['#2a6a4a', 'Ramp (launch)'],
                ['#5a4a2a', 'Mud (sticky)'],
                ['#6ac8e8', 'Ice (sliding)'],
              ].map(([c, t]) => (
                <div key={t as string} className="flex items-center gap-1">
                  <span
                    className={`rounded-[2px] border border-white/10 flex-shrink-0 ${isFullscreen ? 'w-3 h-3' : 'w-2 h-2'}`}
                    style={{ backgroundColor: c }}
                  />
                  <span className={`text-mc-textMuted ${isFullscreen ? 'text-xs' : 'text-[8px]'}`}>{t}</span>
                </div>
              ))}
            </div>
            <div className="space-y-0.5">
              {[
                ['#06b6d4', '⚡ Speed'],
                ['#ef4444', '⚔ Damage'],
                ['#10b981', '✚ Health'],
                ['#8b5cf6', '◇ Shield'],
                ['#f59e0b', '◎ Magnet'],
                ['#fbbf24', '🎁 Treasure'],
                ['#22d3ee', '🧪 XP Bottle'],
                ['#2ecc40', '👾 Creeper'],
              ].map(([c, t]) => (
                <div key={t as string} className="flex items-center gap-1">
                  <span
                    className={`rounded-full border border-white/10 flex-shrink-0 ${isFullscreen ? 'w-3 h-3' : 'w-2 h-2'}`}
                    style={{ backgroundColor: c }}
                  />
                  <span className={`text-mc-textMuted ${isFullscreen ? 'text-xs' : 'text-[8px]'}`}>{t}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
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
