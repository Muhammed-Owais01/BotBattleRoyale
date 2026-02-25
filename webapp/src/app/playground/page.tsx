'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import dynamic from 'next/dynamic';
import {
  Play, Upload, Trash2, ChevronDown, ChevronUp, FileCode,
  Loader2, Bot, RefreshCw, Code2, Eye,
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
      .catch(() => {});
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
    } catch {}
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
    } catch {}
  };

  if (authLoading || !user) {
    return (
      <div className="min-h-[calc(100vh-64px)] flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-purple-400" />
      </div>
    );
  }


  return (
    <div className="max-w-[1800px] mx-auto px-4 py-4">
      {/* Top Toolbar */}
      <div className="flex items-center gap-3 flex-wrap mb-4">
        <div className="flex items-center gap-2">
          <Bot className="w-5 h-5 text-purple-400" />
          <input
            value={botName}
            onChange={e => setBotName(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))}
            className="input-field !py-2 !px-3 text-sm max-w-[200px] font-mono"
            placeholder="bot_name"
          />
        </div>
        <div className="flex gap-2 items-center">
          <button onClick={() => setShowEditor(!showEditor)}
            className={`!px-3 !py-2 text-sm flex items-center gap-2 rounded-lg border transition-all ${
              showEditor
                ? 'bg-purple-500/10 border-purple-500/30 text-purple-300'
                : 'bg-white/5 border-[var(--border-color)] text-slate-400 hover:text-white hover:bg-white/10'
            }`}>
            {showEditor ? <Eye className="w-4 h-4" /> : <Code2 className="w-4 h-4" />}
            {showEditor ? 'Hide Editor' : 'Show Editor'}
          </button>
          <button onClick={runGame} disabled={running}
            className="btn-primary !px-4 !py-2 text-sm flex items-center gap-2 disabled:opacity-50">
            {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            {running ? 'Running...' : 'Run'}
          </button>
          <button onClick={submitBot} disabled={submitting}
            className="btn-secondary !px-4 !py-2 text-sm flex items-center gap-2 disabled:opacity-50">
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            Submit
          </button>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <button onClick={() => setShowBots(!showBots)}
            className="flex items-center gap-1.5 text-sm text-slate-400 hover:text-white transition-colors">
            <FileCode className="w-4 h-4 text-cyan-400" />
            <span>My Bots ({bots.length})</span>
            {showBots ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        </div>
      </div>

      {/* Submissions Dropdown */}
      {showBots && (
        <div className="card !p-0 overflow-hidden mb-4">
          <div className="px-4 py-3 space-y-2">
            {bots.length === 0 ? (
              <p className="text-slate-500 text-sm py-2">No submissions yet</p>
            ) : bots.map(bot => (
              <div key={bot.id} className="flex items-center justify-between py-2 px-3 rounded-lg bg-[var(--bg-primary)]">
                <div>
                  <span className="text-sm font-mono text-slate-300">{bot.bot_name}</span>
                  {bot.is_active && (
                    <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-green-500/20 text-green-400">ACTIVE</span>
                  )}
                  <span className="text-xs text-slate-600 ml-2">
                    {new Date(bot.submitted_at).toLocaleDateString()}
                  </span>
                </div>
                <button onClick={() => deleteBot(bot.id)}
                  className="text-slate-600 hover:text-red-400 transition-colors">
                  <Trash2 className="w-4 h-4" />
                </button>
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
        <div className="flex-1 flex flex-col gap-3 min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold gradient-text flex items-center gap-2" style={{ fontFamily: 'var(--font-orbitron)' }}>
              <RefreshCw className="w-5 h-5" /> Battle Arena
            </h2>
            {gameResult && (
              <span className="text-xs text-slate-500 ml-auto">
                {gameResult.total_turns} turns &bull; {gameResult.results.length} bots
              </span>
            )}
          </div>

          <div className="rounded-xl overflow-hidden border border-[var(--border-color)] bg-[#050510]"
            style={{ height: 'calc(100vh - 200px)', minHeight: '500px', maxHeight: '800px' }}>
            {gameResult ? (
              <GameRenderer frames={gameResult.frames} results={gameResult.results} />
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-slate-600 gap-4">
                <Play className="w-16 h-16 opacity-30" />
                <p className="text-sm">Click <strong className="text-purple-400">Run</strong> to start a battle</p>
                <p className="text-xs text-slate-700">Press <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-slate-500 text-[10px]">F</kbd> during playback to go fullscreen</p>
              </div>
            )}
          </div>

          {/* Results Table */}
          {gameResult && gameResult.results.length > 0 && (
            <div className="card !p-0 overflow-hidden">
              <div className="px-4 py-3 border-b border-[var(--border-color)]">
                <h3 className="text-sm font-semibold text-slate-300">Results</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs text-slate-500 border-b border-[var(--border-color)]">
                      <th className="text-left px-4 py-2">#</th>
                      <th className="text-left px-4 py-2">Bot</th>
                      <th className="text-right px-4 py-2">Kills</th>
                      <th className="text-right px-4 py-2">Damage</th>
                      <th className="text-right px-4 py-2">Survived</th>
                    </tr>
                  </thead>
                  <tbody>
                    {gameResult.results
                      .sort((a: any, b: any) => a.placement - b.placement)
                      .map((r: any, i: number) => (
                        <tr key={r.id} className="border-b border-[var(--border-color)] last:border-0 hover:bg-white/5">
                          <td className="px-4 py-2">
                            <span className={`font-bold ${i === 0 ? 'text-yellow-400' : i === 1 ? 'text-slate-300' : i === 2 ? 'text-orange-400' : 'text-slate-500'}`}>
                              {r.placement}
                            </span>
                          </td>
                          <td className="px-4 py-2 font-mono text-slate-300">
                            <span className="inline-block w-3 h-3 rounded-sm mr-2"
                              style={{ backgroundColor: `rgb(${r.color?.join(',') || '200,200,200'})` }} />
                            {r.id}
                          </td>
                          <td className="text-right px-4 py-2 text-red-400">{r.kills}</td>
                          <td className="text-right px-4 py-2 text-orange-400">{r.damage_dealt}</td>
                          <td className="text-right px-4 py-2 text-cyan-400">{r.survived_turns}</td>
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
