import React, { useRef, useEffect, useState, useCallback } from 'react';

const CELL_SIZE = 12;
const COLORS = {
  bg: '#14142a',
  grid: '#1e1e3a',
  wall: '#96969a',
  deadZone: 'rgba(120, 20, 20, 0.4)',
  rock: '#78644e',
  pit: '#1e0828',
  ramp: '#64b464',
  mud: '#654321',
  ice: '#add8e6',
  speed: '#0096ff',
  damage: '#ff3c3c',
  health: '#00dc50',
  shield: '#ffdc32',
  magnet: '#c832ff',
  healthBar: '#00c800',
  healthBarBg: '#640000',
  text: '#f0f0f0',
};

export default function GameCanvas({ gameData }) {
  const canvasRef = useRef(null);
  const [currentFrame, setCurrentFrame] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [showResults, setShowResults] = useState(false);
  const animRef = useRef(null);
  const lastTimeRef = useRef(0);

  const frames = gameData?.frames || [];
  const gw = gameData?.grid_width || 59;
  const gh = gameData?.grid_height || 39;
  const canvasWidth = gw * CELL_SIZE;
  const canvasHeight = gh * CELL_SIZE;

  // Animation loop
  useEffect(() => {
    if (!playing || frames.length === 0) return;
    const interval = Math.max(16, 150 / speed);
    const timer = setInterval(() => {
      setCurrentFrame(prev => {
        if (prev >= frames.length - 1) {
          setPlaying(false);
          setShowResults(true);
          return prev;
        }
        return prev + 1;
      });
    }, interval);
    return () => clearInterval(timer);
  }, [playing, speed, frames.length]);

  // Draw frame
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || frames.length === 0) return;
    const ctx = canvas.getContext('2d');
    const frame = frames[currentFrame];
    if (!frame) return;

    // Clear
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    // Grid lines
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = 0.5;
    for (let x = 0; x <= gw; x++) {
      ctx.beginPath();
      ctx.moveTo(x * CELL_SIZE, 0);
      ctx.lineTo(x * CELL_SIZE, canvasHeight);
      ctx.stroke();
    }
    for (let y = 0; y <= gh; y++) {
      ctx.beginPath();
      ctx.moveTo(0, y * CELL_SIZE);
      ctx.lineTo(canvasWidth, y * CELL_SIZE);
      ctx.stroke();
    }

    // Danger zones
    const bounds = frame.arena_bounds;
    ctx.fillStyle = COLORS.deadZone;
    // Top
    if (bounds[2] > 0)
      ctx.fillRect(0, 0, canvasWidth, bounds[2] * CELL_SIZE);
    // Bottom
    if (bounds[3] < gh)
      ctx.fillRect(0, bounds[3] * CELL_SIZE, canvasWidth, (gh - bounds[3]) * CELL_SIZE);
    // Left
    if (bounds[0] > 0)
      ctx.fillRect(0, 0, bounds[0] * CELL_SIZE, canvasHeight);
    // Right
    if (bounds[1] < gw)
      ctx.fillRect(bounds[1] * CELL_SIZE, 0, (gw - bounds[1]) * CELL_SIZE, canvasHeight);

    // Arena border
    ctx.strokeStyle = '#ff6600';
    ctx.lineWidth = 2;
    ctx.strokeRect(
      bounds[0] * CELL_SIZE, bounds[2] * CELL_SIZE,
      (bounds[1] - bounds[0]) * CELL_SIZE, (bounds[3] - bounds[2]) * CELL_SIZE
    );

    // Walls
    ctx.fillStyle = COLORS.wall;
    for (const [wx, wy] of frame.walls) {
      ctx.fillRect(wx * CELL_SIZE, wy * CELL_SIZE, CELL_SIZE, CELL_SIZE);
    }

    // Obstacles
    for (const [key, obs] of Object.entries(frame.obstacles)) {
      const [ox, oy] = key.split(',').map(Number);
      const px = ox * CELL_SIZE;
      const py = oy * CELL_SIZE;
      switch (obs.type) {
        case 'rock':
          ctx.fillStyle = COLORS.rock;
          ctx.fillRect(px + 1, py + 1, CELL_SIZE - 2, CELL_SIZE - 2);
          ctx.strokeStyle = '#5a4a3c';
          ctx.lineWidth = 1;
          ctx.strokeRect(px + 1, py + 1, CELL_SIZE - 2, CELL_SIZE - 2);
          break;
        case 'pit':
          ctx.fillStyle = COLORS.pit;
          ctx.beginPath();
          ctx.arc(px + CELL_SIZE / 2, py + CELL_SIZE / 2, CELL_SIZE / 2 - 1, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#3c1946';
          ctx.lineWidth = 1;
          ctx.stroke();
          break;
        case 'ramp':
          ctx.fillStyle = COLORS.ramp;
          ctx.fillRect(px + 1, py + 1, CELL_SIZE - 2, CELL_SIZE - 2);
          // Direction arrow
          ctx.fillStyle = '#fff';
          ctx.font = `${CELL_SIZE - 4}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const arrows = { UP: '↑', DOWN: '↓', LEFT: '←', RIGHT: '→' };
          ctx.fillText(arrows[obs.direction] || '↑', px + CELL_SIZE / 2, py + CELL_SIZE / 2);
          break;
        case 'mud':
          ctx.fillStyle = COLORS.mud;
          ctx.fillRect(px + 1, py + 1, CELL_SIZE - 2, CELL_SIZE - 2);
          break;
        case 'ice':
          ctx.fillStyle = COLORS.ice;
          ctx.fillRect(px + 1, py + 1, CELL_SIZE - 2, CELL_SIZE - 2);
          ctx.strokeStyle = '#c8e6ff';
          ctx.lineWidth = 1;
          ctx.strokeRect(px + 1, py + 1, CELL_SIZE - 2, CELL_SIZE - 2);
          break;
      }
    }

    // Items
    for (const [key, item] of Object.entries(frame.items)) {
      const [ix, iy] = key.split(',').map(Number);
      const px = ix * CELL_SIZE + CELL_SIZE / 2;
      const py = iy * CELL_SIZE + CELL_SIZE / 2;
      const itemColors = { speed: COLORS.speed, damage: COLORS.damage, health: COLORS.health, shield: COLORS.shield, magnet: COLORS.magnet };
      ctx.fillStyle = itemColors[item.type] || '#fff';
      ctx.beginPath();
      ctx.arc(px, py, CELL_SIZE / 3, 0, Math.PI * 2);
      ctx.fill();
      // Glow
      ctx.strokeStyle = itemColors[item.type] || '#fff';
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.4;
      ctx.beginPath();
      ctx.arc(px, py, CELL_SIZE / 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Pulse
    if (frame.pulse?.active) {
      const cx = gw / 2 * CELL_SIZE;
      const cy = gh / 2 * CELL_SIZE;
      const r = (frame.pulse.radius || 0) * CELL_SIZE;
      if (r > 0) {
        ctx.strokeStyle = 'rgba(255, 0, 100, 0.6)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255, 80, 150, 0.3)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(0, r - 8), 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Bots
    for (const bot of frame.bots) {
      if (!bot.alive) continue;
      const bx = bot.x * CELL_SIZE;
      const by = bot.y * CELL_SIZE;
      const color = `rgb(${bot.color[0]},${bot.color[1]},${bot.color[2]})`;

      // Bot body - filled circle
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(bx + CELL_SIZE / 2, by + CELL_SIZE / 2, CELL_SIZE / 2 - 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Shield glow
      if (bot.shield_hp > 0) {
        ctx.strokeStyle = 'rgba(255, 220, 50, 0.6)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(bx + CELL_SIZE / 2, by + CELL_SIZE / 2, CELL_SIZE / 2 + 2, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Health bar
      const barW = CELL_SIZE;
      const barH = 2;
      const barY = by - 4;
      ctx.fillStyle = COLORS.healthBarBg;
      ctx.fillRect(bx, barY, barW, barH);
      const hpRatio = bot.health / 100;
      ctx.fillStyle = hpRatio > 0.6 ? COLORS.healthBar : hpRatio > 0.3 ? '#ffa500' : '#ff3232';
      ctx.fillRect(bx, barY, barW * hpRatio, barH);

      // Name
      ctx.fillStyle = '#fff';
      ctx.font = `${Math.max(7, CELL_SIZE * 0.6)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      const name = bot.id.length > 8 ? bot.id.substring(0, 8) : bot.id;
      ctx.fillText(name, bx + CELL_SIZE / 2, barY - 1);
    }
  }, [currentFrame, frames, canvasWidth, canvasHeight, gw, gh]);

  const handleSlider = (e) => {
    const val = parseInt(e.target.value);
    setCurrentFrame(val);
    setShowResults(false);
  };

  const togglePlay = () => {
    if (currentFrame >= frames.length - 1) {
      setCurrentFrame(0);
      setShowResults(false);
    }
    setPlaying(!playing);
  };

  const frame = frames[currentFrame];

  return (
    <div className="game-viewer" style={{ width: '100%', height: '100%' }}>
      <div style={{ position: 'relative' }}>
        <canvas
          ref={canvasRef}
          width={canvasWidth}
          height={canvasHeight}
          style={{ maxWidth: '100%', height: 'auto', display: 'block' }}
        />
        {showResults && gameData.results && (
          <div className="results-overlay">
            <h2>🏆 Battle Complete!</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%', maxWidth: '400px' }}>
              {gameData.results.map((r, i) => (
                <div key={r.id} className="leaderboard-entry card" style={{ padding: '10px 16px' }}>
                  <span style={{
                    fontFamily: 'Orbitron', fontWeight: 700, fontSize: '1rem', width: '30px',
                    color: i === 0 ? '#ffd700' : i === 1 ? '#c0c0c0' : i === 2 ? '#cd7f32' : 'var(--text-muted)'
                  }}>
                    #{r.placement}
                  </span>
                  <span style={{ flex: 1, fontWeight: 600, color: `rgb(${r.color[0]},${r.color[1]},${r.color[2]})` }}>
                    {r.id}
                  </span>
                  <span style={{ fontFamily: 'JetBrains Mono', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    {r.kills}K | {r.damage_dealt}D
                  </span>
                </div>
              ))}
            </div>
            <button className="btn btn-primary" style={{ marginTop: '16px' }}
              onClick={() => { setShowResults(false); setCurrentFrame(0); setPlaying(true); }}>
              Replay
            </button>
          </div>
        )}
      </div>

      {/* Controls */}
      <div className="game-controls" style={{ marginTop: '12px' }}>
        <button className="btn btn-secondary" onClick={togglePlay} style={{ padding: '6px 14px', fontSize: '0.8rem' }}>
          {playing ? '⏸ Pause' : '▶ Play'}
        </button>
        <input type="range" min={0} max={frames.length - 1} value={currentFrame} onChange={handleSlider} />
        <span className="turn-display">
          Turn {frame?.turn || 0} / {frames[frames.length - 1]?.turn || 0}
        </span>
        <div style={{ display: 'flex', gap: '4px' }}>
          {[1, 2, 5, 10].map(s => (
            <button key={s}
              className={`btn ${speed === s ? 'btn-primary' : 'btn-secondary'} speed-btn`}
              onClick={() => setSpeed(s)}>
              {s}x
            </button>
          ))}
        </div>
      </div>

      {/* Scoreboard */}
      {frame && (
        <div className="playback-scoreboard">
          {frame.bots
            .sort((a, b) => (b.alive ? 1 : 0) - (a.alive ? 1 : 0) || b.health - a.health)
            .map(bot => (
              <div key={bot.id} className={`sb-entry ${!bot.alive ? 'dead' : ''}`}>
                <span className="sb-color-dot" style={{ background: `rgb(${bot.color[0]},${bot.color[1]},${bot.color[2]})` }} />
                <span>{bot.id.substring(0, 10)}</span>
                <span className="sb-hp">{bot.alive ? `${bot.health}HP` : '💀'}</span>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
