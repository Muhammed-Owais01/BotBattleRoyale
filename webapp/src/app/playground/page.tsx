'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import dynamic from 'next/dynamic';
import {
  Play, Upload, Trash2, ChevronDown, ChevronUp, FileCode,
  Loader2, Bot, RefreshCw, Code2, Eye, Trophy, Map,
} from 'lucide-react';
import toast from 'react-hot-toast';

const MonacoEditor = dynamic(() => import('@monaco-editor/react'), { ssr: false });
const GameRenderer = dynamic(() => import('@/components/GameRenderer'), { ssr: false });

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
}

interface WaitingMapResult {
  frames: any[];
  botSummaries: any[];
  total_turns: number;
  zone: any;
}

export default function PlaygroundPage() {
  const { user, token, loading: authLoading } = useAuth();
  const router = useRouter();
  const [code, setCode] = useState('');
  const [botName, setBotName] = useState('my_bot');
  const [bots, setBots] = useState<BotSubmission[]>([]);
  const [gameResult, setGameResult] = useState<GameResult | null>(null);
  const [running, setRunning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showBots, setShowBots] = useState(false);
  const [editorLoaded, setEditorLoaded] = useState(false);
  const [showEditor, setShowEditor] = useState(true);
  const [waitingResult, setWaitingResult] = useState<WaitingMapResult | null>(null);
  const [runningWaiting, setRunningWaiting] = useState(false);
  const [activeView, setActiveView] = useState<'battle' | 'waiting'>('battle');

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
    if (!authLoading && !user) router.push('/login');
  }, [user, authLoading, router]);

  const runGame = async () => {
    if (!token || running) return;
    setRunning(true);
    setGameResult(null);
    try {
      const res = await fetch('/api/playground/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ code, bot_name: botName }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to run');
      setGameResult(data);
      toast.success(`Game finished in ${data.total_turns} turns!`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to run game');
    } finally {
      setRunning(false);
    }
  };

  const runWaitingMap = async () => {
    if (!token || runningWaiting) return;
    setRunningWaiting(true);
    setWaitingResult(null);
    setActiveView('waiting');
    try {
      const res = await fetch('/api/playground/waiting-map', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ code, bot_name: botName }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to run');
      setWaitingResult(data);
      toast.success(`Waiting phase finished — ${data.total_turns} turns!`);
    } catch (err: any) {
      toast.error(err.message || 'Waiting map failed');
    } finally {
      setRunningWaiting(false);
    }
  };

  const submitBot = async () => {
    if (!token || submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/bots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ code, bot_name: botName }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Submission failed');
      toast.success('Bot submitted for competition!');
      fetchBots();
    } catch (err: any) {
      toast.error(err.message || 'Submission failed');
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
        <Loader2 className="w-8 h-8 animate-spin text-purple-400" />
      </div>
    );
  }


  return (
    <div className="max-w-[1800px] mx-auto px-6 py-6 font-[var(--font-inter)]">
      {/* Top Toolbar */}
      <div className="flex items-center gap-4 flex-wrap mb-6 glass px-4 py-3 rounded-2xl border border-white/5">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-purple-500/10 border border-purple-500/20">
            <Bot className="w-5 h-5 text-purple-400" />
          </div>
          <input
            value={botName}
            onChange={e => setBotName(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))}
            className="input-field !py-2 !px-4 text-sm max-w-[220px] font-[var(--font-jetbrains)]"
            placeholder="bot_name"
          />
        </div>

        <div className="h-8 w-[1px] bg-white/5 mx-2" />

        <div className="flex gap-3 items-center">
          <button onClick={() => setShowEditor(!showEditor)}
            className={`btn-secondary !px-4 !py-2 text-sm ${showEditor ? 'border-purple-500/50 bg-purple-500/5 text-purple-300' : ''}`}>
            {showEditor ? <Eye className="w-4 h-4" /> : <Code2 className="w-4 h-4" />}
            {showEditor ? 'Hide Workspace' : 'Show Workspace'}
          </button>

          <button onClick={runGame} disabled={running || runningWaiting}
            className="btn-primary !px-5 !py-2 text-sm disabled:opacity-50">
            {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            {running ? 'Simulating...' : 'Simulate Battle'}
          </button>

          <button onClick={runWaitingMap} disabled={running || runningWaiting}
            className="btn-secondary !px-5 !py-2 text-sm disabled:opacity-50 border-amber-500/30 text-amber-400 hover:bg-amber-500/10">
            {runningWaiting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Map className="w-4 h-4" />}
            {runningWaiting ? 'Generating...' : 'Waiting Map'}
          </button>

          <button onClick={submitBot} disabled={submitting}
            className="btn-secondary !px-5 !py-2 text-sm disabled:opacity-50 border-cyan-500/30 text-cyan-400 hover:bg-cyan-500/10">
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            Deploy to Arena
          </button>
        </div>

        <div className="ml-auto flex items-center gap-4">
          <button onClick={() => setShowBots(!showBots)}
            className="flex items-center gap-2 text-sm text-slate-400 hover:text-white transition-all bg-white/5 px-4 py-2 rounded-xl border border-white/5">
            <FileCode className="w-4 h-4 text-cyan-400" />
            <span className="font-semibold">My Vault ({bots.length})</span>
            {showBots ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Submissions Dropdown */}
      {showBots && (
        <div className="card !p-0 overflow-hidden mb-6 animate-slide-up border-cyan-500/10">
          <div className="bg-cyan-500/5 px-6 py-2 border-b border-white/5">
            <span className="text-[10px] font-bold uppercase tracking-widest text-cyan-400">Deployed Bot Artifacts</span>
          </div>
          <div className="px-4 py-4 space-y-3">
            {bots.length === 0 ? (
              <p className="text-slate-500 text-sm py-4 text-center">No bot artifacts found in vault.</p>
            ) : bots.map(bot => (
              <div key={bot.id} className="flex items-center justify-between py-3 px-4 rounded-xl bg-white/[0.03] border border-white/5 hover:border-white/10 transition-all">
                <div className="flex items-center gap-4">
                  <div className="w-2 h-2 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.5)]" />
                  <span className="text-sm font-[var(--font-jetbrains)] text-slate-200">{bot.bot_name}</span>
                  {bot.is_active && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-green-500/10 border border-green-500/20 text-green-400 font-bold tracking-tighter">LIVE</span>
                  )}
                </div>
                <div className="flex items-center gap-4">
                  <span className="text-xs text-slate-500">
                    {new Date(bot.submitted_at).toLocaleDateString()}
                  </span>
                  <button onClick={() => deleteBot(bot.id)}
                    className="p-2 text-slate-500 hover:text-red-400 transition-colors rounded-lg hover:bg-red-400/10">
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
            <div className="flex-1 min-h-[300px] rounded-xl overflow-hidden border border-[var(--border-color)]"
              style={{ height: 'calc(100vh - 180px)', maxHeight: '750px' }}>
              <MonacoEditor
                height="100%"
                defaultLanguage="javascript"
                value={code}
                onChange={v => setCode(v || '')}
                theme="vs-dark"
                onMount={() => setEditorLoaded(true)}
                options={{
                  fontSize: 14,
                  fontFamily: 'var(--font-jetbrains), JetBrains Mono, monospace',
                  minimap: { enabled: false },
                  padding: { top: 16 },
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
          {/* View toggle + info bar */}
          <div className="flex items-center gap-4 bg-white/[0.02] px-4 py-2 rounded-xl border border-white/5">
            <div className="flex items-center gap-2">
              {gameResult && waitingResult ? (
                <div className="flex gap-1">
                  <button
                    onClick={() => setActiveView('battle')}
                    className={`text-[10px] uppercase tracking-widest px-3 py-1 rounded-lg font-bold transition-all ${
                      activeView === 'battle'
                        ? 'bg-red-500/20 text-red-400 border border-red-500/30'
                        : 'text-slate-500 hover:text-slate-300 border border-transparent'
                    }`}
                  >Battle</button>
                  <button
                    onClick={() => setActiveView('waiting')}
                    className={`text-[10px] uppercase tracking-widest px-3 py-1 rounded-lg font-bold transition-all ${
                      activeView === 'waiting'
                        ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                        : 'text-slate-500 hover:text-slate-300 border border-transparent'
                    }`}
                  >Waiting Map</button>
                </div>
              ) : (
                <>
                  <div className={`w-2 h-2 rounded-full animate-pulse ${activeView === 'waiting' ? 'bg-amber-500' : 'bg-red-500'}`} />
                  <h2 className="text-sm font-bold uppercase tracking-widest text-slate-300" style={{ fontFamily: 'var(--font-orbitron)' }}>
                    {activeView === 'waiting' ? 'Waiting Map' : 'Live Battle Feed'}
                  </h2>
                </>
              )}
            </div>
            {activeView === 'battle' && gameResult && (
              <div className="ml-auto flex items-center gap-3">
                <span className="text-[10px] bg-white/5 px-2 py-1 rounded font-mono text-slate-500">
                  TURNS: {gameResult.total_turns}
                </span>
                <span className="text-[10px] bg-white/5 px-2 py-1 rounded font-mono text-slate-500">
                  ENTITIES: {gameResult.results.length}
                </span>
              </div>
            )}
            {activeView === 'waiting' && waitingResult && (
              <div className="ml-auto flex items-center gap-3">
                <span className="text-[10px] bg-amber-500/10 px-2 py-1 rounded font-mono text-amber-400/70">
                  PHASE: COLLECTION
                </span>
                <span className="text-[10px] bg-white/5 px-2 py-1 rounded font-mono text-slate-500">
                  TURNS: {waitingResult.total_turns}
                </span>
              </div>
            )}
          </div>

          <div className="game-canvas-container bg-[#02020a] relative group"
            style={{ height: '700px', maxHeight: 'calc(100vh - 250px)' }}>
            {activeView === 'battle' && gameResult ? (
              <GameRenderer frames={gameResult.frames} results={gameResult.results} />
            ) : activeView === 'waiting' && waitingResult ? (
              <GameRenderer frames={waitingResult.frames} results={[]} mode="waiting" />
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-slate-600 gap-6">
                <div className="p-8 rounded-full bg-white/[0.02] border border-white/5 animate-float">
                  <Play className="w-16 h-16 opacity-20" />
                </div>
                <div className="text-center">
                  <p className="text-lg font-[var(--font-orbitron)] text-slate-400 mb-2">Architect. Code. Dominate.</p>
                  <p className="text-sm text-slate-600">Initialize a simulation to begin combat analysis.</p>
                </div>
                <div className="flex gap-4 mt-4">
                  <div className="flex items-center gap-2 text-[10px] uppercase tracking-tighter text-slate-500">
                    <kbd className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10">F</kbd> FULLSCREEN
                  </div>
                  <div className="flex items-center gap-2 text-[10px] uppercase tracking-tighter text-slate-500">
                    <kbd className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10">SPACE</kbd> PLAY/PAUSE
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Results Table */}
          {activeView === 'battle' && gameResult && gameResult.results.length > 0 && (
            <div className="card !p-0 overflow-hidden border-white/5">
              <div className="px-6 py-4 border-b border-white/5 bg-white/[0.02] flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-widest text-slate-400">Simulation Rankings</h3>
                <Trophy className="w-4 h-4 text-yellow-500/50" />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-[10px] uppercase tracking-widest text-slate-500 border-b border-white/5 bg-white/[0.01]">
                      <th className="text-left px-6 py-3">Rank</th>
                      <th className="text-left px-6 py-3">Combatant</th>
                      <th className="text-right px-6 py-3">Kills</th>
                      <th className="text-right px-6 py-3">Damage</th>
                      <th className="text-right px-6 py-3">Endurance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {gameResult.results
                      .sort((a: any, b: any) => a.placement - b.placement)
                      .map((r: any, i: number) => (
                        <tr key={r.id} className="group hover:bg-white/[0.03] transition-colors">
                          <td className="px-6 py-4">
                            <span className={`text-lg font-[var(--font-orbitron)] ${i === 0 ? 'text-yellow-400' :
                              i === 1 ? 'text-slate-300' :
                                i === 2 ? 'text-orange-400' :
                                  'text-slate-600'
                              }`}>
                              {r.placement.toString().padStart(2, '0')}
                            </span>
                          </td>
                          <td className="px-6 py-4 font-[var(--font-jetbrains)] text-sm text-slate-300">
                            <div className="flex items-center gap-3">
                              <span className="w-3 h-3 rounded-full shadow-[0_0_8px_rgba(255,255,255,0.2)]"
                                style={{ backgroundColor: `rgb(${r.color?.join(',') || '200,200,200'})` }} />
                              {r.id}
                            </div>
                          </td>
                          <td className="text-right px-6 py-4 text-red-400 font-bold">{r.kills}</td>
                          <td className="text-right px-6 py-4 text-orange-400/80">{r.damage_dealt}</td>
                          <td className="text-right px-6 py-4 text-cyan-400/80 font-mono">{r.survived_turns}T</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Waiting Map Summary */}
          {activeView === 'waiting' && waitingResult && waitingResult.botSummaries.length > 0 && (
            <div className="card !p-0 overflow-hidden border-white/5">
              <div className="px-6 py-4 border-b border-white/5 bg-amber-500/[0.03] flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-widest text-amber-400">Resource Collection Summary</h3>
                <Map className="w-4 h-4 text-amber-500/50" />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-[10px] uppercase tracking-widest text-slate-500 border-b border-white/5 bg-white/[0.01]">
                      <th className="text-left px-6 py-3">Bot</th>
                      <th className="text-right px-6 py-3">HP</th>
                      <th className="text-right px-6 py-3">Items</th>
                      <th className="text-right px-6 py-3">XP</th>
                      <th className="text-right px-6 py-3">Buffs</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {waitingResult.botSummaries
                      .sort((a: any, b: any) => b.items_collected - a.items_collected)
                      .map((s: any, i: number) => (
                        <tr key={s.id} className="group hover:bg-white/[0.03] transition-colors">
                          <td className="px-6 py-4 font-[var(--font-jetbrains)] text-sm text-slate-300">
                            <div className="flex items-center gap-3">
                              <span className={`text-sm font-[var(--font-orbitron)] w-6 ${
                                i === 0 ? 'text-yellow-400' : 'text-slate-600'
                              }`}>{i + 1}</span>
                              <span className="w-3 h-3 rounded-full shadow-[0_0_8px_rgba(255,255,255,0.2)]"
                                style={{ backgroundColor: `rgb(${s.color?.join(',') || '200,200,200'})` }} />
                              {s.id}
                            </div>
                          </td>
                          <td className="text-right px-6 py-4 text-emerald-400 font-mono">{s.health}</td>
                          <td className="text-right px-6 py-4 text-cyan-400 font-bold">{s.items_collected}</td>
                          <td className="text-right px-6 py-4 text-amber-400/80 font-mono">{s.xp}</td>
                          <td className="text-right px-6 py-4">
                            <div className="flex gap-1 justify-end flex-wrap">
                              {Object.entries(s.collectedBuffs || {}).map(([k, v]) => (
                                v ? <span key={k} className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-slate-400">
                                  {k}:{String(v)}
                                </span> : null
                              ))}
                              {Object.keys(s.collectedBuffs || {}).length === 0 && (
                                <span className="text-slate-600 text-[10px]">—</span>
                              )}
                            </div>
                          </td>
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
