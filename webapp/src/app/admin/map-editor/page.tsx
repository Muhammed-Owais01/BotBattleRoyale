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

  const roundKey = String(round) as '1' | '2' | '3';
  const layout = config?.rounds[roundKey][mode];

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
