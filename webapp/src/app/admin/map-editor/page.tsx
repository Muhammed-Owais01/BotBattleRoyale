'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import {
  MAP_GRID_H,
  MAP_GRID_W,
  type FixedMapsConfig,
  type FixedMapLayout,
  type MapMode,
  type MapRound,
  type MapDir,
  type MapObstacleType,
  type MapItemType,
} from '@/lib/map-layout-types';
import { Save, RefreshCw, Copy, Eraser, Square } from 'lucide-react';
import toast from 'react-hot-toast';

const ROUND_KEYS: MapRound[] = [1, 2, 3];
const MODES: MapMode[] = ['battle', 'spawn'];
const RAMP_DIRS: MapDir[] = ['UP', 'DOWN', 'LEFT', 'RIGHT'];
const MAP_PRESETS_STORAGE_KEY = 'map_editor_presets_v1';

interface SavedMapPreset {
  id: string;
  name: string;
  round: MapRound;
  mode: MapMode;
  layout: FixedMapLayout;
  createdAt: number;
}

interface BuiltInMapPreset {
  id: string;
  name: string;
  round: MapRound;
  mode: MapMode;
  build: () => FixedMapLayout;
}

const OBSTACLE_TOOLS: { key: Tool; label: string; type: MapObstacleType }[] = [
  { key: 'obstacle_rock', label: 'Rock', type: 'rock' },
  { key: 'obstacle_pit', label: 'Pit', type: 'pit' },
  { key: 'obstacle_ramp', label: 'Ramp', type: 'ramp' },
  { key: 'obstacle_mud', label: 'Mud', type: 'mud' },
  { key: 'obstacle_ice', label: 'Ice', type: 'ice' },
];

const ITEM_TOOLS: { key: Tool; label: string; type: MapItemType }[] = [
  { key: 'item_speed', label: 'Speed', type: 'speed' },
  { key: 'item_damage', label: 'Damage', type: 'damage' },
  { key: 'item_health', label: 'Health', type: 'health' },
  { key: 'item_shield', label: 'Shield', type: 'shield' },
  { key: 'item_magnet', label: 'Magnet', type: 'magnet' },
  { key: 'item_treasure', label: 'Treasure', type: 'treasure' },
  { key: 'item_exp_bottle', label: 'XP Bottle', type: 'exp_bottle' },
  { key: 'item_chest', label: 'Chest', type: 'chest' },
  { key: 'item_chest_empty', label: 'Chest Empty', type: 'chest_empty' },
];

type Tool =
  | 'erase'
  | 'wall'
  | 'obstacle_rock'
  | 'obstacle_pit'
  | 'obstacle_ramp'
  | 'obstacle_mud'
  | 'obstacle_ice'
  | 'item_speed'
  | 'item_damage'
  | 'item_health'
  | 'item_shield'
  | 'item_magnet'
  | 'item_treasure'
  | 'item_exp_bottle'
  | 'item_chest'
  | 'item_chest_empty'
  | 'creeper'
  | 'ghast'
  | 'spider'
  | 'spawn_point';

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

function key(x: number, y: number) {
  return `${x},${y}`;
}

function borderWalls(): [number, number][] {
  const walls: [number, number][] = [];
  for (let x = 0; x < MAP_GRID_W; x++) {
    walls.push([x, 0], [x, MAP_GRID_H - 1]);
  }
  for (let y = 0; y < MAP_GRID_H; y++) {
    walls.push([0, y], [MAP_GRID_W - 1, y]);
  }
  return walls;
}

function createClientDefaultLayout(mode: MapMode): FixedMapLayout {
  const spawnPoints = mode === 'battle'
    ? Array.from({ length: 10 }).map((_, i) => ({
        x: MAP_GRID_W - 2,
        y: clamp(Math.round(3 + i * ((MAP_GRID_H - 7) / 9)), 1, MAP_GRID_H - 2),
      }))
    : [{ x: MAP_GRID_W - 2, y: Math.floor(MAP_GRID_H / 2) }];
  return {
    width: MAP_GRID_W,
    height: MAP_GRID_H,
    bounds: { minX: 1, maxX: MAP_GRID_W - 2, minY: 1, maxY: MAP_GRID_H - 2 },
    walls: borderWalls(),
    obstacles: [],
    items: [],
    creepers: [],
    ghasts: [],
    spiders: [],
    spawnPoints,
    tunnelPos: spawnPoints?.[0],
  };
}

function createClientDefaultConfig(): FixedMapsConfig {
  return {
    version: 1,
    updated_at: Date.now(),
    updated_by: 'admin',
    rounds: {
      '1': { battle: createClientDefaultLayout('battle'), spawn: createClientDefaultLayout('spawn') },
      '2': { battle: createClientDefaultLayout('battle'), spawn: createClientDefaultLayout('spawn') },
      '3': { battle: createClientDefaultLayout('battle'), spawn: createClientDefaultLayout('spawn') },
    },
  };
}

function uniqueCells(cells: [number, number][]): [number, number][] {
  const seen = new Set<string>();
  const out: [number, number][] = [];
  for (const [x, y] of cells) {
    const k = key(x, y);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push([x, y]);
  }
  return out;
}

function createRound1FairBattleLayout(): FixedMapLayout {
  const walls: [number, number][] = [...borderWalls()];

  const addH = (y: number, x1: number, x2: number) => {
    for (let x = x1; x <= x2; x += 1) walls.push([x, y]);
  };
  const addV = (x: number, y1: number, y2: number) => {
    for (let y = y1; y <= y2; y += 1) walls.push([x, y]);
  };

  // Round 1: distributed chunk map (not concentric / not maze).
  // Top-left chunk
  addH(10, 12, 15);
  addH(13, 12, 15);
  addV(12, 10, 13);
  addV(15, 10, 13);
  // Top-right chunk
  addH(10, 43, 46);
  addH(13, 43, 46);
  addV(43, 10, 13);
  addV(46, 10, 13);
  // Bottom-left chunk
  addH(25, 12, 15);
  addH(28, 12, 15);
  addV(12, 25, 28);
  addV(15, 25, 28);
  // Bottom-right chunk
  addH(25, 43, 46);
  addH(28, 43, 46);
  addV(43, 25, 28);
  addV(46, 25, 28);

  // Mid-side chunks
  addH(17, 10, 13);
  addH(21, 10, 13);
  addV(10, 17, 21);
  addH(17, 45, 48);
  addH(21, 45, 48);
  addV(48, 17, 21);

  // Top and bottom center chunks
  addH(8, 26, 32);
  addV(26, 8, 10);
  addV(32, 8, 10);
  addH(30, 26, 32);
  addV(26, 28, 30);
  addV(32, 28, 30);

  // Small staggered center blockers to create interesting skirmish paths.
  addV(24, 16, 18);
  addV(34, 20, 22);
  addH(18, 27, 29);
  addH(20, 29, 31);

  const spawnPoints = [
    { x: 9, y: 8 },
    { x: 20, y: 5 },
    { x: 38, y: 5 },
    { x: 49, y: 8 },
    { x: 53, y: 19 },
    { x: 49, y: 30 },
    { x: 38, y: 33 },
    { x: 20, y: 33 },
    { x: 9, y: 30 },
    { x: 5, y: 19 },
  ];

  const obstacles = [
    // Quadrant anchors
    { x: 19, y: 12, type: 'rock' as const, hp: 40 },
    { x: 39, y: 12, type: 'rock' as const, hp: 40 },
    { x: 19, y: 26, type: 'rock' as const, hp: 40 },
    { x: 39, y: 26, type: 'rock' as const, hp: 40 },
    // Side friction bands
    { x: 14, y: 19, type: 'mud' as const },
    { x: 44, y: 19, type: 'mud' as const },
    { x: 29, y: 10, type: 'mud' as const },
    { x: 29, y: 28, type: 'mud' as const },
    // Center mobility hazards
    { x: 24, y: 20, type: 'ice' as const },
    { x: 34, y: 18, type: 'ice' as const },
    { x: 26, y: 16, type: 'pit' as const },
    { x: 32, y: 22, type: 'pit' as const },
    // Outer tactical hazards
    { x: 22, y: 8, type: 'ice' as const },
    { x: 36, y: 8, type: 'ice' as const },
    { x: 22, y: 30, type: 'pit' as const },
    { x: 36, y: 30, type: 'pit' as const },
  ];

  const items = [
    // Spread-out loot hotspots across the full map.
    { x: 17, y: 10, type: 'treasure' as const },
    { x: 41, y: 10, type: 'treasure' as const },
    { x: 17, y: 28, type: 'treasure' as const },
    { x: 41, y: 28, type: 'treasure' as const },
    { x: 29, y: 19, type: 'damage' as const },
    { x: 27, y: 12, type: 'speed' as const },
    { x: 31, y: 26, type: 'speed' as const },
    { x: 12, y: 23, type: 'health' as const },
    { x: 46, y: 15, type: 'health' as const },
    { x: 12, y: 15, type: 'shield' as const },
    { x: 46, y: 23, type: 'shield' as const },
    { x: 24, y: 24, type: 'magnet' as const },
    { x: 34, y: 14, type: 'magnet' as const },
    { x: 21, y: 19, type: 'exp_bottle' as const },
    { x: 37, y: 19, type: 'exp_bottle' as const },
  ];

  const creepers = [
    { x: 23, y: 17 },
    { x: 35, y: 17 },
    { x: 23, y: 21 },
    { x: 35, y: 21 },
  ];

  const spiders = [
    { x: 14, y: 19 },
    { x: 44, y: 19 },
    { x: 29, y: 10 },
    { x: 29, y: 28 },
  ];

  return {
    width: MAP_GRID_W,
    height: MAP_GRID_H,
    bounds: { minX: 1, maxX: MAP_GRID_W - 2, minY: 1, maxY: MAP_GRID_H - 2 },
    walls: uniqueCells(walls),
    obstacles,
    items,
    creepers,
    ghasts: [],
    spiders,
    spawnPoints,
    tunnelPos: spawnPoints[0],
  };
}

function createRound2FairBattleLayout(): FixedMapLayout {
  const walls: [number, number][] = [...borderWalls()];

  const addH = (y: number, x1: number, x2: number) => {
    for (let x = x1; x <= x2; x += 1) walls.push([x, y]);
  };

  // Round 2: terrace-style open lanes, very different from Round 1 and not maze-like.
  // Only horizontal bands, so movement reads like layered pressure zones.
  addH(8, 12, 24);
  addH(8, 34, 46);
  addH(14, 18, 24);
  addH(14, 34, 40);
  addH(20, 12, 18);
  addH(20, 40, 46);
  addH(26, 18, 24);
  addH(26, 34, 40);

  const spawnPoints = [
    { x: 8, y: 8 },
    { x: 20, y: 4 },
    { x: 38, y: 4 },
    { x: 50, y: 8 },
    { x: 54, y: 19 },
    { x: 50, y: 30 },
    { x: 38, y: 34 },
    { x: 20, y: 34 },
    { x: 8, y: 30 },
    { x: 4, y: 19 },
  ];

  const obstacles = [
    // Terrace anchors with mirrored hazard fields.
    { x: 17, y: 12, type: 'rock' as const, hp: 40 },
    { x: 41, y: 12, type: 'rock' as const, hp: 40 },
    { x: 17, y: 24, type: 'rock' as const, hp: 40 },
    { x: 41, y: 24, type: 'rock' as const, hp: 40 },
    { x: 29, y: 15, type: 'mud' as const },
    { x: 29, y: 23, type: 'mud' as const },
    { x: 25, y: 19, type: 'pit' as const },
    { x: 33, y: 19, type: 'pit' as const },
    { x: 21, y: 19, type: 'ice' as const },
    { x: 37, y: 19, type: 'ice' as const },
  ];

  const items = [
    { x: 29, y: 19, type: 'treasure' as const },
    { x: 26, y: 12, type: 'damage' as const },
    { x: 32, y: 12, type: 'speed' as const },
    { x: 18, y: 18, type: 'health' as const },
    { x: 40, y: 18, type: 'health' as const },
    { x: 18, y: 20, type: 'shield' as const },
    { x: 40, y: 20, type: 'shield' as const },
    { x: 26, y: 26, type: 'magnet' as const },
    { x: 32, y: 26, type: 'exp_bottle' as const },
  ];

  const creepers = [
    { x: 21, y: 19 },
    { x: 37, y: 19 },
    { x: 29, y: 9 },
    { x: 29, y: 29 },
  ];

  // Round 2 fairness: ghasts on the long axis and the vertical axis.
  const ghasts = [
    { x: 8, y: 19 },
    { x: 50, y: 19 },
    { x: 29, y: 7 },
    { x: 29, y: 31 },
  ];

  return {
    width: MAP_GRID_W,
    height: MAP_GRID_H,
    bounds: { minX: 1, maxX: MAP_GRID_W - 2, minY: 1, maxY: MAP_GRID_H - 2 },
    walls: uniqueCells(walls),
    obstacles,
    items,
    creepers,
    ghasts,
    spiders: [],
    spawnPoints,
    tunnelPos: spawnPoints[0],
  };
}

function createRound1FairBattleLayoutV2(): FixedMapLayout {
  const walls: [number, number][] = [...borderWalls()];
  const addH = (y: number, x1: number, x2: number) => {
    for (let x = x1; x <= x2; x += 1) walls.push([x, y]);
  };
  const addV = (x: number, y1: number, y2: number) => {
    for (let y = y1; y <= y2; y += 1) walls.push([x, y]);
  };

  // V2 redesign: open "crosswind lanes" that use most of map,
  // with no enclosed rooms and broad rotations toward shrinking-circle center.
  addV(14, 7, 13);
  addV(14, 25, 31);
  addV(44, 7, 13);
  addV(44, 25, 31);
  addH(8, 18, 25);
  addH(8, 33, 40);
  addH(30, 18, 25);
  addH(30, 33, 40);

  // Broken center cross (keeps all quadrants connected).
  addV(29, 11, 15);
  addV(29, 23, 27);
  addH(19, 12, 17);
  addH(19, 41, 46);

  const spawnPoints = [
    { x: 8, y: 8 },
    { x: 19, y: 5 },
    { x: 39, y: 5 },
    { x: 50, y: 8 },
    { x: 54, y: 19 },
    { x: 50, y: 30 },
    { x: 39, y: 33 },
    { x: 19, y: 33 },
    { x: 8, y: 30 },
    { x: 4, y: 19 },
  ];

  const obstacles = [
    // Heavy obstacle usage across whole map (pits + terrain + cover).
    { x: 10, y: 11, type: 'pit' as const },
    { x: 48, y: 11, type: 'pit' as const },
    { x: 10, y: 27, type: 'pit' as const },
    { x: 48, y: 27, type: 'pit' as const },
    { x: 20, y: 14, type: 'pit' as const },
    { x: 38, y: 14, type: 'pit' as const },
    { x: 20, y: 24, type: 'pit' as const },
    { x: 38, y: 24, type: 'pit' as const },
    { x: 16, y: 19, type: 'mud' as const },
    { x: 42, y: 19, type: 'mud' as const },
    { x: 29, y: 10, type: 'mud' as const },
    { x: 29, y: 28, type: 'mud' as const },
    { x: 18, y: 9, type: 'ice' as const },
    { x: 40, y: 9, type: 'ice' as const },
    { x: 18, y: 29, type: 'ice' as const },
    { x: 40, y: 29, type: 'ice' as const },
    { x: 26, y: 19, type: 'rock' as const, hp: 40 },
    { x: 32, y: 19, type: 'rock' as const, hp: 40 },
    { x: 29, y: 16, type: 'rock' as const, hp: 40 },
    { x: 29, y: 22, type: 'rock' as const, hp: 40 },
  ];

  const items = [
    // Center contest + wide-map incentives.
    { x: 29, y: 19, type: 'treasure' as const },
    { x: 24, y: 19, type: 'damage' as const },
    { x: 34, y: 19, type: 'speed' as const },
    { x: 14, y: 9, type: 'health' as const },
    { x: 44, y: 9, type: 'health' as const },
    { x: 14, y: 29, type: 'health' as const },
    { x: 44, y: 29, type: 'health' as const },
    { x: 9, y: 19, type: 'shield' as const },
    { x: 49, y: 19, type: 'shield' as const },
    { x: 24, y: 9, type: 'magnet' as const },
    { x: 34, y: 29, type: 'magnet' as const },
    { x: 24, y: 29, type: 'exp_bottle' as const },
    { x: 34, y: 9, type: 'exp_bottle' as const },
  ];

  const creepers = [
    { x: 21, y: 19 },
    { x: 37, y: 19 },
    { x: 29, y: 11 },
    { x: 29, y: 27 },
  ];

  const spiders = [
    { x: 14, y: 14 },
    { x: 44, y: 14 },
    { x: 14, y: 24 },
    { x: 44, y: 24 },
  ];

  return {
    width: MAP_GRID_W,
    height: MAP_GRID_H,
    bounds: { minX: 1, maxX: MAP_GRID_W - 2, minY: 1, maxY: MAP_GRID_H - 2 },
    walls: uniqueCells(walls),
    obstacles,
    items,
    creepers,
    ghasts: [],
    spiders,
    spawnPoints,
    tunnelPos: spawnPoints[0],
  };
}

function createRound2FairBattleLayoutV2(): FixedMapLayout {
  const walls: [number, number][] = [...borderWalls()];
  const addH = (y: number, x1: number, x2: number) => {
    for (let x = x1; x <= x2; x += 1) walls.push([x, y]);
  };
  const addV = (x: number, y1: number, y2: number) => {
    for (let y = y1; y <= y2; y += 1) walls.push([x, y]);
  };

  // V2 redesign: "radial spokes + arc stubs" (no closed boxes anywhere).
  // Arc stubs near corners to pull fights out of center.
  addH(7, 10, 16);
  addH(7, 42, 48);
  addH(31, 10, 16);
  addH(31, 42, 48);
  addV(10, 8, 12);
  addV(48, 8, 12);
  addV(10, 26, 30);
  addV(48, 26, 30);

  // Radial spokes with deliberate gaps.
  addV(29, 8, 11);
  addV(29, 14, 17);
  addV(29, 21, 24);
  addV(29, 27, 30);
  addH(19, 12, 17);
  addH(19, 21, 26);
  addH(19, 32, 37);
  addH(19, 41, 46);

  // Offset stubs for side-lane duels.
  addV(20, 12, 15);
  addV(20, 23, 26);
  addV(38, 12, 15);
  addV(38, 23, 26);

  const spawnPoints = [
    { x: 8, y: 8 },
    { x: 20, y: 4 },
    { x: 38, y: 4 },
    { x: 50, y: 8 },
    { x: 54, y: 19 },
    { x: 50, y: 30 },
    { x: 38, y: 34 },
    { x: 20, y: 34 },
    { x: 8, y: 30 },
    { x: 4, y: 19 },
  ];

  const obstacles = [
    // More non-wall hazards and full-map pressure.
    { x: 12, y: 10, type: 'pit' as const },
    { x: 46, y: 10, type: 'pit' as const },
    { x: 12, y: 28, type: 'pit' as const },
    { x: 46, y: 28, type: 'pit' as const },
    { x: 22, y: 13, type: 'pit' as const },
    { x: 36, y: 13, type: 'pit' as const },
    { x: 22, y: 25, type: 'pit' as const },
    { x: 36, y: 25, type: 'pit' as const },
    { x: 16, y: 19, type: 'mud' as const },
    { x: 42, y: 19, type: 'mud' as const },
    { x: 29, y: 9, type: 'mud' as const },
    { x: 29, y: 29, type: 'mud' as const },
    { x: 18, y: 11, type: 'ice' as const },
    { x: 40, y: 11, type: 'ice' as const },
    { x: 18, y: 27, type: 'ice' as const },
    { x: 40, y: 27, type: 'ice' as const },
    { x: 26, y: 19, type: 'rock' as const, hp: 40 },
    { x: 32, y: 19, type: 'rock' as const, hp: 40 },
    { x: 29, y: 15, type: 'rock' as const, hp: 40 },
    { x: 29, y: 23, type: 'rock' as const, hp: 40 },
  ];

  const items = [
    // Wide-map reward pattern + center objective.
    { x: 29, y: 19, type: 'treasure' as const },
    { x: 24, y: 19, type: 'damage' as const },
    { x: 34, y: 19, type: 'speed' as const },
    { x: 14, y: 11, type: 'health' as const },
    { x: 44, y: 11, type: 'health' as const },
    { x: 14, y: 27, type: 'health' as const },
    { x: 44, y: 27, type: 'health' as const },
    { x: 9, y: 19, type: 'shield' as const },
    { x: 49, y: 19, type: 'shield' as const },
    { x: 29, y: 6, type: 'shield' as const },
    { x: 29, y: 32, type: 'shield' as const },
    { x: 20, y: 9, type: 'magnet' as const },
    { x: 38, y: 29, type: 'magnet' as const },
    { x: 20, y: 29, type: 'exp_bottle' as const },
    { x: 38, y: 9, type: 'exp_bottle' as const },
  ];

  const creepers = [
    { x: 21, y: 19 },
    { x: 37, y: 19 },
    { x: 29, y: 11 },
    { x: 29, y: 27 },
  ];

  const ghasts = [
    { x: 8, y: 19 },
    { x: 50, y: 19 },
    { x: 29, y: 6 },
    { x: 29, y: 32 },
  ];

  const spiders = [
    { x: 16, y: 16 },
    { x: 42, y: 16 },
    { x: 16, y: 22 },
    { x: 42, y: 22 },
  ];

  return {
    width: MAP_GRID_W,
    height: MAP_GRID_H,
    bounds: { minX: 1, maxX: MAP_GRID_W - 2, minY: 1, maxY: MAP_GRID_H - 2 },
    walls: uniqueCells(walls),
    obstacles,
    items,
    creepers,
    ghasts,
    spiders,
    spawnPoints,
    tunnelPos: spawnPoints[0],
  };
}

function createRound3FairMazeBattleLayout(): FixedMapLayout {
  const walls: [number, number][] = [...borderWalls()];

  const addH = (y: number, x1: number, x2: number) => {
    for (let x = x1; x <= x2; x += 1) walls.push([x, y]);
  };
  const addV = (x: number, y1: number, y2: number) => {
    for (let y = y1; y <= y2; y += 1) walls.push([x, y]);
  };

  // Outer ring with 4 broad gates to avoid hard-locking maze paths.
  addH(7, 8, 22);
  addH(7, 36, 50);
  addH(31, 8, 22);
  addH(31, 36, 50);
  addV(8, 8, 14);
  addV(8, 24, 30);
  addV(50, 8, 14);
  addV(50, 24, 30);

  // Mid ring with mirrored side lanes.
  addH(12, 16, 24);
  addH(12, 34, 42);
  addH(26, 16, 24);
  addH(26, 34, 42);
  addV(16, 13, 16);
  addV(16, 22, 25);
  addV(42, 13, 16);
  addV(42, 22, 25);

  // Inner contest ring around center, keeping center tile open.
  addH(16, 24, 27);
  addH(16, 31, 34);
  addH(22, 24, 27);
  addH(22, 31, 34);
  addV(24, 17, 18);
  addV(24, 20, 21);
  addV(34, 17, 18);
  addV(34, 20, 21);

  // Corridor teeth to encourage center collisions while preserving loop exits.
  addH(19, 10, 13);
  addH(19, 45, 48);
  addV(29, 9, 11);
  addV(29, 27, 29);

  // Ring-distributed spawns avoid giving mid-top/mid-bottom a center-lane advantage.
  const spawnPoints = [
    { x: 9, y: 8 },
    { x: 20, y: 5 },
    { x: 38, y: 5 },
    { x: 49, y: 8 },
    { x: 53, y: 19 },
    { x: 49, y: 30 },
    { x: 38, y: 33 },
    { x: 20, y: 33 },
    { x: 9, y: 30 },
    { x: 5, y: 19 },
  ];

  // Center micro-cover rocks
  const obstacles = [
    { x: 27, y: 19, type: 'rock' as const, hp: 40 },
    { x: 31, y: 19, type: 'rock' as const, hp: 40 },
    { x: 29, y: 17, type: 'rock' as const, hp: 40 },
    { x: 29, y: 21, type: 'rock' as const, hp: 40 },
    // Mid-ring mud obstacles (symmetric): slows movement, distributed fairly
    { x: 16, y: 12, type: 'mud' as const },
    { x: 42, y: 12, type: 'mud' as const },
    { x: 16, y: 26, type: 'mud' as const },
    { x: 42, y: 26, type: 'mud' as const },
    // Corridor pit obstacles (symmetric, 4-way): dangerous terrain
    { x: 10, y: 19, type: 'pit' as const },
    { x: 48, y: 19, type: 'pit' as const },
    { x: 29, y: 7, type: 'pit' as const },
    { x: 29, y: 31, type: 'pit' as const },
    // Outer lane ice obstacles (symmetric, diagonal): slippery terrain
    { x: 12, y: 10, type: 'ice' as const },
    { x: 46, y: 10, type: 'ice' as const },
    { x: 12, y: 28, type: 'ice' as const },
    { x: 46, y: 28, type: 'ice' as const },
  ];

  const items = [
    { x: 29, y: 19, type: 'treasure' as const },
    { x: 28, y: 19, type: 'damage' as const },
    { x: 30, y: 19, type: 'speed' as const },
    { x: 20, y: 19, type: 'health' as const },
    { x: 38, y: 19, type: 'shield' as const },
    { x: 29, y: 14, type: 'magnet' as const },
    { x: 29, y: 24, type: 'exp_bottle' as const },
  ];

  // Creepers at cardinal lane intersections: equidistant from all spawns
  const creepers = [
    { x: 21, y: 19 },  // West lane
    { x: 37, y: 19 },  // East lane
    { x: 29, y: 9 },   // North lane
    { x: 29, y: 29 },  // South lane
  ];

  // Spiders at 4 quadrant intersections: symmetric threat zones
  const spiders = [
    { x: 18, y: 15 },  // NW quadrant
    { x: 40, y: 15 },  // NE quadrant
    { x: 18, y: 23 },  // SW quadrant
    { x: 40, y: 23 },  // SE quadrant
  ];

  // Ghasts at all 4 cardinal edges: equitable danger, no lucky/unlucky spawns
  const ghasts = [
    { x: 29, y: 5 },   // North edge (symmetric with south)
    { x: 29, y: 33 },  // South edge
    { x: 5, y: 19 },   // West edge
    { x: 53, y: 19 },  // East edge
  ];

  return {
    width: MAP_GRID_W,
    height: MAP_GRID_H,
    bounds: { minX: 1, maxX: MAP_GRID_W - 2, minY: 1, maxY: MAP_GRID_H - 2 },
    walls: uniqueCells(walls),
    obstacles,
    items,
    creepers,
    ghasts,
    spiders,
    spawnPoints,
    tunnelPos: spawnPoints[0],
  };
}

export default function AdminMapEditorPage() {
  const { user, token, loading: authLoading } = useAuth();
  const router = useRouter();

  const [round, setRound] = useState<MapRound>(1);
  const [mode, setMode] = useState<MapMode>('battle');
  const [tool, setTool] = useState<Tool>('wall');
  const [rampDir, setRampDir] = useState<MapDir>('UP');
  const [copySourceRound, setCopySourceRound] = useState<MapRound>(1);
  const [copySourceMode, setCopySourceMode] = useState<MapMode>('battle');
  const [config, setConfig] = useState<FixedMapsConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [isPainting, setIsPainting] = useState(false);
  const [savedPresets, setSavedPresets] = useState<SavedMapPreset[]>([]);
  const [selectedPresetId, setSelectedPresetId] = useState('');

  const builtInPresets: BuiltInMapPreset[] = useMemo(() => ([
    {
      id: 'builtin_round1_fair_battle',
      name: 'Round 1 Fair Battle',
      round: 1,
      mode: 'battle',
      build: createRound1FairBattleLayout,
    },
    {
      id: 'builtin_round1_fair_battle_v2',
      name: 'Round 1 Fair Battle V2',
      round: 1,
      mode: 'battle',
      build: createRound1FairBattleLayoutV2,
    },
    {
      id: 'builtin_round2_fair_battle',
      name: 'Round 2 Fair Battle',
      round: 2,
      mode: 'battle',
      build: createRound2FairBattleLayout,
    },
    {
      id: 'builtin_round2_fair_battle_v2',
      name: 'Round 2 Fair Battle V2',
      round: 2,
      mode: 'battle',
      build: createRound2FairBattleLayoutV2,
    },
    {
      id: 'builtin_round3_fair_maze',
      name: 'Round 3 Fair Maze',
      round: 3,
      mode: 'battle',
      build: createRound3FairMazeBattleLayout,
    },
  ]), []);

  const headers = useCallback(() => ({ Authorization: `Bearer ${token}` }), [token]);

  const fetchConfig = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch('/api/admin/maps', { headers: headers() });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load fixed maps');
      setConfig(data.config);
    } catch (err: any) {
      toast.error(err.message || 'Failed to load fixed maps');
      setConfig(createClientDefaultConfig());
    } finally {
      setLoading(false);
    }
  }, [token, headers]);

  useEffect(() => {
    fetchConfig();
  }, [fetchConfig]);

  useEffect(() => {
    if (!authLoading && (!user || !user.is_admin)) {
      router.push('/');
    }
  }, [authLoading, user, router]);

  useEffect(() => {
    const onUp = () => setIsPainting(false);
    window.addEventListener('mouseup', onUp);
    return () => window.removeEventListener('mouseup', onUp);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(MAP_PRESETS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      const normalized = parsed
        .filter((p: any) => p && typeof p === 'object' && p.layout)
        .map((p: any) => ({
          id: String(p.id ?? `preset_${Date.now()}`),
          name: String(p.name ?? 'Unnamed Preset'),
          round: (Number(p.round) === 2 ? 2 : Number(p.round) === 3 ? 3 : 1) as MapRound,
          mode: p.mode === 'spawn' ? 'spawn' : 'battle',
          layout: p.layout as FixedMapLayout,
          createdAt: Number(p.createdAt ?? Date.now()),
        })) as SavedMapPreset[];
      setSavedPresets(normalized);
    } catch {
      // Ignore malformed local preset payloads.
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(MAP_PRESETS_STORAGE_KEY, JSON.stringify(savedPresets));
  }, [savedPresets]);

  const roundKey = String(round) as '1' | '2' | '3';
  const layout = config?.rounds[roundKey][mode];

  const availablePresets = useMemo(() => {
    const builtIn = builtInPresets.map((p) => ({
      id: p.id,
      label: `${p.name} (built-in)`,
      round: p.round,
      mode: p.mode,
      source: 'builtin' as const,
    }));
    const custom = savedPresets.map((p) => ({
      id: p.id,
      label: `${p.name} (saved)`,
      round: p.round,
      mode: p.mode,
      source: 'saved' as const,
    }));
    return [...builtIn, ...custom].filter((p) => p.round === round && p.mode === mode);
  }, [builtInPresets, savedPresets, round, mode]);

  const updateLayout = useCallback((updater: (layout: FixedMapLayout) => FixedMapLayout) => {
    setConfig(prev => {
      if (!prev) return prev;
      const rk = String(round) as '1' | '2' | '3';
      const current = prev.rounds[rk][mode];
      const nextLayout = updater(current);
      return {
        ...prev,
        rounds: {
          ...prev.rounds,
          [rk]: {
            ...prev.rounds[rk],
            [mode]: nextLayout,
          },
        },
      };
    });
  }, [round, mode]);

  const removeAt = (l: FixedMapLayout, x: number, y: number): FixedMapLayout => {
    const k = key(x, y);
    const remainingSpawnPoints = l.spawnPoints?.filter((p) => key(p.x, p.y) !== k);
    return {
      ...l,
      walls: l.walls.filter(([wx, wy]) => key(wx, wy) !== k),
      obstacles: l.obstacles.filter((o) => key(o.x, o.y) !== k),
      items: l.items.filter((i) => key(i.x, i.y) !== k),
      creepers: l.creepers.filter((e) => key(e.x, e.y) !== k),
      ghasts: l.ghasts.filter((e) => key(e.x, e.y) !== k),
      spiders: l.spiders.filter((e) => key(e.x, e.y) !== k),
      spawnPoints: remainingSpawnPoints,
      tunnelPos: remainingSpawnPoints?.[0] ?? (l.tunnelPos && key(l.tunnelPos.x, l.tunnelPos.y) === k ? undefined : l.tunnelPos),
    };
  };

  const paintCell = useCallback((x: number, y: number) => {
    if (!layout) return;
    if (x < 0 || x >= MAP_GRID_W || y < 0 || y >= MAP_GRID_H) return;

    updateLayout((current) => {
      const border = x === 0 || x === MAP_GRID_W - 1 || y === 0 || y === MAP_GRID_H - 1;
      let next = removeAt(current, x, y);

      if (tool === 'erase') {
        return next;
      }

      if (tool === 'wall') {
        next.walls = [...next.walls, [x, y]];
        return next;
      }

      if (tool.startsWith('obstacle_')) {
        const type = tool.replace('obstacle_', '') as MapObstacleType;
        next.obstacles = [
          ...next.obstacles,
          {
            x,
            y,
            type,
            ...(type === 'rock' ? { hp: 40 } : {}),
            ...(type === 'ramp' ? { direction: rampDir } : {}),
          },
        ];
        return next;
      }

      if (tool.startsWith('item_')) {
        const type = tool.replace('item_', '') as MapItemType;
        next.items = [...next.items, { x, y, type }];
        return next;
      }

      if (tool === 'creeper') {
        next.creepers = [...next.creepers, { x, y }];
        return next;
      }

      if (tool === 'ghast') {
        next.ghasts = [...next.ghasts, { x, y }];
        return next;
      }

      if (tool === 'spider') {
        next.spiders = [...next.spiders, { x, y }];
        return next;
      }

      if (tool === 'spawn_point') {
        if (border) return next;
        if (mode === 'spawn') {
          next.spawnPoints = [{ x, y }];
        } else {
          const points = next.spawnPoints ?? [];
          const existingIndex = points.findIndex((p) => p.x === x && p.y === y);
          if (existingIndex >= 0) {
            next.spawnPoints = points.filter((_, idx) => idx !== existingIndex);
          } else if (points.length < 10) {
            next.spawnPoints = [...points, { x, y }];
          }
        }
        next.tunnelPos = next.spawnPoints?.[0];
      }

      return next;
    });
  }, [layout, mode, rampDir, tool, updateLayout]);

  const renderCellColor = useCallback((x: number, y: number) => {
    if (!layout) return '#1a1a1a';

    if (layout.spawnPoints?.some((p) => p.x === x && p.y === y)) {
      return '#facc15';
    }

    if (layout.walls.some(([wx, wy]) => wx === x && wy === y)) return '#d5dbe6';

    const obstacle = layout.obstacles.find((o) => o.x === x && o.y === y);
    if (obstacle) {
      if (obstacle.type === 'rock') return '#6b7280';
      if (obstacle.type === 'pit') return '#1f2937';
      if (obstacle.type === 'ramp') return '#f59e0b';
      if (obstacle.type === 'mud') return '#92400e';
      return '#60a5fa';
    }

    const item = layout.items.find((i) => i.x === x && i.y === y);
    if (item) {
      if (item.type === 'health') return '#22c55e';
      if (item.type === 'damage') return '#ef4444';
      if (item.type === 'speed') return '#eab308';
      if (item.type === 'shield') return '#3b82f6';
      if (item.type === 'magnet') return '#f97316';
      if (item.type === 'treasure') return '#facc15';
      if (item.type === 'exp_bottle') return '#a855f7';
      if (item.type === 'chest') return '#b45309';
      return '#78716c';
    }

    if (layout.creepers.some((e) => e.x === x && e.y === y)) return '#ef4444';
    if (layout.ghasts.some((e) => e.x === x && e.y === y)) return '#a3e635';
    if (layout.spiders.some((e) => e.x === x && e.y === y)) return '#ec4899';

    const inBounds = x >= layout.bounds.minX && x <= layout.bounds.maxX && y >= layout.bounds.minY && y <= layout.bounds.maxY;
    return inBounds ? '#111827' : '#334155';
  }, [layout, mode]);

  const validation = useMemo(() => {
    if (!layout) return { ok: false, issues: ['Map layout missing'] };
    const issues: string[] = [];

    if (layout.bounds.minX > layout.bounds.maxX || layout.bounds.minY > layout.bounds.maxY) {
      issues.push('Bounds are invalid (min greater than max).');
    }

    if (mode === 'spawn') {
      const spawnPoints = layout.spawnPoints ?? [];
      if (spawnPoints.length !== 1) {
        issues.push('Spawn layout should have exactly 1 spawn point.');
      }
    } else {
      const spawnPoints = layout.spawnPoints ?? [];
      if (spawnPoints.length === 0) issues.push('Battle layout should have at least 1 spawn point.');
      if (spawnPoints.length > 10) issues.push('Battle layout can have at most 10 spawn points.');
    }

    const seen = new Set<string>();
    const allCells: Array<[string, number, number]> = [];
    for (const [x, y] of layout.walls) allCells.push(['wall', x, y]);
    for (const o of layout.obstacles) allCells.push(['obstacle', o.x, o.y]);
    for (const i of layout.items) allCells.push(['item', i.x, i.y]);
    for (const e of layout.creepers) allCells.push(['creeper', e.x, e.y]);
    for (const e of layout.ghasts) allCells.push(['ghast', e.x, e.y]);
    for (const e of layout.spiders) allCells.push(['spider', e.x, e.y]);
    for (const p of layout.spawnPoints ?? []) allCells.push(['spawn', p.x, p.y]);

    for (const [tag, x, y] of allCells) {
      const k = key(x, y);
      if (seen.has(k)) {
        issues.push(`Overlapping tiles detected near ${x},${y}.`);
        break;
      }
      seen.add(k);
      if (x < 0 || x >= MAP_GRID_W || y < 0 || y >= MAP_GRID_H) {
        issues.push(`Out-of-bounds ${tag} at ${x},${y}.`);
        break;
      }
    }

    return { ok: issues.length === 0, issues };
  }, [layout, mode]);

  const onSave = async () => {
    if (!token || !config) return;
    setSaving(true);
    try {
      const res = await fetch('/api/admin/maps', {
        method: 'PUT',
        headers: { ...headers(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ config }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save map config');
      setConfig(data.config);
      toast.success('Fixed maps saved. Simulations and tournaments now use this map set.');
    } catch (err: any) {
      toast.error(err.message || 'Failed to save maps');
    } finally {
      setSaving(false);
    }
  };

  const resetCurrent = () => {
    updateLayout(() => createClientDefaultLayout(mode));
    toast.success(`Reset ${mode} map for round ${round} to default.`);
  };

  const copyFromSource = () => {
    if (!config) return;
    const source = config.rounds[String(copySourceRound) as '1' | '2' | '3'][copySourceMode];
    updateLayout(() => JSON.parse(JSON.stringify(source)) as FixedMapLayout);
    toast.success(`Copied round ${copySourceRound} ${copySourceMode} map into current editor.`);
  };

  const applySelectedPreset = () => {
    if (!selectedPresetId) {
      toast.error('Select a preset first.');
      return;
    }

    const builtIn = builtInPresets.find((p) => p.id === selectedPresetId);
    if (builtIn) {
      if (builtIn.round !== round || builtIn.mode !== mode) {
        toast.error('Preset round/mode does not match current selection.');
        return;
      }
      updateLayout(() => builtIn.build());
      toast.success(`Applied preset: ${builtIn.name}`);
      return;
    }

    const saved = savedPresets.find((p) => p.id === selectedPresetId);
    if (!saved) {
      toast.error('Preset not found.');
      return;
    }
    if (saved.round !== round || saved.mode !== mode) {
      toast.error('Preset round/mode does not match current selection.');
      return;
    }

    const cloned = JSON.parse(JSON.stringify(saved.layout)) as FixedMapLayout;
    updateLayout(() => cloned);
    toast.success(`Applied preset: ${saved.name}`);
  };

  const saveCurrentAsPreset = () => {
    if (!layout) return;
    const input = window.prompt('Preset name for current layout:');
    const name = input?.trim();
    if (!name) return;

    const cloned = JSON.parse(JSON.stringify(layout)) as FixedMapLayout;
    const next: SavedMapPreset = {
      id: `preset_${Date.now()}_${Math.floor(Math.random() * 100000)}`,
      name,
      round,
      mode,
      layout: cloned,
      createdAt: Date.now(),
    };
    setSavedPresets((prev) => [next, ...prev]);
    setSelectedPresetId(next.id);
    toast.success(`Saved preset: ${name}`);
  };

  if (authLoading || !user?.is_admin || loading || !layout) {
    return (
      <div className="min-h-[calc(100vh-64px)] flex items-center justify-center">
        <div className="font-pixel text-mc-grass text-sm animate-pulse">Loading map editor...</div>
      </div>
    );
  }

  const counts = {
    walls: layout.walls.length,
    obstacles: layout.obstacles.length,
    items: layout.items.length,
    creepers: layout.creepers.length,
    ghasts: layout.ghasts.length,
    spiders: layout.spiders.length,
  };

  return (
    <div className="max-w-[1800px] mx-auto px-4 py-6 font-mono text-mc-textPrimary">
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <h1 className="font-pixel text-xl text-mc-gold">Admin Fixed Map Editor</h1>
        <button onClick={() => router.push('/admin')} className="mc-btn mc-btn-gray text-xs">Back</button>
      </div>

      <div className="bg-mc-cobble mc-block-border p-4 mb-4 flex flex-wrap gap-3 items-end">
        <div>
          <label className="block text-xs text-mc-textMuted mb-1">Round</label>
          <select value={round} onChange={(e) => setRound(Number(e.target.value) as MapRound)} className="mc-input bg-green-500 text-black text-sm">
            {ROUND_KEYS.map((r) => <option key={r} value={r}>Round {r}</option>)}
          </select>
        </div>

        <div>
          <label className="block text-xs text-mc-textMuted mb-1">Mode</label>
          <select value={mode} onChange={(e) => setMode(e.target.value as MapMode)} className="mc-input bg-green-500 text-black text-sm">
            {MODES.map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}
          </select>
        </div>

        <button onClick={onSave} disabled={saving} className="mc-btn mc-btn-gold flex items-center gap-2 text-xs">
          {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save All Maps
        </button>

        <button onClick={fetchConfig} className="mc-btn mc-btn-gray flex items-center gap-2 text-xs">
          <RefreshCw className="w-4 h-4" /> Reload from DB
        </button>

        <button onClick={resetCurrent} className="mc-btn mc-btn-gray flex items-center gap-2 text-xs">
          <Eraser className="w-4 h-4" /> Reset Current Layout
        </button>

        <div className="ml-auto flex flex-wrap items-end gap-2">
          <div>
            <label className="block text-xs text-mc-textMuted mb-1">Copy from Round</label>
            <select value={copySourceRound} onChange={(e) => setCopySourceRound(Number(e.target.value) as MapRound)} className="mc-input bg-green-500 text-black text-sm">
              {ROUND_KEYS.map((r) => <option key={r} value={r}>Round {r}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs text-mc-textMuted mb-1">Copy from Mode</label>
            <select value={copySourceMode} onChange={(e) => setCopySourceMode(e.target.value as MapMode)} className="mc-input bg-green-500 text-black text-sm">
              {MODES.map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}
            </select>
          </div>
          <button onClick={copyFromSource} className="mc-btn mc-btn-gray flex items-center gap-2 text-xs">
            <Copy className="w-4 h-4" /> Copy Into Current
          </button>
        </div>

        <div className="w-full flex flex-wrap items-end gap-2">
          <div>
            <label className="block text-xs text-mc-textMuted mb-1">Presets ({mode.toUpperCase()} R{round})</label>
            <select
              value={selectedPresetId}
              onChange={(e) => setSelectedPresetId(e.target.value)}
              className="mc-input bg-green-500 text-black text-sm min-w-[220px]"
            >
              <option value="">Select preset...</option>
              {availablePresets.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
          </div>
          <button onClick={applySelectedPreset} className="mc-btn mc-btn-gray text-xs">
            Apply Selected Preset
          </button>
          <button onClick={saveCurrentAsPreset} className="mc-btn mc-btn-gray text-xs">
            Save Current As Preset
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[360px_1fr] gap-4">
        <div className="bg-mc-cobble mc-block-border p-4 space-y-4">
          <div>
            <h2 className="font-pixel text-xs text-mc-gold mb-2">Paint Tools</h2>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => setTool('erase')} className={`mc-btn text-xs ${tool === 'erase' ? 'mc-btn-gold' : 'mc-btn-gray'}`}>Erase</button>
              <button onClick={() => setTool('wall')} className={`mc-btn text-xs ${tool === 'wall' ? 'mc-btn-gold' : 'mc-btn-gray'}`}>Wall</button>
              {OBSTACLE_TOOLS.map((t) => (
                <button key={t.key} onClick={() => setTool(t.key)} className={`mc-btn text-xs ${tool === t.key ? 'mc-btn-gold' : 'mc-btn-gray'}`}>
                  {t.label}
                </button>
              ))}
              {ITEM_TOOLS.map((t) => (
                <button key={t.key} onClick={() => setTool(t.key)} className={`mc-btn text-xs ${tool === t.key ? 'mc-btn-gold' : 'mc-btn-gray'}`}>
                  {t.label}
                </button>
              ))}
              <button onClick={() => setTool('creeper')} className={`mc-btn text-xs ${tool === 'creeper' ? 'mc-btn-gold' : 'mc-btn-gray'}`}>Creeper</button>
              <button onClick={() => setTool('ghast')} className={`mc-btn text-xs ${tool === 'ghast' ? 'mc-btn-gold' : 'mc-btn-gray'}`}>Ghast</button>
              <button onClick={() => setTool('spider')} className={`mc-btn text-xs ${tool === 'spider' ? 'mc-btn-gold' : 'mc-btn-gray'}`}>Spider</button>
              <button onClick={() => setTool('spawn_point')} className={`mc-btn text-xs ${tool === 'spawn_point' ? 'mc-btn-gold' : 'mc-btn-gray'}`}>
                {mode === 'spawn' ? 'Spawn Point' : 'Spawn Points'}
              </button>
            </div>
          </div>

          {tool === 'obstacle_ramp' && (
            <div>
              <h3 className="font-pixel text-xs text-mc-gold mb-2">Ramp Direction</h3>
              <div className="grid grid-cols-2 gap-2">
                {RAMP_DIRS.map((dir) => (
                  <button key={dir} onClick={() => setRampDir(dir)} className={`mc-btn text-xs ${rampDir === dir ? 'mc-btn-gold' : 'mc-btn-gray'}`}>
                    {dir}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <h3 className="font-pixel text-xs text-mc-gold mb-2">Arena Bounds</h3>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-mc-textMuted">
                minX
                <input
                  type="number"
                  className="mc-input w-full mt-1 bg-green-500 text-black"
                  value={layout.bounds.minX}
                  onChange={(e) => {
                    const value = clamp(Number(e.target.value || 1), 1, MAP_GRID_W - 2);
                    updateLayout((current) => ({
                      ...current,
                      bounds: {
                        ...current.bounds,
                        minX: value,
                        maxX: Math.max(value, current.bounds.maxX),
                      },
                    }));
                  }}
                />
              </label>
              <label className="text-xs text-mc-textMuted">
                maxX
                <input
                  type="number"
                  className="mc-input w-full mt-1 bg-green-500 text-black"
                  value={layout.bounds.maxX}
                  onChange={(e) => {
                    const value = clamp(Number(e.target.value || MAP_GRID_W - 2), 1, MAP_GRID_W - 2);
                    updateLayout((current) => ({
                      ...current,
                      bounds: {
                        ...current.bounds,
                        minX: Math.min(current.bounds.minX, value),
                        maxX: value,
                      },
                    }));
                  }}
                />
              </label>
              <label className="text-xs text-mc-textMuted">
                minY
                <input
                  type="number"
                  className="mc-input w-full mt-1 bg-green-500 text-black"
                  value={layout.bounds.minY}
                  onChange={(e) => {
                    const value = clamp(Number(e.target.value || 1), 1, MAP_GRID_H - 2);
                    updateLayout((current) => ({
                      ...current,
                      bounds: {
                        ...current.bounds,
                        minY: value,
                        maxY: Math.max(value, current.bounds.maxY),
                      },
                    }));
                  }}
                />
              </label>
              <label className="text-xs text-mc-textMuted">
                maxY
                <input
                  type="number"
                  className="mc-input w-full mt-1 bg-green-500 text-black"
                  value={layout.bounds.maxY}
                  onChange={(e) => {
                    const value = clamp(Number(e.target.value || MAP_GRID_H - 2), 1, MAP_GRID_H - 2);
                    updateLayout((current) => ({
                      ...current,
                      bounds: {
                        ...current.bounds,
                        minY: Math.min(current.bounds.minY, value),
                        maxY: value,
                      },
                    }));
                  }}
                />
              </label>
            </div>
          </div>

          <div>
            <h3 className="font-pixel text-xs text-mc-gold mb-2">Counts</h3>
            <div className="text-xs text-mc-textMuted space-y-1">
              <div>Walls: {counts.walls}</div>
              <div>Obstacles: {counts.obstacles}</div>
              <div>Items: {counts.items}</div>
              <div>Creepers: {counts.creepers}</div>
              <div>Ghasts: {counts.ghasts}</div>
              <div>Spiders: {counts.spiders}</div>
              <div>Spawn Points: {layout.spawnPoints?.length ?? 0}{mode === 'spawn' ? '/1' : '/10'}</div>
            </div>
          </div>

          <div>
            <h3 className="font-pixel text-xs text-mc-gold mb-2">Validation</h3>
            {validation.ok ? (
              <div className="text-xs text-green-400">Layout looks valid.</div>
            ) : (
              <ul className="text-xs text-red-400 space-y-1">
                {validation.issues.map((issue, i) => (
                  <li key={i}>- {issue}</li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="bg-mc-cobble mc-block-border p-3 overflow-auto">
          <div className="text-xs text-mc-textMuted mb-2 flex items-center gap-2">
            <Square className="w-4 h-4" /> Click or drag to paint. Current tool: <span className="text-mc-gold font-pixel">{tool}</span>
          </div>
          <div
            className="inline-grid gap-[1px] bg-black p-1 select-none"
            style={{ gridTemplateColumns: `repeat(${MAP_GRID_W}, minmax(0, 14px))` }}
            onMouseDown={() => setIsPainting(true)}
          >
            {Array.from({ length: MAP_GRID_H }).map((_, y) =>
              Array.from({ length: MAP_GRID_W }).map((__, x) => (
                <button
                  key={`${x}-${y}`}
                  type="button"
                  title={`${x},${y}`}
                  className="w-[14px] h-[14px] border border-black/40"
                  style={{ backgroundColor: renderCellColor(x, y) }}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setIsPainting(true);
                    paintCell(x, y);
                  }}
                  onMouseEnter={() => {
                    if (isPainting) paintCell(x, y);
                  }}
                />
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
