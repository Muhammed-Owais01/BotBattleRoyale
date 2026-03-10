'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import dynamic from 'next/dynamic';
import {
  Play, Upload, Trash2, ChevronDown, ChevronUp, FileCode,
  Bot, RefreshCw, Code2, Eye, Trophy,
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
        <div className="flex flex-col items-center gap-4 p-8">
          <div className="font-pixel text-sw-cyan text-sm animate-pulse">Loading...</div>
          <div className="w-64 h-4 bg-sw-deep border border-sw-border overflow-hidden">
            <div
              className="h-full bg-sw-cyan"
              style={{ animation: 'swLoad 1.5s steps(8) infinite', width: '60%' }}
            />
          </div>
          <div className="font-mono text-sw-textMuted text-sm">
            Tip: The strongest bots always check their surroundings first.
          </div>
        </div>
      </div>
    );
  }


  return (
    <div className="max-w-[1800px] mx-auto px-6 py-6 font-mono">
      {/* Top Toolbar */}
      <div className="flex items-center gap-4 flex-wrap mb-6 sw-card px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="bg-sw-deep border border-sw-border p-2">
            <Bot className="w-5 h-5 text-sw-cyan" />
          </div>
          <input
            value={botName}
            onChange={e => setBotName(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))}
            className="sw-input text-sm px-4 py-2 max-w-[220px]"
            placeholder="bot_name"
          />
        </div>

        <div className="h-8 w-[1px] bg-sw-border mx-2" />

        <div className="flex gap-3 items-center">
          <button onClick={() => setShowEditor(!showEditor)}
            className={`sw-btn !text-xs ${showEditor ? 'sw-btn-gold' : ''}`}>
            {showEditor ? <Eye className="w-4 h-4 inline mr-1" /> : <Code2 className="w-4 h-4 inline mr-1" />}
            {showEditor ? 'Hide Workspace' : 'Show Workspace'}
          </button>

          <button onClick={runGame} disabled={running}
            className="sw-btn sw-btn-gold !text-xs disabled:opacity-50">
            {running ? <RefreshCw className="w-4 h-4 animate-spin inline mr-1" /> : <Play className="w-4 h-4 inline mr-1" />}
            {running ? 'Simulating...' : 'Simulate Battle'}
          </button>

          <button onClick={submitBot} disabled={submitting}
            className="sw-btn sw-btn-purple !text-xs disabled:opacity-50">
            {submitting ? <RefreshCw className="w-4 h-4 animate-spin inline mr-1" /> : <Upload className="w-4 h-4 inline mr-1" />}
            Deploy to Arena
          </button>
        </div>

        <div className="ml-auto flex items-center gap-4">
          <button onClick={() => setShowBots(!showBots)}
            className="flex items-center gap-2 font-pixel text-xs text-sw-textPrimary border border-sw-border bg-sw-deep px-4 py-2 hover:shadow-sw-glow transition-all">
            <FileCode className="w-4 h-4 text-sw-cyan" />
            <span>My Vault ({bots.length})</span>
            {showBots ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Submissions Dropdown */}
      {showBots && (
        <div className="sw-card overflow-hidden mb-6 animate-slide-up">
          <div className="bg-sw-deep font-pixel text-xs text-sw-cyan px-3 py-2 border-b border-sw-cyan/30">
            Deployed Bot Artifacts
          </div>
          <div className="px-4 py-4 space-y-3">
            {bots.length === 0 ? (
              <p className="font-mono text-sw-textMuted text-sm py-4 text-center">No bot artifacts found in vault.</p>
            ) : bots.map(bot => (
              <div key={bot.id} className="flex items-center justify-between py-3 px-4 bg-sw-navy border border-sw-border hover:shadow-sw-glow transition-all">
                <div className="flex items-center gap-4">
                  <div className="w-2 h-2 bg-sw-cyan" />
                  <span className="font-mono text-sm text-sw-textPrimary">{bot.bot_name}</span>
                  {bot.is_active && (
                    <span className="font-pixel text-xs px-2 py-0.5 bg-sw-deep border border-sw-cyan/30 text-sw-cyan">LIVE</span>
                  )}
                </div>
                <div className="flex items-center gap-4">
                  <span className="font-mono text-xs text-sw-textMuted">
                    {new Date(bot.submitted_at).toLocaleDateString()}
                  </span>
                  <button onClick={() => deleteBot(bot.id)}
                    className="sw-btn sw-btn-red !py-1 !px-2 !text-xs">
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
            <div className="flex-1 min-h-[300px] bg-sw-deep border border-sw-border overflow-hidden"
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
          <div className="sw-card shadow-sw-raised overflow-hidden">
            <div className="bg-sw-deep border-b border-sw-cyan/30 px-3 py-1">
              <span className="font-pixel text-xs text-sw-cyan">Battle Arena</span>
            </div>
            <div className="flex items-center gap-4 px-4 py-2">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 bg-sw-red animate-pulse" />
                <h2 className="font-pixel text-xs text-sw-textPrimary tracking-widest">
                  Live Battle Feed
                </h2>
              </div>
              {gameResult && (
                <div className="ml-auto flex items-center gap-3">
                  <span className="font-pixel text-xs bg-sw-deep border border-sw-border px-2 py-1 text-sw-textMuted">
                    TURNS: {gameResult.total_turns}
                  </span>
                  <span className="font-pixel text-xs bg-sw-deep border border-sw-border px-2 py-1 text-sw-textMuted">
                    ENTITIES: {gameResult.results.length}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="sw-card shadow-sw-raised relative group"
            style={{ height: '700px', maxHeight: 'calc(100vh - 250px)' }}>
            {gameResult ? (
              <GameRenderer frames={gameResult.frames} results={gameResult.results} />
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-sw-textMuted gap-6">
                <div className="bg-sw-navy border border-sw-border p-8 animate-float">
                  <Play className="w-16 h-16 opacity-20" />
                </div>
                <div className="text-center">
                  <p className="font-pixel text-sm text-sw-cyan mb-2">Architect. Code. Dominate.</p>
                  <p className="font-mono text-sm text-sw-textMuted">Initialize a simulation to begin combat analysis.</p>
                </div>
                <div className="flex gap-4 mt-4">
                  <div className="flex items-center gap-2 font-pixel text-xs text-sw-textMuted">
                    <kbd className="px-1.5 py-0.5 bg-sw-navy border border-sw-border text-sw-textPrimary">F</kbd> FULLSCREEN
                  </div>
                  <div className="flex items-center gap-2 font-pixel text-xs text-sw-textMuted">
                    <kbd className="px-1.5 py-0.5 bg-sw-navy border border-sw-border text-sw-textPrimary">SPACE</kbd> PLAY/PAUSE
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Results Table */}
          {gameResult && gameResult.results.length > 0 && (
            <div className="sw-card overflow-hidden">
              <div className="bg-sw-deep font-pixel text-xs text-sw-cyan px-3 py-2 border-b border-sw-cyan/30 flex items-center justify-between">
                <span>Simulation Rankings</span>
                <Trophy className="w-4 h-4 text-sw-gold" />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-sw-deep font-pixel text-xs text-sw-cyan border-b border-sw-cyan/30">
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
                        <tr key={r.id} className={`font-mono text-sw-textPrimary hover:bg-sw-cyan/5 transition-colors ${i % 2 === 0 ? 'bg-sw-panel' : 'bg-sw-navy'}`}>
                          <td className="px-6 py-4">
                            <span className={`text-lg font-pixel ${i === 0 ? 'text-sw-gold' :
                              i === 1 ? 'text-sw-textMuted' :
                                i === 2 ? 'text-sw-purple' :
                                  'text-sw-muted'
                              }`}>
                              {r.placement.toString().padStart(2, '0')}
                            </span>
                          </td>
                          <td className="px-6 py-4 font-mono text-sm text-sw-textPrimary">
                            <div className="flex items-center gap-3">
                              <span className="w-3 h-3"
                                style={{ backgroundColor: `rgb(${r.color?.join(',') || '200,200,200'})` }} />
                              {r.id}
                            </div>
                          </td>
                          <td className="text-right px-6 py-4 text-sw-red font-bold">{r.kills}</td>
                          <td className="text-right px-6 py-4 text-sw-goldDark">{r.damage_dealt}</td>
                          <td className="text-right px-6 py-4 text-sw-purple font-mono">{r.survived_turns}T</td>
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
