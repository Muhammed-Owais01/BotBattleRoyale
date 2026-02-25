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
}

interface Props {
  frames: GameFrame[];
  results: any[];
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
};

const BUFF_INFO: Record<string, { label: string; cls: string }> = {
  speed:  { label: 'SPD', cls: 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300' },
  damage: { label: 'DMG', cls: 'bg-red-500/20 border-red-500/50 text-red-300' },
  shield: { label: 'SHD', cls: 'bg-purple-500/20 border-purple-500/50 text-purple-300' },
  magnet: { label: 'MAG', cls: 'bg-amber-500/20 border-amber-500/50 text-amber-300' },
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
    default:
      return { text: `${evt.type}`, cls: 'text-slate-500' };
  }
}

/* ═══════════════════════════════════════════════════════ */
/*  GAME RENDERER COMPONENT                               */
/* ═══════════════════════════════════════════════════════ */
export default function GameRenderer({ frames, results }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const appRef = useRef<Application | null>(null);
  const stateRef = useRef({
    frameIndex: 0,
    playing: true,
    speed: 1,
    elapsed: 0,
    particles: [] as Particle[],
    botGfx: new Map<string, {
      container: Container; sprite: Graphics; hpBar: Graphics;
      hpBg: Graphics; label: Text; shadow: Graphics;
    }>(),
    shakeX: 0,
    shakeY: 0,
  });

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
      const botLayer = new Container();
      const particleLayer = new Container();
      const pulseLayer = new Container();
      const dangerLayer = new Container();

      worldContainer.addChild(bgLayer, dangerLayer, obstacleLayer, itemLayer, botLayer, pulseLayer, particleLayer);
      app.stage.addChild(worldContainer);

      /* ── grid background ── */
      const bgGfx = new Graphics();
      for (let x = 0; x < GRID_W; x++)
        for (let y = 0; y < GRID_H; y++) {
          const shade = ((x + y) % 2 === 0) ? 0x080818 : 0x0a0a20;
          bgGfx.rect(x * CELL, y * CELL, CELL, CELL);
          bgGfx.fill(shade);
        }
      bgLayer.addChild(bgGfx);

      /* ── walls (border + inner from frame data) ── */
      const wallGfx = new Graphics();
      const wallSet = new Set<string>();
      // Read walls from the first frame
      const firstFrame = frames[0];
      if (firstFrame?.walls) {
        for (const [wx, wy] of firstFrame.walls) {
          wallSet.add(`${wx},${wy}`);
        }
      }
      // Fallback: always draw border walls
      for (let x = 0; x < GRID_W; x++) { wallSet.add(`${x},0`); wallSet.add(`${x},${GRID_H - 1}`); }
      for (let y = 0; y < GRID_H; y++) { wallSet.add(`0,${y}`); wallSet.add(`${GRID_W - 1},${y}`); }

      for (const key of wallSet) {
        const [wx, wy] = key.split(',').map(Number);
        const isBorder = wx === 0 || wx === GRID_W - 1 || wy === 0 || wy === GRID_H - 1;
        const px = wx * CELL, py = wy * CELL;

        if (isBorder) {
          wallGfx.rect(px, py, CELL, CELL);
          wallGfx.fill(WALL_COLOR);
        } else {
          // Inner wall — textured brick look
          wallGfx.rect(px, py, CELL, CELL);
          wallGfx.fill(0x4a4a7e);
          // Brick lines
          wallGfx.rect(px, py + Math.floor(CELL / 3), CELL, 1);
          wallGfx.fill({ color: 0x2a2a5a, alpha: 0.6 });
          wallGfx.rect(px, py + Math.floor(CELL * 2 / 3), CELL, 1);
          wallGfx.fill({ color: 0x2a2a5a, alpha: 0.6 });
          wallGfx.rect(px + Math.floor(CELL / 2), py, 1, Math.floor(CELL / 3));
          wallGfx.fill({ color: 0x2a2a5a, alpha: 0.5 });
          wallGfx.rect(px + Math.floor(CELL / 4), py + Math.floor(CELL / 3), 1, Math.floor(CELL / 3));
          wallGfx.fill({ color: 0x2a2a5a, alpha: 0.5 });
          wallGfx.rect(px + Math.floor(CELL * 3 / 4), py + Math.floor(CELL * 2 / 3), 1, Math.floor(CELL / 3));
          wallGfx.fill({ color: 0x2a2a5a, alpha: 0.5 });
          // Top highlight
          wallGfx.rect(px, py, CELL, 1);
          wallGfx.fill({ color: 0x6a6a9e, alpha: 0.4 });
        }
      }
      bgLayer.addChild(wallGfx);

      /* ── render frame ── */
      const renderFrame = (frame: GameFrame, prevFrame: GameFrame | null, t: number) => {
        const eased = easeInOutCubic(t);

        /* ── danger zone overlay ── */
        dangerLayer.removeChildren();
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

        /* ── obstacles (cluster-aware themed areas) ── */
        obstacleLayer.removeChildren();
        if (frame.obstacles) {
          // Build adjacency lookup for cluster rendering
          const obsMap = frame.obstacles as Record<string, any>;
          const hasNeighbor = (x: number, y: number, type: string, dir: string) => {
            const nk = dir === 'R' ? `${x+1},${y}` : dir === 'L' ? `${x-1},${y}` :
                       dir === 'D' ? `${x},${y+1}` : `${x},${y-1}`;
            return obsMap[nk]?.type === type;
          };

          for (const [key, obs] of Object.entries(obsMap)) {
            const [xStr, yStr] = key.split(',');
            const cx = parseInt(xStr), cy = parseInt(yStr);
            const ox = cx * CELL, oy = cy * CELL;
            const g = new Graphics();
            const half = CELL / 2;
            const q = CELL / 4;

            // Check which neighbors are same type (for seamless edges)
            const nR = hasNeighbor(cx, cy, obs.type, 'R');
            const nL = hasNeighbor(cx, cy, obs.type, 'L');
            const nD = hasNeighbor(cx, cy, obs.type, 'D');
            const nU = hasNeighbor(cx, cy, obs.type, 'U');

            if (obs.type === 'mud') {
              // Muddy area — brown terrain with puddles and ripples
              g.rect(ox, oy, CELL, CELL);
              g.fill(0x4a3a1a);
              // Soften edges where no neighbor
              if (!nR) { g.rect(ox + CELL - 2, oy, 2, CELL); g.fill({ color: 0x080818, alpha: 0.3 }); }
              if (!nL) { g.rect(ox, oy, 2, CELL); g.fill({ color: 0x080818, alpha: 0.3 }); }
              if (!nD) { g.rect(ox, oy + CELL - 2, CELL, 2); g.fill({ color: 0x080818, alpha: 0.3 }); }
              if (!nU) { g.rect(ox, oy, CELL, 2); g.fill({ color: 0x080818, alpha: 0.3 }); }
              // Mud puddles
              const seed = (cx * 31 + cy * 17) & 0xff;
              g.ellipse(ox + half + (seed % 5 - 2), oy + half, CELL * 0.35, CELL * 0.25);
              g.fill({ color: 0x3a2a10, alpha: 0.7 });
              // Ripple rings
              g.circle(ox + q + (seed % 3), oy + q + (seed % 4), 2);
              g.stroke({ color: 0x6a5a2a, width: 0.7, alpha: 0.5 });
              g.circle(ox + CELL - q - (seed % 3), oy + CELL - q, 1.5);
              g.stroke({ color: 0x6a5a2a, width: 0.5, alpha: 0.4 });
              // Small debris dots
              g.circle(ox + half - 2, oy + q, 1);
              g.fill({ color: 0x6a5a2a, alpha: 0.6 });
              g.circle(ox + half + 3, oy + CELL - q - 1, 1.2);
              g.fill({ color: 0x5a4a1a, alpha: 0.5 });
            } else if (obs.type === 'ice') {
              // Frozen area — light blue with crystalline cracks and shine
              g.rect(ox, oy, CELL, CELL);
              g.fill(0x5ab8d8);
              // Seamless edges
              if (!nR) { g.rect(ox + CELL - 2, oy, 2, CELL); g.fill({ color: 0x080818, alpha: 0.25 }); }
              if (!nL) { g.rect(ox, oy, 2, CELL); g.fill({ color: 0x080818, alpha: 0.25 }); }
              if (!nD) { g.rect(ox, oy + CELL - 2, CELL, 2); g.fill({ color: 0x080818, alpha: 0.25 }); }
              if (!nU) { g.rect(ox, oy, CELL, 2); g.fill({ color: 0x080818, alpha: 0.25 }); }
              // Ice shine highlight
              g.rect(ox + 2, oy + 2, CELL * 0.4, 2);
              g.fill({ color: 0xffffff, alpha: 0.35 });
              // Crystalline cracks
              const s2 = (cx * 47 + cy * 23) & 0xff;
              g.moveTo(ox + q + (s2 % 4), oy + q);
              g.lineTo(ox + half, oy + half);
              g.lineTo(ox + CELL - q - (s2 % 3), oy + CELL - q);
              g.stroke({ color: 0xffffff, width: 0.6, alpha: 0.3 });
              g.moveTo(ox + half, oy + half);
              g.lineTo(ox + CELL - q, oy + q + (s2 % 4));
              g.stroke({ color: 0xffffff, width: 0.5, alpha: 0.25 });
              // Sparkle dots
              g.circle(ox + q + 1, oy + CELL - q, 1);
              g.fill({ color: 0xffffff, alpha: 0.5 });
            } else if (obs.type === 'pit') {
              // Abyss pit — dark circular void with glow edge
              g.rect(ox, oy, CELL, CELL);
              g.fill(0x0a0020);
              // Dark center
              g.circle(ox + half, oy + half, half - 2);
              g.fill({ color: 0x050010, alpha: 0.95 });
              g.circle(ox + half, oy + half, CELL / 3);
              g.fill(0x020008);
              // Purple glow rim
              g.circle(ox + half, oy + half, half - 1);
              g.stroke({ color: 0x6a2aaa, width: 1.2, alpha: 0.4 });
              // Inner glow dot
              g.circle(ox + half, oy + half, 1.5);
              g.fill({ color: 0x8844cc, alpha: 0.3 });
            } else if (obs.type === 'ramp') {
              // Ramp — green platform with directional chevrons
              g.rect(ox, oy, CELL, CELL);
              g.fill(0x1a5a3a);
              // Raised edge effect
              g.rect(ox, oy, CELL, 1);
              g.fill({ color: 0x3a8a5a, alpha: 0.6 });
              g.rect(ox, oy, 1, CELL);
              g.fill({ color: 0x3a8a5a, alpha: 0.4 });
              // Direction chevrons
              const dir = obs.direction || 'UP';
              const a = q * 1.0;
              const mx = ox + half, my = oy + half;
              for (let ch = -1; ch <= 1; ch++) {
                const off = ch * (CELL * 0.25);
                if (dir === 'UP') {
                  g.moveTo(mx - a + off, my + a * 0.4); g.lineTo(mx + off, my - a * 0.5); g.lineTo(mx + a + off, my + a * 0.4);
                } else if (dir === 'DOWN') {
                  g.moveTo(mx - a + off, my - a * 0.4); g.lineTo(mx + off, my + a * 0.5); g.lineTo(mx + a + off, my - a * 0.4);
                } else if (dir === 'LEFT') {
                  g.moveTo(mx + a * 0.4, my - a + off); g.lineTo(mx - a * 0.5, my + off); g.lineTo(mx + a * 0.4, my + a + off);
                } else {
                  g.moveTo(mx - a * 0.4, my - a + off); g.lineTo(mx + a * 0.5, my + off); g.lineTo(mx - a * 0.4, my + a + off);
                }
                g.stroke({ color: 0xffffff, width: 1, alpha: 0.35 + Math.abs(ch) * 0.1 });
              }
            } else {
              // Rock — stone texture with cracks when damaged
              g.rect(ox, oy, CELL, CELL);
              g.fill(0x5a5a7a);
              // Stone texture noise
              const s3 = (cx * 13 + cy * 29) & 0xff;
              g.rect(ox + 2, oy + 2, CELL - 4, CELL - 4);
              g.fill({ color: 0x6a6a8a, alpha: 0.4 });
              // Rough edge where no neighbor
              if (!nR) { g.rect(ox + CELL - 2, oy + 1, 2, CELL - 2); g.fill({ color: 0x3a3a5a, alpha: 0.5 }); }
              if (!nD) { g.rect(ox + 1, oy + CELL - 2, CELL - 2, 2); g.fill({ color: 0x3a3a5a, alpha: 0.5 }); }
              // Top/left highlight
              g.rect(ox, oy, CELL, 1);
              g.fill({ color: 0x7a7a9a, alpha: 0.5 });
              g.rect(ox, oy, 1, CELL);
              g.fill({ color: 0x7a7a9a, alpha: 0.3 });
              // Cracks when damaged
              if (obs.hp !== undefined && obs.hp < 30) {
                g.moveTo(ox + q, oy + q);
                g.lineTo(ox + half, oy + half);
                g.lineTo(ox + q, oy + CELL - q);
                g.stroke({ color: 0x2a2a4a, width: 1.2, alpha: 0.8 });
              }
              if (obs.hp !== undefined && obs.hp < 15) {
                g.moveTo(ox + CELL - q, oy + q * 0.5);
                g.lineTo(ox + half + 2, oy + half - 2);
                g.lineTo(ox + CELL - q, oy + CELL - q * 0.5);
                g.stroke({ color: 0x1a1a3a, width: 1.5, alpha: 0.9 });
                // Debris particles
                g.circle(ox + half + 1, oy + q + 2, 1);
                g.fill({ color: 0x4a4a6a, alpha: 0.6 });
              }
            }
            obstacleLayer.addChild(g);
          }
        }

        /* ── items (distinct icons per type) ── */
        itemLayer.removeChildren();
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
            } else {
              g.star(ix, iy, 4, CELL / 4, CELL / 6);
              g.fill(color);
            }

            itemLayer.addChild(g);
          }
        }

        /* ── pulse ring ── */
        pulseLayer.removeChildren();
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
            hpBg.roundRect(0, -5, CELL, 4, 1);
            hpBg.fill({ color: 0x1a1a1a, alpha: 0.8 });
            c.addChild(hpBg);

            const hpBar = new Graphics();
            c.addChild(hpBar);

            const style = new TextStyle({
              fontSize: 9,
              fill: 0xaaaacc,
              fontFamily: 'monospace',
            });
            const label = new Text({ text: bot.id.slice(0, 10), style });
            label.anchor.set(0.5, 1);
            label.x = CELL / 2;
            label.y = -7;
            c.addChild(label);

            botLayer.addChild(c);
            entry = { container: c, sprite, hpBar, hpBg, label, shadow };
            state.botGfx.set(bot.id, entry);
          }

          // Interpolate position
          let bx = bot.x * CELL;
          let by = bot.y * CELL;
          if (prevFrame) {
            const prev = prevFrame.bots.find(b => b.id === bot.id && b.alive);
            if (prev) {
              bx = lerp(prev.x * CELL, bot.x * CELL, eased);
              by = lerp(prev.y * CELL, bot.y * CELL, eased);
            }
          }

          entry.container.x = bx + state.shakeX;
          entry.container.y = by + state.shakeY;
          entry.container.visible = true;

          // HP bar
          const totalHp = bot.health + (bot.shieldHp || 0);
          const hpRatio = Math.max(0, Math.min(1, totalHp / 100));
          const hpColor = hpRatio > 0.6 ? 0x10b981 : hpRatio > 0.3 ? 0xf59e0b : 0xef4444;
          entry.hpBar.clear();
          entry.hpBar.roundRect(0, -5, CELL * hpRatio, 4, 1);
          entry.hpBar.fill(hpColor);

          // Shield indicator on HP bar
          if (bot.shieldHp && bot.shieldHp > 0) {
            const shieldRatio = Math.min(1, bot.shieldHp / 30);
            entry.hpBar.roundRect(0, -5, CELL * shieldRatio, 4, 1);
            entry.hpBar.fill({ color: 0x8b5cf6, alpha: 0.5 });
          }

          // Buff aura - colored ring around bot
          if (bot.buffs) {
            let auraColor = -1;
            if (bot.buffs.damage && bot.buffs.damage > 0) auraColor = 0xef4444;
            else if (bot.buffs.speed && bot.buffs.speed > 0) auraColor = 0x06b6d4;
            else if (bot.buffs.magnet && bot.buffs.magnet > 0) auraColor = 0xf59e0b;
            if (auraColor >= 0) {
              entry.hpBar.circle(CELL / 2, CELL / 2 + 4, CELL / 2 + 3);
              entry.hpBar.stroke({ color: auraColor, width: 1.5, alpha: 0.5 });
            }
          }

          // Stun indicator - yellow dots orbiting above head
          if (bot.stunned) {
            const time = Date.now() / 300;
            for (let s = 0; s < 3; s++) {
              const angle = time + (s * Math.PI * 2 / 3);
              const sx = CELL / 2 + Math.cos(angle) * 5;
              const sy = -11 + Math.sin(angle) * 2.5;
              entry.hpBar.circle(sx, sy, 1.5);
              entry.hpBar.fill(0xffd700);
            }
          }

          entry.sprite.alpha = 1;
        }

        // Hide dead bots & spawn death particles
        for (const [id, entry] of state.botGfx) {
          if (!activeBots.has(id)) entry.container.visible = false;
        }

        /* ── events → particles ── */
        if (t > 0.5 && prevFrame && frame.events) {
          for (const evt of frame.events) {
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
          }
        }
      };

      /* ── ticker ── */
      app.ticker.add((ticker) => {
        if (destroyed) return;

        // Screen shake decay
        state.shakeX *= 0.85;
        state.shakeY *= 0.85;
        if (Math.abs(state.shakeX) < 0.1) state.shakeX = 0;
        if (Math.abs(state.shakeY) < 0.1) state.shakeY = 0;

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

        // Frame advancement
        if (!state.playing) {
          const f = frames[state.frameIndex];
          const p = state.frameIndex > 0 ? frames[state.frameIndex - 1] : null;
          renderFrame(f, p, 1);
          return;
        }

        state.elapsed += ticker.deltaMS * state.speed;
        if (state.elapsed >= SPEED_MS) {
          state.elapsed = 0;
          if (state.frameIndex < frames.length - 1) {
            state.frameIndex++;
            setFrameIndex(state.frameIndex);
          } else {
            state.playing = false;
            setPlaying(false);
          }
        }

        const t = Math.min(1, state.elapsed / SPEED_MS);
        const f = frames[state.frameIndex];
        const p = state.frameIndex > 0 ? frames[state.frameIndex - 1] : null;
        renderFrame(f, p, t);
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
      stateRef.current.particles = [];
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
    setFrameIndex(next);
  };

  const restart = () => {
    stateRef.current.frameIndex = 0;
    stateRef.current.elapsed = 0;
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
            className="absolute top-2 right-2 z-10 p-1.5 rounded-lg bg-black/60 hover:bg-black/80 backdrop-blur-sm border border-white/10 text-slate-400 hover:text-white transition-all group"
            title={isFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen (F)'}
          >
            {isFullscreen
              ? <Minimize2 className="w-4 h-4" />
              : <Maximize2 className="w-4 h-4" />
            }
          </button>

          {/* Event Log Overlay */}
          {displayEvents.length > 0 && (
            <div className={`absolute bottom-1 left-1 bg-black/75 backdrop-blur-sm rounded pointer-events-none ${
              isFullscreen ? 'p-3 max-w-[40%]' : 'p-1.5 max-w-[50%]'
            }`}>
              <div className={`font-mono text-amber-400/60 mb-0.5 ${isFullscreen ? 'text-xs' : 'text-[8px]'}`}>═ EVENTS ═</div>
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
        <div className={`bg-[#08081a] border-l border-slate-800/50 overflow-y-auto flex-shrink-0 ${
          isFullscreen ? 'w-72' : 'w-52'
        }`}>
          <div className={isFullscreen ? 'p-4' : 'p-2.5'}>
            {/* Title */}
            <div className={`font-bold text-amber-400 tracking-widest text-center mb-2 ${
              isFullscreen ? 'text-sm' : 'text-[10px]'
            }`}>
              ═══ SCOREBOARD ═══
            </div>

            {/* Game Info */}
            <div className={`font-mono space-y-0.5 mb-2 ${isFullscreen ? 'text-sm' : 'text-[10px]'}`}>
              <div className="flex justify-between">
                <span className="text-slate-500">Turn:</span>
                <span className="text-white">{currentFrame?.turn ?? 0}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Alive:</span>
                <span className="text-emerald-400">
                  {aliveCount}<span className="text-slate-600">/{totalBots}</span>
                </span>
              </div>
            </div>

            {/* Pulse Status */}
            {currentFrame?.pulse?.active && (
              <div className={`font-mono text-red-400 text-center py-1 mb-2 bg-red-500/10 rounded border border-red-500/20 animate-pulse ${
                isFullscreen ? 'text-sm' : 'text-[10px]'
              }`}>
                ⚠ PULSE ACTIVE ⚠
                <div className={isFullscreen ? 'text-xs text-red-300/70' : 'text-[9px] text-red-300/70'}>
                  radius: {Math.round(currentFrame.pulse.radius ?? 0)}
                </div>
              </div>
            )}

            {/* Divider */}
            <div className="border-t border-slate-800/50 my-2" />

            {/* Rankings */}
            <div className={`font-mono text-slate-500 mb-1.5 ${isFullscreen ? 'text-xs' : 'text-[9px]'}`}>Rankings:</div>
            <div className={isFullscreen ? 'space-y-2' : 'space-y-1'}>
              {sortedBots.slice(0, 16).map((bot, i) => {
                const hpPct = Math.max(0, Math.min(100, bot.health));
                const hpColor = hpPct > 60
                  ? 'bg-emerald-500'
                  : hpPct > 30
                    ? 'bg-amber-500'
                    : 'bg-red-500';
                return (
                  <div key={bot.id} className={bot.alive ? '' : 'opacity-30'}>
                    <div className="flex items-center gap-1.5">
                      <span className={`font-mono text-right ${isFullscreen ? 'text-xs w-4' : 'text-[9px] w-3'} ${
                        i === 0 ? 'text-yellow-400' :
                        i === 1 ? 'text-slate-300' :
                        i === 2 ? 'text-amber-600' :
                        'text-slate-600'
                      }`}>{i + 1}</span>
                      <span
                        className={`rounded-sm flex-shrink-0 ${isFullscreen ? 'w-3 h-3' : 'w-2 h-2'}`}
                        style={{ backgroundColor: rgbStr(bot.color) }}
                      />
                      <span className={`font-mono text-slate-300 truncate flex-1 ${isFullscreen ? 'text-sm' : 'text-[9px]'}`}>
                        {bot.id.length > 12 ? bot.id.slice(0, 11) + '\u2026' : bot.id}
                      </span>
                      <span className={`font-mono text-slate-500 tabular-nums ${isFullscreen ? 'text-xs' : 'text-[9px]'}`}>
                        {Math.round(bot.health)}
                      </span>
                    </div>
                    {/* HP Bar */}
                    <div className="ml-4 mt-0.5 flex items-center gap-1">
                      <div className={`flex-1 bg-slate-800 rounded-full overflow-hidden ${isFullscreen ? 'h-[5px]' : 'h-[3px]'}`}>
                        <div
                          className={`h-full rounded-full transition-all duration-200 ${hpColor}`}
                          style={{ width: `${hpPct}%` }}
                        />
                      </div>
                      {(bot.kills ?? 0) > 0 && (
                        <span className={`text-red-400 font-mono ${isFullscreen ? 'text-xs' : 'text-[8px]'}`}>{bot.kills}K</span>
                      )}
                    </div>
                    {/* Shield Bar */}
                    {bot.shieldHp > 0 && (
                      <div className="ml-4 mt-0.5 h-[2px] bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full bg-purple-500/70"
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
            <div className="border-t border-slate-800/50 my-2" />
            <div className={`font-mono text-amber-400/70 mb-1 ${isFullscreen ? 'text-xs' : 'text-[9px]'}`}>── Legend ──</div>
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
                  <span className={`text-slate-500 ${isFullscreen ? 'text-xs' : 'text-[8px]'}`}>{t}</span>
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
              ].map(([c, t]) => (
                <div key={t as string} className="flex items-center gap-1">
                  <span
                    className={`rounded-full border border-white/10 flex-shrink-0 ${isFullscreen ? 'w-3 h-3' : 'w-2 h-2'}`}
                    style={{ backgroundColor: c }}
                  />
                  <span className={`text-slate-500 ${isFullscreen ? 'text-xs' : 'text-[8px]'}`}>{t}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ── Controls Bar ── */}
      <div className="flex items-center gap-2 px-3 py-2 bg-[#0a0a1a] border-t border-[var(--border-color)]">
        <button onClick={() => stepFrame(-1)} className="text-slate-500 hover:text-white transition-colors p-1">
          <SkipBack className="w-4 h-4" />
        </button>
        <button onClick={togglePlay} className="text-white hover:text-purple-300 transition-colors p-1">
          {playing ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
        </button>
        <button onClick={() => stepFrame(1)} className="text-slate-500 hover:text-white transition-colors p-1">
          <SkipForward className="w-4 h-4" />
        </button>
        <button onClick={restart} className="text-slate-500 hover:text-white transition-colors p-1">
          <RotateCcw className="w-4 h-4" />
        </button>
        <button
          onClick={cycleSpeed}
          className="text-xs font-mono px-2 py-1 rounded bg-white/5 text-cyan-400 hover:bg-white/10 transition-colors"
        >
          {speed}x
        </button>

        {/* Progress bar */}
        <div
          className="flex-1 mx-2 h-1.5 bg-white/5 rounded-full overflow-hidden cursor-pointer"
          onClick={e => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = (e.clientX - rect.left) / rect.width;
            const idx = Math.floor(ratio * (frames.length - 1));
            stateRef.current.frameIndex = idx;
            stateRef.current.elapsed = SPEED_MS;
            setFrameIndex(idx);
          }}
        >
          <div
            className="h-full bg-gradient-to-r from-purple-500 to-cyan-500 rounded-full transition-all duration-100"
            style={{ width: `${(frameIndex / Math.max(1, frames.length - 1)) * 100}%` }}
          />
        </div>

        <span className="text-xs text-slate-500 font-mono min-w-[80px] text-right">
          T{currentFrame?.turn ?? 0} | {aliveCount} alive
        </span>
      </div>
    </div>
  );
}
