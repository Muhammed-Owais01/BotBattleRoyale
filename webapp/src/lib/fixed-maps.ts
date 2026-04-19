import { getSetting, setSetting } from '@/lib/models';
import {
  MAP_GRID_W,
  MAP_GRID_H,
  type MapMode,
  type MapRound,
  type MapObstacleType,
  type MapItemType,
  type MapDir,
  type MapBounds,
  type MapObstaclePlacement,
  type MapItemPlacement,
  type MapEnemyPlacement,
  type FixedMapLayout,
  type FixedMapsConfig,
} from '@/lib/map-layout-types';

export { MAP_GRID_W, MAP_GRID_H };
export type {
  MapMode,
  MapRound,
  MapObstacleType,
  MapItemType,
  MapDir,
  MapBounds,
  MapObstaclePlacement,
  MapItemPlacement,
  MapEnemyPlacement,
  FixedMapLayout,
  FixedMapsConfig,
};

export const FIXED_MAPS_SETTING_KEY = 'fixed_maps_v1';

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

function inGrid(x: number, y: number) {
  return x >= 0 && x < MAP_GRID_W && y >= 0 && y < MAP_GRID_H;
}

function uniqueCells(cells: [number, number][]): [number, number][] {
  const set = new Set<string>();
  const out: [number, number][] = [];
  for (const [x, y] of cells) {
    const k = `${x},${y}`;
    if (set.has(k)) continue;
    set.add(k);
    out.push([x, y]);
  }
  return out;
}

function normalizeBounds(bounds?: Partial<MapBounds>): MapBounds {
  const minX = clamp(bounds?.minX ?? 1, 1, MAP_GRID_W - 2);
  const maxX = clamp(bounds?.maxX ?? MAP_GRID_W - 2, minX, MAP_GRID_W - 2);
  const minY = clamp(bounds?.minY ?? 1, 1, MAP_GRID_H - 2);
  const maxY = clamp(bounds?.maxY ?? MAP_GRID_H - 2, minY, MAP_GRID_H - 2);
  return { minX, maxX, minY, maxY };
}

function borderWalls(): [number, number][] {
  const walls: [number, number][] = [];
  for (let x = 0; x < MAP_GRID_W; x++) {
    walls.push([x, 0], [x, MAP_GRID_H - 1]);
  }
  for (let y = 0; y < MAP_GRID_H; y++) {
    walls.push([0, y], [MAP_GRID_W - 1, y]);
  }
  return uniqueCells(walls);
}

function defaultSpawnPoints(): { x: number; y: number }[] {
  const x = MAP_GRID_W - 2;
  const startY = 3;
  const endY = MAP_GRID_H - 4;
  const total = 10;
  const points: { x: number; y: number }[] = [];
  for (let i = 0; i < total; i += 1) {
    const t = total === 1 ? 0 : i / (total - 1);
    const y = clamp(Math.round(startY + (endY - startY) * t), 1, MAP_GRID_H - 2);
    points.push({ x, y });
  }
  return points;
}

function defaultSpawnPoint(): { x: number; y: number } {
  return { x: MAP_GRID_W - 2, y: Math.floor(MAP_GRID_H / 2) };
}

function uniquePoints(points: { x: number; y: number }[]): { x: number; y: number }[] {
  const seen = new Set<string>();
  const out: { x: number; y: number }[] = [];
  for (const point of points) {
    const k = `${point.x},${point.y}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(point);
  }
  return out;
}

export function createDefaultLayout(mode: MapMode): FixedMapLayout {
  const spawnPoints = mode === 'battle' ? defaultSpawnPoints() : [defaultSpawnPoint()];
  const base: FixedMapLayout = {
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
  return base;
}

function normalizeLayout(input: any, mode: MapMode): FixedMapLayout {
  const base = createDefaultLayout(mode);
  const bounds = normalizeBounds(input?.bounds);

  const walls = uniqueCells([
    ...borderWalls(),
    ...((Array.isArray(input?.walls) ? input.walls : [])
      .map((p: any) => [Number(p?.[0]), Number(p?.[1])] as [number, number])
      .filter((pos: [number, number]) => Number.isFinite(pos[0]) && Number.isFinite(pos[1]) && inGrid(pos[0], pos[1]))),
  ]);

  const toEnemy = (arr: any): MapEnemyPlacement[] => {
    if (!Array.isArray(arr)) return [];
    return arr
      .map((e: any) => ({ x: Number(e?.x), y: Number(e?.y) }))
      .filter((e) => Number.isFinite(e.x) && Number.isFinite(e.y) && inGrid(e.x, e.y));
  };

  const occupied = new Set<string>(walls.map(([x, y]) => `${x},${y}`));

  const obstacles: MapObstaclePlacement[] = [];
  if (Array.isArray(input?.obstacles)) {
    for (const raw of input.obstacles) {
      const x = Number(raw?.x);
      const y = Number(raw?.y);
      const type = raw?.type as MapObstacleType;
      if (!Number.isFinite(x) || !Number.isFinite(y) || !inGrid(x, y)) continue;
      if (!['rock', 'pit', 'ramp', 'mud', 'ice'].includes(type)) continue;
      const k = `${x},${y}`;
      if (occupied.has(k)) continue;
      const hp = type === 'rock' ? clamp(Number(raw?.hp ?? 40), 1, 200) : 0;
      const direction: MapDir | undefined = type === 'ramp' && ['UP', 'DOWN', 'LEFT', 'RIGHT'].includes(raw?.direction)
        ? raw.direction
        : undefined;
      obstacles.push({ x, y, type, hp, direction });
      occupied.add(k);
    }
  }

  const items: MapItemPlacement[] = [];
  if (Array.isArray(input?.items)) {
    for (const raw of input.items) {
      const x = Number(raw?.x);
      const y = Number(raw?.y);
      const type = raw?.type as MapItemType;
      if (!Number.isFinite(x) || !Number.isFinite(y) || !inGrid(x, y)) continue;
      if (!['speed', 'damage', 'health', 'shield', 'magnet', 'treasure', 'exp_bottle', 'chest', 'chest_empty'].includes(type)) continue;
      const k = `${x},${y}`;
      if (occupied.has(k)) continue;
      items.push({ x, y, type });
      occupied.add(k);
    }
  }

  const filterEnemies = (arr: MapEnemyPlacement[]) => {
    const out: MapEnemyPlacement[] = [];
    for (const e of arr) {
      const k = `${e.x},${e.y}`;
      if (occupied.has(k)) continue;
      out.push(e);
      occupied.add(k);
    }
    return out;
  };

  const creepers = filterEnemies(toEnemy(input?.creepers));
  const ghasts = filterEnemies(toEnemy(input?.ghasts));
  const spiders = filterEnemies(toEnemy(input?.spiders));

  const occupiedCells = new Set<string>([...occupied]);
  for (const c of creepers) occupiedCells.add(`${c.x},${c.y}`);
  for (const g of ghasts) occupiedCells.add(`${g.x},${g.y}`);
  for (const s of spiders) occupiedCells.add(`${s.x},${s.y}`);

  const normalizeSpawnPoints = (): { x: number; y: number }[] => {
    const hasSpawnPoints = input != null && Object.prototype.hasOwnProperty.call(input, 'spawnPoints') && Array.isArray(input.spawnPoints);
    const rawPoints = hasSpawnPoints
      ? input.spawnPoints
      : input?.tunnelPos
        ? [input.tunnelPos]
        : base.spawnPoints ?? [];

    const points: { x: number; y: number }[] = [];
    for (const raw of rawPoints) {
      const x = Number(raw?.x);
      const y = Number(raw?.y);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !inGrid(x, y)) continue;
      if (x === 0 || x === MAP_GRID_W - 1 || y === 0 || y === MAP_GRID_H - 1) continue;
      const k = `${x},${y}`;
      if (occupiedCells.has(k)) continue;
      points.push({ x, y });
      if (points.length >= 10) break;
    }

    const deduped = uniquePoints(points);
    if (hasSpawnPoints || input?.tunnelPos) return deduped;
    return deduped.length > 0 ? deduped : base.spawnPoints ?? [];
  };

  const spawnPoints = mode === 'spawn' ? normalizeSpawnPoints() : undefined;
  const battleSpawnPoints = mode === 'battle' ? normalizeSpawnPoints() : undefined;

  let tunnelPos: { x: number; y: number } | undefined = undefined;
  if (mode === 'spawn') {
    const fallback = spawnPoints?.[0] ?? base.tunnelPos!;
    const tx = Number(input?.tunnelPos?.x ?? fallback.x);
    const ty = Number(input?.tunnelPos?.y ?? fallback.y);
    tunnelPos = {
      x: Number.isFinite(tx) ? clamp(tx, 1, MAP_GRID_W - 2) : fallback.x,
      y: Number.isFinite(ty) ? clamp(ty, 1, MAP_GRID_H - 2) : fallback.y,
    };
  }

  const finalSpawnPoints = mode === 'battle'
    ? (battleSpawnPoints && battleSpawnPoints.length > 0 ? battleSpawnPoints : defaultSpawnPoints())
    : (spawnPoints && spawnPoints.length > 0 ? spawnPoints : [defaultSpawnPoint()]);

  return {
    width: MAP_GRID_W,
    height: MAP_GRID_H,
    bounds,
    walls,
    obstacles,
    items,
    creepers,
    ghasts,
    spiders,
    spawnPoints: finalSpawnPoints,
    tunnelPos,
  };
}

export function createDefaultFixedMapsConfig(updatedBy = 'system'): FixedMapsConfig {
  return {
    version: 1,
    updated_at: Date.now(),
    updated_by: updatedBy,
    rounds: {
      '1': { battle: createDefaultLayout('battle'), spawn: createDefaultLayout('spawn') },
      '2': { battle: createDefaultLayout('battle'), spawn: createDefaultLayout('spawn') },
      '3': { battle: createDefaultLayout('battle'), spawn: createDefaultLayout('spawn') },
    },
  };
}

export function normalizeFixedMapsConfig(raw: any, updatedBy = 'system'): FixedMapsConfig {
  const fallback = createDefaultFixedMapsConfig(updatedBy);
  const config: FixedMapsConfig = {
    version: 1,
    updated_at: Number(raw?.updated_at) || Date.now(),
    updated_by: String(raw?.updated_by || updatedBy),
    rounds: {
      '1': {
        battle: normalizeLayout(raw?.rounds?.['1']?.battle, 'battle'),
        spawn: normalizeLayout(raw?.rounds?.['1']?.spawn, 'spawn'),
      },
      '2': {
        battle: normalizeLayout(raw?.rounds?.['2']?.battle, 'battle'),
        spawn: normalizeLayout(raw?.rounds?.['2']?.spawn, 'spawn'),
      },
      '3': {
        battle: normalizeLayout(raw?.rounds?.['3']?.battle, 'battle'),
        spawn: normalizeLayout(raw?.rounds?.['3']?.spawn, 'spawn'),
      },
    },
  };

  // If malformed rounds were missing entirely, keep defaults for safety.
  if (!raw?.rounds) {
    return fallback;
  }

  return config;
}

export async function getFixedMapsConfig(): Promise<FixedMapsConfig> {
  const raw = await getSetting<any>(FIXED_MAPS_SETTING_KEY);
  if (!raw) {
    return createDefaultFixedMapsConfig('system');
  }
  return normalizeFixedMapsConfig(raw, 'system');
}

export async function saveFixedMapsConfig(config: FixedMapsConfig) {
  const normalized = normalizeFixedMapsConfig(config, config.updated_by || 'admin');
  normalized.updated_at = Date.now();
  await setSetting(FIXED_MAPS_SETTING_KEY, normalized);
}

export function getLayoutForRound(config: FixedMapsConfig, round: MapRound, mode: MapMode): FixedMapLayout {
  return config.rounds[String(round) as '1' | '2' | '3'][mode];
}
