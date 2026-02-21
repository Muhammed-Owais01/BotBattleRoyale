import React, { useState, useEffect, useRef, useCallback } from 'react';
import Editor from '@monaco-editor/react';
import { useAuth } from '../context/AuthContext';
import API from '../api';
import toast from 'react-hot-toast';
import GameCanvas from '../components/GameCanvas';

export default function Playground() {
  const { user } = useAuth();
  const [code, setCode] = useState('');
  const [template, setTemplate] = useState('');
  const [running, setRunning] = useState(false);
  const [gameData, setGameData] = useState(null);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [botName, setBotName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [myBots, setMyBots] = useState([]);

  // Load template and user's bots on mount
  useEffect(() => {
    API.get('/template').then(res => {
      setTemplate(res.data.template);
      setCode(res.data.template);
    }).catch(() => toast.error('Failed to load template'));

    API.get('/bots').then(res => {
      setMyBots(res.data.bots);
      // If user has a previous submission, load its code
      if (res.data.bots.length > 0) {
        const latest = res.data.bots[0];
        setCode(latest.code);
        setBotName(latest.bot_name);
      }
    }).catch(() => {});
  }, []);

  const handleRun = async () => {
    setRunning(true);
    setGameData(null);
    try {
      const res = await API.post('/playground/run', { code });
      setGameData(res.data);
      toast.success('Game complete!');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to run game');
    } finally {
      setRunning(false);
    }
  };

  const handleSubmit = async () => {
    if (!botName.trim()) return toast.error('Give your bot a name!');
    setSubmitting(true);
    try {
      const res = await API.post('/bots', { code, bot_name: botName.trim() });
      toast.success(res.data.message || 'Bot submitted!');
      setShowSubmitModal(false);
      // Refresh bots list
      const botsRes = await API.get('/bots');
      setMyBots(botsRes.data.bots);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  const resetToTemplate = () => {
    if (window.confirm('Reset code to template? Your current changes will be lost.')) {
      setCode(template);
      toast.success('Code reset to template');
    }
  };

  return (
    <div className="playground">
      {/* Left: Code Editor */}
      <div className="playground-editor">
        <div className="template-info">
          <p>
            <span className="info-badge">TEMPLATE</span>
            Write your bot using the template below. Your bot must have a <code>Bot</code> class with
            <code> __init__</code> and <code>take_turn</code> methods. Use an LLM like GPT to help you
            craft a winning strategy!
          </p>
        </div>
        <div className="editor-header">
          <h3>⚔️ Bot Code Editor</h3>
          <div className="editor-actions">
            <button className="btn btn-secondary" onClick={resetToTemplate}
              style={{ padding: '6px 14px', fontSize: '0.75rem' }}>
              Reset
            </button>
            <button className="btn btn-primary" onClick={handleRun} disabled={running}
              style={{ padding: '6px 14px', fontSize: '0.75rem' }}>
              {running ? '⏳ Running...' : '▶ Run Test'}
            </button>
            <button className="btn btn-success" onClick={() => setShowSubmitModal(true)}
              style={{ padding: '6px 14px', fontSize: '0.75rem' }}>
              📤 Submit
            </button>
          </div>
        </div>
        <div className="editor-container">
          <Editor
            height="100%"
            defaultLanguage="python"
            value={code}
            onChange={(val) => setCode(val || '')}
            theme="vs-dark"
            options={{
              minimap: { enabled: false },
              fontSize: 14,
              fontFamily: "'JetBrains Mono', monospace",
              lineNumbers: 'on',
              scrollBeyondLastLine: false,
              wordWrap: 'on',
              padding: { top: 16 },
              automaticLayout: true,
            }}
          />
        </div>
      </div>

      {/* Right: Game View */}
      <div className="playground-view">
        <div className="view-header">
          <h3>🎮 Battle Arena</h3>
          {gameData && (
            <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem', fontFamily: 'JetBrains Mono' }}>
              {gameData.total_turns} turns | {gameData.results?.length} bots
            </span>
          )}
        </div>
        <div className="game-canvas-container">
          {running ? (
            <div className="loading-container">
              <div className="spinner" />
              <p>Running battle simulation...</p>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                Your bot vs 4 AI opponents
              </p>
            </div>
          ) : gameData ? (
            <GameCanvas gameData={gameData} />
          ) : (
            <div className="empty-state">
              <span className="empty-icon">🎯</span>
              <h3>Ready to Battle</h3>
              <p>Edit your bot code and click "Run Test" to watch it fight!</p>
              <p style={{ marginTop: '12px', fontSize: '0.8rem' }}>
                Your bot will battle against 4 AI opponents.
              </p>
            </div>
          )}
        </div>
        {gameData && (
          <div className="game-info-panel">
            {gameData.results?.slice(0, 5).map((bot, i) => (
              <div key={bot.id} className="game-stat">
                <span style={{ color: i === 0 ? '#ffd700' : i === 1 ? '#c0c0c0' : i === 2 ? '#cd7f32' : 'var(--text-muted)', fontWeight: 700 }}>
                  #{bot.placement}
                </span>
                <span className="stat-label">{bot.id.substring(0, 12)}</span>
                <span className="stat-value">{bot.kills}K {bot.damage_dealt}D</span>
              </div>
            ))}
          </div>
        )}

        {/* Previous submissions */}
        {myBots.length > 0 && (
          <div style={{
            padding: '10px 20px', background: 'var(--bg-primary)',
            borderTop: '1px solid var(--border-color)', fontSize: '0.8rem'
          }}>
            <span style={{ color: 'var(--text-muted)', fontFamily: 'Orbitron', fontSize: '0.7rem' }}>
              YOUR SUBMISSIONS:
            </span>
            {myBots.slice(0, 3).map(b => (
              <span key={b.id} style={{ marginLeft: '12px', color: 'var(--accent-secondary)' }}>
                {b.bot_name}
                {b.is_active && <span className="badge badge-active" style={{ marginLeft: '4px' }}>ACTIVE</span>}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Submit Modal */}
      {showSubmitModal && (
        <div className="modal-overlay" onClick={() => setShowSubmitModal(false)}>
          <div className="card modal" onClick={e => e.stopPropagation()}>
            <h2>Submit Your Bot</h2>
            <p className="modal-subtitle">
              Your bot will be saved for the competition. Only your latest submission is active.
            </p>
            <div className="input-group">
              <label>Bot Name</label>
              <input type="text" value={botName} onChange={e => setBotName(e.target.value)}
                placeholder="e.g. DeathMachine3000" autoFocus />
            </div>
            <div className="modal-actions">
              <button className="btn btn-secondary" onClick={() => setShowSubmitModal(false)}>
                Cancel
              </button>
              <button className="btn btn-success" onClick={handleSubmit} disabled={submitting}>
                {submitting ? 'Submitting...' : '🚀 Submit Bot'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
