'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/components/AuthProvider';
import dynamic from 'next/dynamic';
import {
  Play, Upload, Trash2, ChevronDown, ChevronUp, FileCode,
  Bot, RefreshCw, Code2, Eye, Trophy, AlertTriangle, Palette, Lock,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { getBotSpritePath, updateBotSpriteRegistry } from '@/lib/botSprite';

const MonacoEditor = dynamic(() => import('@monaco-editor/react'), { ssr: false });
const GameRenderer = dynamic(() => import('@/components/GameRenderer'), { ssr: false });
const SkillTreeTray = dynamic(() => import('@/components/SkillTreeTray'), { ssr: false });

type ArenaTheme = 'moss_block' | 'end_stone';

const THEME_LABELS: Record<ArenaTheme, string> = {
  moss_block: 'Moss',
  end_stone: 'End Stone',
};

interface BotSubmission {
  id: string;
  bot_name: string;
  is_active: boolean;
  submitted_at: string;
}

interface GameResult {
  frames: any[];
  results: any[];
  total_turns: number;
  round_number?: number;
  botErrors?: { bot: string; turn: number; message: string }[];
}

export default function PlaygroundPage() {
  const { user, token, loading: authLoading } = useAuth();
  const [code, setCode] = useState('');
  const [botName, setBotName] = useState('my_bot');
  const [bots, setBots] = useState<BotSubmission[]>([]);
  const [gameResult, setGameResult] = useState<GameResult | null>(null);
  const [running, setRunning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showBots, setShowBots] = useState(false);
  const [editorLoaded, setEditorLoaded] = useState(false);
  const [showEditor, setShowEditor] = useState(true);
  const [codeError, setCodeError] = useState<{ message: string; type?: string } | null>(null);
  const [arenaTheme, setArenaTheme] = useState<ArenaTheme>('moss_block');
  const [submissionsLocked, setSubmissionsLocked] = useState(false);
  const [currentFrameIndex, setCurrentFrameIndex] = useState(0);
  const [practiceRound, setPracticeRound] = useState<1 | 2 | 3>(1);

  // Poll competition status for submission lock
  useEffect(() => {
    const checkLock = async () => {
      try {
        const res = await fetch('/api/competition/status');
        if (res.ok) {
          const data = await res.json();
          setSubmissionsLocked(data.active && data.submissions_locked);
          if (data?.round_number >= 1 && data?.round_number <= 3) {
            setPracticeRound(data.round_number as 1 | 2 | 3);
          }
        }
      } catch { /* ignore */ }
    };
    checkLock();
    const interval = setInterval(checkLock, 3000);
    return () => clearInterval(interval);
  }, []);

  // Load bot template
  useEffect(() => {
    fetch('/api/template')
      .then(r => r.json())
      .then(d => { if (d.template && !code) setCode(d.template); })
      .catch(() => { });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchBots = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/bots', { headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) {
        const data = await res.json();
        setBots(data.bots ?? []);
      }
    } catch { }
  }, [token]);

  useEffect(() => { fetchBots(); }, [fetchBots]);

  useEffect(() => {
    if (user?.username && user?.selected_sprite) {
      updateBotSpriteRegistry({ [`${user.username}_bot`]: user.selected_sprite });
    }
  }, [user]);

  const runGame = async () => {
    if (running) return;
    setRunning(true);
    setGameResult(null);
    setCurrentFrameIndex(0);
    setCodeError(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch('/api/playground/run', {
        method: 'POST',
        headers,
        body: JSON.stringify({ code, bot_name: botName, round_number: practiceRound }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCodeError({ message: data.error || 'Failed to run', type: data.errorType });
        toast.error('Bot has errors — see details below the arena');
        return;
      }
      setGameResult(data);
      if (data.botErrors && data.botErrors.length > 0) {
        const userErrors = data.botErrors.filter((e: any) => e.bot.includes('_bot'));
        if (userErrors.length > 0) {
          toast('Your bot had runtime errors during the game — check warnings below', { icon: '⚠️' });
        }
      }
      toast.success(`Game finished in ${data.total_turns} turns!`);
    } catch (err: any) {
      setCodeError({ message: err.message || 'Failed to run game' });
      toast.error('Failed to run game');
    } finally {
      setRunning(false);
    }
  };

  const submitBot = async () => {
    if (!token || submitting) return;
    setSubmitting(true);
    setCodeError(null);
    try {
      const res = await fetch('/api/bots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ code, bot_name: botName }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCodeError({ message: data.error || 'Submission failed', type: 'submission' });
        toast.error('Bot validation failed — see details below');
        return;
      }
      toast.success('Bot submitted for competition!');
      fetchBots();
    } catch (err: any) {
      setCodeError({ message: err.message || 'Submission failed' });
      toast.error('Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  const deleteBot = async (id: string) => {
    if (!token) return;
    try {
      const res = await fetch(`/api/bots/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        toast.success('Bot deleted');
        fetchBots();
      }
    } catch { }
  };

  if (authLoading || !user) {
    return (
      <div className="min-h-[calc(100vh-64px)] flex items-center justify-center">
        <div className="flex flex-col items-center gap-4 p-8">
          <div className="font-pixel text-mc-grass text-sm animate-pulse">Loading...</div>
          <div className="w-64 h-4 bg-mc-black mc-block-border overflow-hidden">
            <div
              className="h-full bg-mc-grass"
              style={{ animation: 'mcLoad 1.5s steps(8) infinite', width: '60%' }}
            />
          </div>
          <div className="font-mono text-mc-textMuted text-sm">
            💡 Tip: The strongest bots always check their surroundings first.
          </div>
        </div>
      </div>
    );
  }

    /*
     Playground layout and live-data findings (pre-change audit):
     1) This page defines the overall playground layout and embeds the arena via <GameRenderer /> in the main viewer column.
     2) Arena sizing/position are controlled in two places:
       - Wrapper card here: fixed height 700px with maxHeight calc(100vh - 250px).
       - Renderer canvas styles in GameRenderer: objectFit contain; in fullscreen, objectPosition is left center.
     3) The right-of-arena UI currently lives inside GameRenderer as a single scoreboard/legend panel (not in this page).
     4) Available state/data in this page:
       - Active bots list for submissions (bots: BotSubmission[] with bot_name, is_active, submitted_at).
       - gameResult payload from /api/playground/run including frames[], results[], total_turns, optional botErrors.
       - currentFrameIndex tracked through GameRenderer onFrameChange callback.
       - No dedicated lifetime stats object is stored in this page state.
     5) Real-time updates are frame-driven: GameRenderer advances internal frameIndex during playback and calls onFrameChange.
       UI that reads currentFrame/frame events updates live without page refresh via React state updates.
    */


  return (
    <div className="max-w-[1800px] mx-auto px-6 py-6 font-mono">
      {/* Top Toolbar */}
      <div className="flex items-center gap-4 flex-wrap mb-6 bg-mc-stone mc-block-border px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="bg-mc-black mc-block-border p-2">
            <Bot className="w-5 h-5 text-mc-grass" />
          </div>
          <input
            value={botName}
            onChange={e => setBotName(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))}
            className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-sm px-4 py-2 max-w-[220px] focus:outline-none focus:shadow-mc-glow"
            placeholder="bot_name"
          />
        </div>

        <div className="h-8 w-[1px] bg-mc-border mx-2" />

        <div className="flex items-center gap-2">
          <label className="font-pixel text-xs text-mc-textMuted">Practice Round</label>
          <select
            value={practiceRound}
            onChange={(e) => setPracticeRound(Number(e.target.value) as 1 | 2 | 3)}
            className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-sm px-2 py-2 focus:outline-none"
          >
            <option value={1}>Round 1</option>
            <option value={2}>Round 2</option>
            <option value={3}>Round 3</option>
          </select>
        </div>

        <div className="flex gap-3 items-center">
          <button onClick={() => setShowEditor(!showEditor)}
            className={`mc-btn !text-xs ${showEditor ? 'mc-btn-gold' : ''}`}>
            {showEditor ? <Eye className="w-4 h-4 inline mr-1" /> : <Code2 className="w-4 h-4 inline mr-1" />}
            {showEditor ? 'Hide Workspace' : 'Show Workspace'}
          </button>

          <button onClick={runGame} disabled={running}
            className="mc-btn mc-btn-gold !text-xs disabled:opacity-50">
            {running ? <RefreshCw className="w-4 h-4 animate-spin inline mr-1" /> : <Play className="w-4 h-4 inline mr-1" />}
            {running ? 'Simulating...' : 'Simulate Battle'}
          </button>

          <button onClick={submitBot} disabled={submitting || submissionsLocked}
            className="mc-btn mc-btn-gold !text-xs disabled:opacity-50"
            title={submissionsLocked ? 'Submissions are locked for the current round' : undefined}>
            {submissionsLocked ? <Lock className="w-4 h-4 inline mr-1" /> : submitting ? <RefreshCw className="w-4 h-4 animate-spin inline mr-1" /> : <Upload className="w-4 h-4 inline mr-1" />}
            {submissionsLocked ? 'Locked' : 'Deploy to Arena'}
          </button>

          <button
            onClick={() => setArenaTheme(prev => prev === 'moss_block' ? 'end_stone' : 'moss_block')}
            className="mc-btn !text-xs"
          >
            <Palette className="w-4 h-4 inline mr-1" />
            Theme: {THEME_LABELS[arenaTheme]}
          </button>
        </div>

        <div className="ml-auto flex items-center gap-4">
          <button onClick={() => setShowBots(!showBots)}
            className="flex items-center gap-2 font-pixel text-xs text-mc-textPrimary mc-block-border bg-mc-black px-4 py-2 hover:shadow-mc-glow transition-all">
            <FileCode className="w-4 h-4 text-mc-grass" />
            <span>My Vault ({bots.length})</span>
            {showBots ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Submissions Dropdown */}
      {showBots && (
        <div className="bg-mc-cobble mc-block-border overflow-hidden mb-6 animate-slide-up">
          <div className="bg-mc-black font-pixel text-xs text-mc-grass px-3 py-2 border-b-2 border-mc-grass">
            Deployed Bot Artifacts
          </div>
          <div className="px-4 py-4 space-y-3">
            {bots.length === 0 ? (
              <p className="font-mono text-mc-textMuted text-sm py-4 text-center">No bot artifacts found in vault.</p>
            ) : bots.map(bot => (
              <div key={bot.id} className="flex items-center justify-between py-3 px-4 bg-mc-stone mc-block-border hover:shadow-mc-glow transition-all">
                <div className="flex items-center gap-4">
                  <img
                    src={getBotSpritePath(bot.bot_name ?? 'unknown')}
                    alt={bot.bot_name ?? 'unknown'}
                    width={28}
                    height={28}
                    style={{ imageRendering: 'pixelated' }}
                  />
                  <span className="font-mono text-sm text-mc-textPrimary">{bot.bot_name}</span>
                  {bot.is_active && (
                    <span className="font-pixel text-xs px-2 py-0.5 bg-mc-black mc-block-border text-mc-grass">LIVE</span>
                  )}
                </div>
                <div className="flex items-center gap-4">
                  <span className="font-mono text-xs text-mc-textMuted">
                    {new Date(bot.submitted_at).toLocaleDateString()}
                  </span>
                  <button onClick={() => deleteBot(bot.id)}
                    className="mc-btn mc-btn-red !py-1 !px-2 !text-xs">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}


      <div className="flex flex-col lg:flex-row gap-4">
        {/* Code Editor (collapsible side panel) */}
        {showEditor && (
          <div className="lg:w-[480px] xl:w-[540px] flex-shrink-0 flex flex-col gap-3">
            <div className="flex-1 min-h-[300px] bg-mc-black mc-block-border-inset overflow-hidden"
              style={{ height: 'calc(100vh - 180px)', maxHeight: '750px' }}>
              <MonacoEditor
                height="100%"
                defaultLanguage="javascript"
                value={code}
                onChange={v => setCode(v || '')}
                theme="vs-dark"
                onMount={() => setEditorLoaded(true)}
                options={{
                  fontFamily: '"VT323", "Courier New", monospace',
                  fontSize: 18,
                  fontLigatures: false,
                  lineHeight: 22,
                  padding: { top: 16 },
                  minimap: { enabled: false },
                  scrollBeyondLastLine: false,
                  automaticLayout: true,
                  tabSize: 2,
                  wordWrap: 'on',
                  lineNumbers: 'on',
                  glyphMargin: false,
                  folding: true,
                  bracketPairColorization: { enabled: true },
                  suggest: { showKeywords: true, showSnippets: true },
                }}
              />
            </div>
          </div>
        )}

        {/* Game Viewer */}
        <div className="flex-1 flex flex-col gap-4 min-w-0">
          {/* Battle Arena label bar */}
          <div className="mc-block-border shadow-mc-raised bg-mc-black overflow-hidden">
            <div className="bg-mc-black border-b-2 border-mc-grass px-3 py-1">
              <span className="font-pixel text-xs text-mc-grass">⚔ Battle Arena</span>
            </div>
            <div className="px-3 py-1 border-b border-mc-border bg-mc-stone/60">
              <span className="font-pixel text-[10px] text-mc-textMuted">
                Round {practiceRound} rules active. Live events are disabled in Playground.
              </span>
            </div>
            <div className="flex items-center gap-4 px-4 py-2">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 bg-mc-redstone animate-pulse" />
                <h2 className="font-pixel text-xs text-mc-textPrimary tracking-widest">
                  Live Battle Feed
                </h2>
              </div>
              {gameResult && (
                <div className="ml-auto flex items-center gap-3">
                  <span className="font-pixel text-xs bg-mc-stone mc-block-border px-2 py-1 text-mc-textMuted">
                    TURNS: {gameResult.total_turns}
                  </span>
                  <span className="font-pixel text-xs bg-mc-stone mc-block-border px-2 py-1 text-mc-textMuted">
                    ENTITIES: {gameResult.results.length}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="mc-block-border shadow-mc-raised bg-mc-black relative group"
            style={{ height: '700px', maxHeight: 'calc(100vh - 250px)' }}>
            {gameResult ? (
              <GameRenderer
                frames={gameResult.frames}
                results={gameResult.results}
                theme={arenaTheme}
                onFrameChange={setCurrentFrameIndex}
                highlightBotId={user ? `${user.username}_bot` : undefined}
              />
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-mc-textMuted gap-6">
                <div className="bg-mc-stone mc-block-border p-8 animate-float">
                  <Play className="w-16 h-16 opacity-20" />
                </div>
                <div className="text-center">
                  <p className="font-pixel text-sm text-mc-grass mb-2">Architect. Code. Dominate.</p>
                  <p className="font-mono text-sm text-mc-textMuted">Initialize a simulation to begin combat analysis.</p>
                </div>
                <div className="flex gap-4 mt-4">
                  <div className="flex items-center gap-2 font-pixel text-xs text-mc-textMuted">
                    <kbd className="px-1.5 py-0.5 bg-mc-stone mc-block-border text-mc-textPrimary">F</kbd> FULLSCREEN
                  </div>
                  <div className="flex items-center gap-2 font-pixel text-xs text-mc-textMuted">
                    <kbd className="px-1.5 py-0.5 bg-mc-stone mc-block-border text-mc-textPrimary">SPACE</kbd> PLAY/PAUSE
                  </div>
                </div>
              </div>
            )}
            {/* Skill Tree Tray — overlays on right edge */}
            <SkillTreeTray
              gameResult={gameResult}
              currentFrameIndex={currentFrameIndex}
              userBotId={user ? `${user.username}_bot` : undefined}
            />
          </div>

          {/* Error Panel */}
          {codeError && (
            <div className="bg-mc-black mc-block-border overflow-hidden border-l-4 border-red-500">
              <div className="bg-red-900/30 font-pixel text-xs text-red-400 px-3 py-2 border-b-2 border-red-500/50 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" />
                <span>Bot Error {codeError.type ? `(${codeError.type})` : ''}</span>
                <button onClick={() => setCodeError(null)} className="ml-auto text-red-400 hover:text-red-300 font-mono text-xs">✕</button>
              </div>
              <div className="px-4 py-3">
                <pre className="font-mono text-sm text-red-300 whitespace-pre-wrap break-words">{codeError.message}</pre>
              </div>
            </div>
          )}

          {/* In-Game Bot Warnings */}
          {gameResult?.botErrors && gameResult.botErrors.length > 0 && (() => {
            const userBotId = `${user?.username}_bot`;
            const userErrors = gameResult.botErrors!.filter(e => e.bot === userBotId);
            if (userErrors.length === 0) return null;
            const uniqueErrors = new Map<string, { message: string; turns: number[] }>();
            for (const err of userErrors) {
              const existing = uniqueErrors.get(err.message);
              if (existing) { existing.turns.push(err.turn); }
              else { uniqueErrors.set(err.message, { message: err.message, turns: [err.turn] }); }
            }
            return (
              <div className="bg-mc-black mc-block-border overflow-hidden border-l-4 border-yellow-500">
                <div className="bg-yellow-900/30 font-pixel text-xs text-yellow-400 px-3 py-2 border-b-2 border-yellow-500/50 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4" />
                  <span>Runtime Warnings ({userErrors.length} errors during game)</span>
                </div>
                <div className="px-4 py-3 space-y-2">
                  {[...uniqueErrors.entries()].map(([msg, data]) => (
                    <div key={msg} className="font-mono text-sm text-yellow-300">
                      <span className="text-yellow-500">Turn{data.turns.length > 1 ? 's' : ''} {data.turns.length > 5 ? `${data.turns.slice(0, 5).join(', ')}... (+${data.turns.length - 5} more)` : data.turns.join(', ')}:</span>{' '}
                      {msg}
                    </div>
                  ))}
                  <p className="font-mono text-xs text-yellow-500/70 mt-2">
                    Your bot defaulted to STAY on these turns. Fix the errors above to improve performance.
                  </p>
                </div>
              </div>
            );
          })()}

          {/* Results Table */}
          {gameResult && gameResult.results.length > 0 && (
            <div className="bg-mc-cobble mc-block-border overflow-hidden">
              <div className="bg-mc-black font-pixel text-xs text-mc-grass px-3 py-2 border-b-2 border-mc-grass flex items-center justify-between">
                <span>Simulation Rankings</span>
                <Trophy className="w-4 h-4 text-mc-gold" />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-mc-black font-pixel text-xs text-mc-gold border-b-4 border-mc-grass">
                      <th className="text-left px-6 py-3">Rank</th>
                      <th className="text-left px-6 py-3">Combatant</th>
                      <th className="text-right px-6 py-3">Kills</th>
                      <th className="text-right px-6 py-3">Damage</th>
                      <th className="text-right px-6 py-3">Endurance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {gameResult.results
                      .sort((a: any, b: any) => a.placement - b.placement)
                      .map((r: any, i: number) => (
                        <tr key={r.id} className={`font-mono text-mc-textPrimary hover:bg-mc-grass hover:bg-opacity-20 transition-colors ${i % 2 === 0 ? 'bg-mc-cobble' : 'bg-mc-stone'}`}>
                          <td className="px-6 py-4">
                            <span className={`text-lg font-pixel ${i === 0 ? 'text-mc-gold' :
                              i === 1 ? 'text-mc-textMuted' :
                                i === 2 ? 'text-mc-dirt' :
                                  'text-mc-cobbleLight'
                              }`}>
                              {r.placement.toString().padStart(2, '0')}
                            </span>
                          </td>
                          <td className="px-6 py-4 font-mono text-sm text-mc-textPrimary">
                            <div className="flex items-center gap-3">
                              <img
                                src={getBotSpritePath(r.id ?? 'unknown')}
                                alt={r.id ?? 'unknown'}
                                width={24}
                                height={24}
                                style={{ imageRendering: 'pixelated' }}
                              />
                              {r.id ?? 'unknown'}
                            </div>
                          </td>
                          <td className="text-right px-6 py-4 text-mc-redstone font-bold">{r.kills}</td>
                          <td className="text-right px-6 py-4 text-mc-goldDark">{r.damage_dealt}</td>
                          <td className="text-right px-6 py-4 text-mc-sky font-mono">{r.survived_turns}T</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>

  );
}
