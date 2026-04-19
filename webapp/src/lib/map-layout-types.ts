export const MAP_GRID_W = 59;
export const MAP_GRID_H = 39;

export type MapMode = 'battle' | 'spawn';
export type MapRound = 1 | 2 | 3;
export type MapObstacleType = 'rock' | 'pit' | 'ramp' | 'mud' | 'ice';
export type MapItemType = 'speed' | 'damage' | 'health' | 'shield' | 'magnet' | 'treasure' | 'exp_bottle' | 'chest' | 'chest_empty';
export type MapDir = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';

export interface MapBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface MapObstaclePlacement {
  x: number;
  y: number;
  type: MapObstacleType;
  hp?: number;
  direction?: MapDir;
}

export interface MapItemPlacement {
  x: number;
  y: number;
  type: MapItemType;
}

export interface MapEnemyPlacement {
  x: number;
  y: number;
}

export interface FixedMapLayout {
  width: number;
  height: number;
  bounds: MapBounds;
  walls: [number, number][];
  obstacles: MapObstaclePlacement[];
  items: MapItemPlacement[];
  creepers: MapEnemyPlacement[];
  ghasts: MapEnemyPlacement[];
  spiders: MapEnemyPlacement[];
  spawnPoints?: { x: number; y: number }[];
  tunnelPos?: { x: number; y: number };
}

export interface RoundMapBundle {
  battle: FixedMapLayout;
  spawn: FixedMapLayout;
}

export interface FixedMapsConfig {
  version: 1;
  updated_at: number;
  updated_by: string;
  rounds: {
    '1': RoundMapBundle;
    '2': RoundMapBundle;
    '3': RoundMapBundle;
  };
}
