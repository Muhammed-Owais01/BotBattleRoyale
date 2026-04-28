'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useAuth } from '@/components/AuthProvider';
import dynamic from 'next/dynamic';
import { getRealtimeSocket } from '@/lib/realtime-client';
import {
  Play, Upload,
  RefreshCw, Code2, Eye, Trophy, AlertTriangle, Palette, Lock,
  BookOpen,
} from 'lucide-react';
import { ROUND_DOCS } from '@/lib/round-docs';
import toast from 'react-hot-toast';
import { getBotSpritePath, updateBotSpriteRegistry } from '@/lib/botSprite';
import { useCompetitionStatus } from '@/components/CompetitionStatusProvider';

const MonacoEditor = dynamic(() => import('@monaco-editor/react'), { ssr: false });
const GameRenderer = dynamic(() => import('@/components/GameRenderer'), { ssr: false });
const SkillTreeTray = dynamic(() => import('@/components/SkillTreeTray'), { ssr: false });

type ArenaTheme = 'moss_block' | 'end_stone';

const THEME_LABELS: Record<ArenaTheme, string> = {
  moss_block: 'Moss',
  end_stone: 'End Stone',
};

const REPLAYER_BOX_STYLE = {
  height: '700px',
  maxHeight: 'calc(100vh - 250px)',
};

interface BotSubmission {
  id: string;
  bot_name: string;
  code?: string;
  is_active: boolean;
  submitted_at: string;
  tournament_id?: string | null;
  round_number?: number | null;
  submission_source?: 'user' | 'auto' | null;
}

interface GameResult {
  frames: any[];
  results: any[];
  total_turns: number;
  round_number?: number;
  map_mode?: 'battle' | 'spawn';
  botErrors?: { bot: string; turn: number; message: string }[];
}

type PlaygroundMapMode = 'battle' | 'spawn';

export default function PlaygroundPage() {
  const { user, token, loading: authLoading } = useAuth();
  const { status } = useCompetitionStatus();
  const [code, setCode] = useState('');
  const [bots, setBots] = useState<BotSubmission[]>([]);
  const [gameResult, setGameResult] = useState<GameResult | null>(null);
  const [running, setRunning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [editorLoaded, setEditorLoaded] = useState(false);
  const [showEditor, setShowEditor] = useState(true);
  const [codeError, setCodeError] = useState<{ message: string; type?: string } | null>(null);
  const [arenaTheme, setArenaTheme] = useState<ArenaTheme>('moss_block');
  const [submissionsLocked, setSubmissionsLocked] = useState(false);
  const [currentFrameIndex, setCurrentFrameIndex] = useState(0);
  const [practiceRound, setPracticeRound] = useState<1 | 2 | 3>(1);
  const [mapMode, setMapMode] = useState<PlaygroundMapMode>('battle');
  const [showDocs, setShowDocs] = useState(false);
  const [editorHeightPx, setEditorHeightPx] = useState<number | null>(null);
  const arenaTopSectionRef = useRef<HTMLDivElement | null>(null);
  const hasAutoLoadedRef = useRef(false);
  const tournamentActive = status?.active === true;
  const testingPhaseEnabled = status?.testing_phase_enabled === true;

  // React to shared competition status updates.
  useEffect(() => {
    if (!status) return;
    setSubmissionsLocked(Boolean(status.active && status.submissions_locked));
    if ((status.round_number ?? 0) >= 1 && (status.round_number ?? 0) <= 3) {
      setPracticeRound(status.round_number as 1 | 2 | 3);
    }
  }, [status]);

  // Load bot template only once when tournament starts
  useEffect(() => {
    if (tournamentActive && !code && !hasAutoLoadedRef.current) {
      hasAutoLoadedRef.current = true;
      const roundToLoad = status.round_number ?? practiceRound;
      fetch(`/api/template?round=${roundToLoad}`)
        .then(r => r.json())
        .then(d => { if (d.template) setCode(d.template); })
        .catch(() => { });
    } else if (!tournamentActive) {
      // Reset the flag when tournament ends so it can reload next time
      hasAutoLoadedRef.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tournamentActive, status?.round_number]);

  const fetchTemplate = async () => {
    if (!tournamentActive || !status?.round_number) {
      toast.error('Template fetch is available only during an active round');
      return;
    }

    const roundToFetch = status.round_number;
    if (confirm(`Fetch Round ${roundToFetch} template? Your current code will be replaced.`)) {
      try {
        const res = await fetch(`/api/template?round=${roundToFetch}`);
        if (res.ok) {
          const data = await res.json();
          if (data.template) {
            setCode(data.template);
            toast.success(`Round ${roundToFetch} template loaded`);
          }
        }
      } catch {
        toast.error('Failed to fetch template');
      }
    }
  };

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
      updateBotSpriteRegistry({
        [user.username]: user.selected_sprite,
        [`${user.username}_bot`]: user.selected_sprite,
      });
    }
  }, [user]);

  // Listen for tournament-start event to force reload all users
  useEffect(() => {
    if (!token) return;
    const socket = getRealtimeSocket(token);
    if (!socket) return;

    const handleCompetitionUpdate = (payload: any) => {
      if (payload?.data?.tournament_started) {
        // Force page reload when tournament starts
        window.location.reload();
      }
    };

    socket.on('competition:update', handleCompetitionUpdate);
    return () => {
      socket.off('competition:update', handleCompetitionUpdate);
    };
  }, [token]);

  useEffect(() => {
    const measureEditorHeight = () => {
      if (!arenaTopSectionRef.current) return;
      setEditorHeightPx(arenaTopSectionRef.current.offsetHeight);
    };

    measureEditorHeight();
    window.addEventListener('resize', measureEditorHeight);
    return () => window.removeEventListener('resize', measureEditorHeight);
  }, [gameResult, practiceRound, showEditor, mapMode]);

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
        body: JSON.stringify({ code, round_number: practiceRound, map_mode: mapMode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCodeError({ message: data.error || 'Failed to run', type: data.errorType });
        toast.error('Bot has errors — see details below the arena');
        return;
      }
      setGameResult(data);
      if (data.botErrors && data.botErrors.length > 0) {
        const userBotIds = new Set([user?.username, `${user?.username}_bot`]);
        const userErrors = data.botErrors.filter((e: any) => userBotIds.has(e.bot));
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
        body: JSON.stringify({ code }),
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

  const loadLiveSubmissionCode = () => {
    const liveSubmission = bots.find((bot) => bot.is_active) ?? bots[0];
    if (!liveSubmission) {
      toast.error('No live bot submission found');
      return;
    }
    if (!liveSubmission.code) {
      toast.error('No code found for this submission');
      return;
    }
    setCode(liveSubmission.code);
    setShowEditor(true);
    toast.success('Live bot code loaded into editor');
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
        <div className="flex items-center gap-2">
          <label className="font-pixel text-xs text-mc-textMuted">Map Mode</label>
          <select
            value={mapMode}
            onChange={(e) => setMapMode(e.target.value as PlaygroundMapMode)}
            className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-sm px-2 py-2 focus:outline-none"
          >
            <option value="battle">BATTLE</option>
            <option value="spawn">SPAWN</option>
          </select>
        </div>
        {testingPhaseEnabled && (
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
        )}
        {!testingPhaseEnabled && status?.round_number && (
          <div className="flex items-center gap-2 px-3 py-2 bg-mc-stone mc-block-border text-sm font-pixel text-mc-gold">
            📍 Active Round: {status.round_number}
          </div>
        )}

        <div className="flex gap-3 items-center">
          <button onClick={() => setShowEditor(!showEditor)}
            className={`mc-btn !text-xs ${showEditor ? 'mc-btn-gold' : ''}`}>
            {showEditor ? <Eye className="w-4 h-4 inline mr-1" /> : <Code2 className="w-4 h-4 inline mr-1" />}
            {showEditor ? 'Hide Workspace' : 'Show Workspace'}
          </button>

          <button onClick={fetchTemplate} className="mc-btn !text-xs group relative overflow-hidden" title="Fetch template for current active round">
            <RefreshCw className="w-4 h-4 inline mr-1 group-hover:rotate-180 transition-transform duration-500" />
            <span>Fetch Template</span>
          </button>

          <button onClick={runGame} disabled={running}
            className="mc-btn mc-btn-gold !text-xs disabled:opacity-50">
            {running ? <RefreshCw className="w-4 h-4 animate-spin inline mr-1" /> : <Play className="w-4 h-4 inline mr-1" />}
            {running ? 'Simulating...' : mapMode === 'spawn' ? 'Simulate Spawn' : 'Simulate Battle'}
          </button>

          <button onClick={submitBot} disabled={submitting || submissionsLocked}
            className="mc-btn mc-btn-gold !text-xs disabled:opacity-50"
            title={submissionsLocked ? 'Submissions are locked for the current round' : undefined}>
            {submissionsLocked ? <Lock className="w-4 h-4 inline mr-1" /> : submitting ? <RefreshCw className="w-4 h-4 animate-spin inline mr-1" /> : <Upload className="w-4 h-4 inline mr-1" />}
            {submissionsLocked ? 'Locked' : 'Deploy to Arena'}
          </button>

          <button onClick={loadLiveSubmissionCode}
            className="mc-btn !text-xs"
            title="Load your currently live bot code into the editor">
            <Code2 className="w-4 h-4 inline mr-1" />
            Retrieve Live Code
          </button>

          <button
            onClick={() => setArenaTheme(prev => prev === 'moss_block' ? 'end_stone' : 'moss_block')}
            className="mc-btn !text-xs"
          >
            <Palette className="w-4 h-4 inline mr-1" />
            Theme: {THEME_LABELS[arenaTheme]}
          </button>

          <button onClick={() => setShowDocs(!showDocs)}
            className={`mc-btn !text-xs ${showDocs ? 'mc-btn-gold' : ''}`}>
            <BookOpen className="w-4 h-4 inline mr-1" />
            {showDocs ? 'Hide Rules' : 'Show Rules'}
          </button>
        </div>

      </div>

      {/* Quick Rules Summary */}
      {showDocs && (
      <div className="mb-6 bg-mc-cobble mc-block-border overflow-hidden">
        <div className="bg-mc-black px-4 py-3 border-b-2 border-mc-gold flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="font-pixel text-xs text-mc-gold">QUICK RULES</div>
            <h3 className="font-pixel text-sm text-mc-textPrimary mt-1">{ROUND_DOCS[practiceRound].title}</h3>
          </div>
          <Link href="/rules" className="mc-btn mc-btn-gold !text-xs inline-flex items-center self-start lg:self-auto">
            <BookOpen className="w-4 h-4 inline mr-1" />
            Open Full Rulebook
          </Link>
        </div>
        <div className="px-4 py-4 bg-mc-stone/90">
          <p className="font-mono text-sm md:text-base leading-7 text-mc-textPrimary max-w-5xl">
            {ROUND_DOCS[practiceRound].description}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {ROUND_DOCS[practiceRound].keyFeatures.slice(0, 4).map((feature) => (
              <span key={feature} className="font-pixel text-[10px] text-mc-textPrimary bg-mc-black mc-block-border px-2 py-1">
                {feature}
              </span>
            ))}
          </div>
          <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
            <div className="bg-mc-black/40 mc-block-border-inset p-3">
              <div className="font-pixel text-[10px] text-mc-gold mb-2">LIVE EVENT</div>
              <div className="font-mono text-mc-textPrimary leading-6">{ROUND_DOCS[practiceRound].liveEvent.name}</div>
            </div>
            <div className="bg-mc-black/40 mc-block-border-inset p-3 md:col-span-2">
              <div className="font-pixel text-[10px] text-mc-gold mb-2">FINDINGS</div>
              <div className="font-mono text-mc-textMuted leading-6">
                {ROUND_DOCS[practiceRound].mechanics?.[0] ?? 'See the full rulebook for mechanics, enemies, and round-specific strategy.'}
              </div>
            </div>
          </div>
        </div>
      </div>
      )}


      <div className="flex flex-col lg:flex-row gap-4">
        {/* Code Editor (collapsible side panel) */}
        {showEditor && (
          <div className="lg:w-[480px] xl:w-[540px] flex-shrink-0 flex flex-col gap-3">
            <div className="bg-mc-black mc-block-border-inset overflow-hidden"
              style={{ height: editorHeightPx ? `${editorHeightPx}px` : '700px' }}>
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
          <div ref={arenaTopSectionRef} className="flex flex-col gap-4">
            {/* Battle Arena label bar */}
            <div className="mc-block-border shadow-mc-raised bg-mc-black overflow-hidden">
              <div className="bg-mc-black border-b-2 border-mc-grass px-3 py-1">
                <span className="font-pixel text-xs text-mc-grass">⚔ Battle Arena</span>
              </div>
              <div className="px-3 py-1 border-b border-mc-border bg-mc-stone/60 flex flex-wrap items-center gap-2 justify-between">
                <span className="font-pixel text-[10px] text-mc-textMuted">
                  Round {practiceRound} rules active. Live events are disabled in Playground.
                </span>
                <span className="font-pixel text-[10px] text-mc-gold bg-mc-black mc-block-border px-2 py-0.5">
                  Bot Name: {user.username}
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
              style={REPLAYER_BOX_STYLE}>
              {gameResult ? (
                <GameRenderer
                  frames={gameResult.frames}
                  results={gameResult.results}
                  theme={arenaTheme}
                  onFrameChange={setCurrentFrameIndex}
                  highlightBotId={user?.username}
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
                userBotId={user?.username}
                roundNumber={practiceRound}
              />
            </div>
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
            const userBotIds = new Set([user?.username, `${user?.username}_bot`]);
            const userErrors = gameResult.botErrors!.filter(e => userBotIds.has(e.bot));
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
          {/* {gameResult && gameResult.results.length > 0 && (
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
          )} */}
        </div>
      </div>
    </div>

  );
}
