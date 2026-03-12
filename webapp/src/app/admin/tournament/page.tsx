'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import dynamic from 'next/dynamic';
import {
  Shield, Users, Trophy, Play, Plus, Trash2, ChevronDown,
  ChevronUp, ArrowRight, Crown, Skull, CheckCircle, Circle, Clock,
  Swords, UserPlus, Shuffle, Settings, ArrowLeft, Eye, RotateCcw, RefreshCw, Timer,
} from 'lucide-react';
import toast from 'react-hot-toast';

const GameRenderer = dynamic(() => import('@/components/GameRenderer'), { ssr: false });

interface Participant {
  submission_id: string;
  bot_name: string;
  username: string;
  bracket: string;
}

interface MatchResult {
  bot_id: string;
  bot_name: string;
  username: string;
  submission_id: string;
  placement: number;
  kills: number;
  damage_dealt: number;
  survived_turns: number;
  color: [number, number, number];
}

interface TournamentMatch {
  match_id: string;
  participants: string[];
  status: string;
  results?: MatchResult[];
  total_turns?: number;
  advanced_winners?: string[];
  advanced_losers?: string[];
  eliminated?: string[];
}

interface TournamentRound {
  round_number: number;
  name: string;
  bracket: string;
  matches: TournamentMatch[];
  status: string;
  advance_winners_count: number;
  advance_losers_count: number;
}

interface Tournament {
  id: string;
  name: string;
  status: string;
  created_at: string;
  config: { players_per_match: number; total_rounds: number };
  participants: Participant[];
  rounds: TournamentRound[];
}

export default function TournamentPage() {
  const { user, token, loading: authLoading } = useAuth();
  const router = useRouter();

  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTournament, setActiveTournament] = useState<Tournament | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPPM, setNewPPM] = useState(10);
  const [newRounds, setNewRounds] = useState(3);

  // Match viewer state
  const [viewingMatch, setViewingMatch] = useState<{ frames: any[]; results: any[]; playback_start?: number } | null>(null);
  const [runningMatch, setRunningMatch] = useState<string | null>(null);
  const [loadingReplay, setLoadingReplay] = useState<string | null>(null);
  // Cache replays so they persist when modal is closed
  const [replayCache, setReplayCache] = useState<Record<string, { frames: any[]; results: any[] }>>({});

  // Admin playback sync: wait for playback_start before mounting GameRenderer
  const [adminPlaybackReady, setAdminPlaybackReady] = useState(false);
  const [adminCountdown, setAdminCountdown] = useState<number | null>(null);
  const adminCountdownRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!viewingMatch) {
      setAdminPlaybackReady(false);
      setAdminCountdown(null);
      if (adminCountdownRef.current) clearInterval(adminCountdownRef.current);
      return;
    }
    // No playback_start = cached replay, play immediately
    if (!viewingMatch.playback_start) {
      setAdminPlaybackReady(true);
      setAdminCountdown(null);
      return;
    }
    const tick = () => {
      const remaining = viewingMatch.playback_start! - Date.now();
      if (remaining <= 0) {
        setAdminCountdown(0);
        setAdminPlaybackReady(true);
        if (adminCountdownRef.current) clearInterval(adminCountdownRef.current);
      } else {
        setAdminCountdown(Math.ceil(remaining / 1000));
      }
    };
    tick();
    adminCountdownRef.current = setInterval(tick, 100);
    return () => {
      if (adminCountdownRef.current) clearInterval(adminCountdownRef.current);
    };
  }, [viewingMatch]);

  // Round generation state
  const [genRoundNum, setGenRoundNum] = useState(1);
  const [genBracket, setGenBracket] = useState<string>('initial');
  const [genWinners, setGenWinners] = useState(4);
  const [genLosers, setGenLosers] = useState(3);
  const [genPPM, setGenPPM] = useState(10);
  const [genName, setGenName] = useState('');
  const [showGenRound, setShowGenRound] = useState(false);

  const headers = useCallback(() => ({
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  }), [token]);

  const fetchTournaments = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/admin/tournaments', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setTournaments(data.tournaments ?? []);
      }
    } catch {}
  }, [token]);

  const fetchSubmissions = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/admin/submissions', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setSubmissions(data.submissions ?? []);
      }
    } catch {}
  }, [token]);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      await Promise.all([fetchTournaments(), fetchSubmissions()]);
      setLoading(false);
    };
    load();
  }, [fetchTournaments, fetchSubmissions]);

  useEffect(() => {
    if (!authLoading && (!user || !user.is_admin)) router.push('/');
  }, [user, authLoading, router]);

  const refreshTournament = async (id: string) => {
    if (!token) return;
    try {
      const res = await fetch(`/api/admin/tournaments/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setActiveTournament(data.tournament);
        setTournaments(prev => prev.map(t => t.id === id ? data.tournament : t));
      }
    } catch {}
  };

  const handleCreate = async () => {
    if (!token || !newName.trim()) return;
    setCreating(true);
    try {
      const res = await fetch('/api/admin/tournaments', {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({
          action: 'create',
          name: newName,
          players_per_match: newPPM,
          total_rounds: newRounds,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setTournaments(prev => [data.tournament, ...prev]);
        setActiveTournament(data.tournament);
        setNewName('');
        toast.success('Tournament created!');
      }
    } catch (e: any) {
      toast.error(e.message);
    }
    setCreating(false);
  };

  const handleDelete = async (id: string) => {
    if (!token) return;
    if (!confirm('Delete this tournament?')) return;
    await fetch(`/api/admin/tournaments/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    setTournaments(prev => prev.filter(t => t.id !== id));
    if (activeTournament?.id === id) setActiveTournament(null);
    toast.success('Tournament deleted');
  };

  const handlePurgeData = async () => {
    if (!token) return;
    if (!confirm('Purge all finished live matches and old replay data? This cannot be undone.')) return;
    try {
      const res = await fetch('/api/admin/tournaments', {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ action: 'purge_data' }),
      });
      const data = await res.json();
      toast.success(`Purged ${data.purged.live_matches_deleted} live matches`);
    } catch {
      toast.error('Purge failed');
    }
  };

  const addAllActive = async () => {
    if (!token || !activeTournament) return;
    const res = await fetch('/api/admin/tournaments', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        action: 'add_all_active',
        tournament_id: activeTournament.id,
      }),
    });
    if (res.ok) {
      await refreshTournament(activeTournament.id);
      toast.success('All active bots added');
    }
  };

  const removeParticipant = async (subId: string) => {
    if (!token || !activeTournament) return;
    await fetch('/api/admin/tournaments', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        action: 'remove_participant',
        tournament_id: activeTournament.id,
        submission_id: subId,
      }),
    });
    await refreshTournament(activeTournament.id);
  };

  const generateRound = async () => {
    if (!token || !activeTournament) return;
    const res = await fetch('/api/admin/tournaments', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        action: 'generate_round',
        tournament_id: activeTournament.id,
        round_number: genRoundNum,
        bracket: genBracket,
        advance_winners: genWinners,
        advance_losers: genLosers,
        players_per_match: genPPM,
        round_name: genName || undefined,
      }),
    });
    if (res.ok) {
      await refreshTournament(activeTournament.id);
      setShowGenRound(false);
      toast.success(`Round ${genRoundNum} generated`);
    }
  };

  const runMatch = async (roundNumber: number, matchId: string, advW?: number, advL?: number) => {
    if (!token || !activeTournament) return;
    setRunningMatch(matchId);
    setViewingMatch(null);
    try {
      const res = await fetch(`/api/admin/tournaments/${activeTournament.id}`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({
          round_number: roundNumber,
          match_id: matchId,
          advance_winners_count: advW,
          advance_losers_count: advL,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      const matchData = { frames: data.frames, results: data.results, playback_start: data.playback_start as number | undefined };
      setViewingMatch(matchData);
      // Cache the replay for later
      setReplayCache(prev => ({ ...prev, [matchId]: matchData }));
      await refreshTournament(activeTournament.id);
      toast.success(`Match completed — ${data.total_turns} turns`);
    } catch (e: any) {
      toast.error(e.message);
    }
    setRunningMatch(null);
  };

  const loadReplay = async (matchId: string) => {
    // Check cache first
    if (replayCache[matchId]) {
      setViewingMatch(replayCache[matchId]);
      return;
    }
    if (!token || !activeTournament) return;
    setLoadingReplay(matchId);
    try {
      const res = await fetch(`/api/admin/tournaments/${activeTournament.id}`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ action: 'get_replay', match_id: matchId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No replay found');
      const matchData = { frames: data.frames, results: data.results };
      setViewingMatch(matchData);
      setReplayCache(prev => ({ ...prev, [matchId]: matchData }));
    } catch (e: any) {
      toast.error(`Replay: ${e.message}`);
    }
    setLoadingReplay(null);
  };

  const getParticipantName = (subId: string): string => {
    const p = activeTournament?.participants.find(p => p.submission_id === subId);
    if (p) return `${p.username}/${p.bot_name}`;
    return subId.slice(0, 8);
  };

  if (authLoading || !user?.is_admin) {
    return (
      <div className="min-h-[calc(100vh-64px)] flex items-center justify-center">
        <div className="flex flex-col items-center gap-4 p-8">
          <div className="font-pixel text-mc-grass text-sm animate-pulse">Loading...</div>
          <div className="w-64 h-4 bg-mc-black mc-block-border overflow-hidden">
            <div className="h-full bg-mc-grass" style={{ animation: 'mcLoad 1.5s steps(8) infinite', width: '60%' }} />
          </div>
        </div>
      </div>
    );
  }

  // ─── Tournament List View ────────────────────────────────
  if (!activeTournament) {
    return (
      <div className="max-w-[1400px] mx-auto px-4 py-8 font-mono">
        <div className="flex items-center gap-3 mb-8">
          <button onClick={() => router.push('/admin')} className="text-mc-textMuted hover:text-mc-textPrimary transition-colors">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="bg-mc-black mc-block-border p-2">
            <Trophy className="w-6 h-6 text-mc-gold" />
          </div>
          <h1 className="font-pixel text-2xl text-mc-gold mc-gold-shadow">
            Tournament Manager
          </h1>
          <button
            onClick={handlePurgeData}
            className="ml-auto mc-btn text-xs flex items-center gap-1 bg-mc-stone hover:bg-red-900/40 text-mc-textMuted hover:text-red-400 transition-colors"
          >
            <Trash2 className="w-3 h-3" /> Purge Old Data
          </button>
        </div>

        {/* Create Tournament */}
        <div className="bg-mc-cobble mc-block-border p-6 mb-6">
          <h2 className="font-pixel text-sm text-mc-textPrimary mb-3 flex items-center gap-2">
            <Plus className="w-4 h-4 text-mc-grass" /> Create Tournament
          </h2>
          <div className="flex flex-wrap gap-3 items-end">
            <div>
              <label className="block font-pixel text-xs text-mc-textMuted mb-1">Name</label>
              <input
                value={newName}
                onChange={e => setNewName(e.target.value)}
                className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-sm px-3 py-2 w-64 focus:outline-none focus:shadow-mc-glow"
                placeholder="e.g. BotBattle Championship 2025"
              />
            </div>
            <div>
              <label className="block font-pixel text-xs text-mc-textMuted mb-1">Players/Match</label>
              <input
                type="number" min={2} max={20} value={newPPM}
                onChange={e => setNewPPM(Number(e.target.value))}
                className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-sm px-3 py-2 w-24 focus:outline-none focus:shadow-mc-glow"
              />
            </div>
            <div>
              <label className="block font-pixel text-xs text-mc-textMuted mb-1">Rounds</label>
              <input
                type="number" min={1} max={10} value={newRounds}
                onChange={e => setNewRounds(Number(e.target.value))}
                className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-sm px-3 py-2 w-20 focus:outline-none focus:shadow-mc-glow"
              />
            </div>
            <button
              onClick={handleCreate}
              disabled={creating || !newName.trim()}
              className="mc-btn mc-btn-gold flex items-center gap-2 disabled:opacity-50"
            >
              {creating ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              Create
            </button>
          </div>
        </div>

        {/* Tournament List */}
        {loading ? (
          <div className="flex flex-col items-center gap-4 py-12">
            <div className="font-pixel text-mc-grass text-sm animate-pulse">Loading...</div>
            <div className="w-64 h-4 bg-mc-black mc-block-border overflow-hidden">
              <div className="h-full bg-mc-grass" style={{ animation: 'mcLoad 1.5s steps(8) infinite', width: '60%' }} />
            </div>
          </div>
        ) : tournaments.length === 0 ? (
          <div className="bg-mc-cobble mc-block-border text-center py-12 text-mc-textMuted">
            <Trophy className="w-12 h-12 mx-auto mb-3 opacity-30" />
            <p className="font-mono">No tournaments yet. Create one above.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {tournaments.map(t => (
              <div key={t.id} className="bg-mc-stone mc-block-border p-4 flex items-center gap-4 hover:shadow-mc-glow transition-all cursor-pointer"
                onClick={() => setActiveTournament(t)}>
                <Trophy className={`w-5 h-5 flex-shrink-0 ${
                  t.status === 'completed' ? 'text-mc-gold' :
                  t.status === 'in_progress' ? 'text-mc-grass' : 'text-mc-textMuted'
                }`} />
                <div className="flex-1 min-w-0">
                  <div className="font-pixel text-xs text-mc-textPrimary">{t.name}</div>
                  <div className="text-xs text-mc-textMuted font-mono flex gap-3">
                    <span>{t.participants?.length ?? 0} participants</span>
                    <span>{t.rounds?.length ?? 0} rounds</span>
                    <span>{new Date(t.created_at).toLocaleDateString()}</span>
                  </div>
                </div>
                <span className={`font-pixel text-xs px-2 py-0.5 mc-block-border ${
                  t.status === 'completed' ? 'bg-mc-black text-mc-grass' :
                  t.status === 'in_progress' ? 'bg-mc-black text-mc-gold' :
                  'bg-mc-black text-mc-textMuted'
                }`}>{t.status.replace('_', ' ').toUpperCase()}</span>
                <button
                  onClick={e => { e.stopPropagation(); handleDelete(t.id); }}
                  className="mc-btn mc-btn-red !py-1 !px-2"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // ─── Active Tournament Detail View ────────────────────────
  const t = activeTournament;
  const bracketCounts = {
    pending: t.participants.filter(p => p.bracket === 'pending').length,
    winners: t.participants.filter(p => p.bracket === 'winners').length,
    losers: t.participants.filter(p => p.bracket === 'losers').length,
    eliminated: t.participants.filter(p => p.bracket === 'eliminated').length,
  };

  return (
    <div className="max-w-[1600px] mx-auto px-4 py-6 font-mono">
      {/* Header */}
      <div className="flex items-center gap-3 mb-6">
        <button
          onClick={() => { setActiveTournament(null); setViewingMatch(null); }}
          className="text-mc-textMuted hover:text-mc-textPrimary transition-colors"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="bg-mc-black mc-block-border p-1.5">
          <Trophy className="w-5 h-5 text-mc-gold" />
        </div>
        <h1 className="font-pixel text-lg text-mc-gold mc-gold-shadow flex-1">
          {t.name}
        </h1>
        <span className={`font-pixel text-xs px-2 py-1 mc-block-border ${
          t.status === 'completed' ? 'bg-mc-black text-mc-grass' :
          t.status === 'in_progress' ? 'bg-mc-black text-mc-gold' :
          'bg-mc-black text-mc-textMuted'
        }`}>{t.status.replace('_', ' ').toUpperCase()}</span>
        <button
          onClick={() => refreshTournament(t.id)}
          className="mc-block-border bg-mc-stone p-2 text-mc-textMuted hover:text-mc-textPrimary hover:shadow-mc-glow transition-all"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>

      {/* Bracket Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <div className="bg-mc-cobble mc-block-border p-3 text-center">
          <div className="font-pixel text-xs text-mc-textMuted mb-1">Pending</div>
          <div className="text-2xl font-pixel text-mc-textPrimary">{bracketCounts.pending}</div>
        </div>
        <div className="bg-mc-cobble mc-block-border p-3 text-center border-l-4 border-l-mc-gold">
          <div className="font-pixel text-xs text-mc-gold mb-1 flex items-center justify-center gap-1">
            <Crown className="w-3 h-3" /> Winners
          </div>
          <div className="text-2xl font-pixel text-mc-gold">{bracketCounts.winners}</div>
        </div>
        <div className="bg-mc-cobble mc-block-border p-3 text-center border-l-4 border-l-mc-dirt">
          <div className="font-pixel text-xs text-mc-dirt mb-1">Losers Bracket</div>
          <div className="text-2xl font-pixel text-mc-dirt">{bracketCounts.losers}</div>
        </div>
        <div className="bg-mc-cobble mc-block-border p-3 text-center border-l-4 border-l-mc-redstone">
          <div className="font-pixel text-xs text-mc-redstone mb-1 flex items-center justify-center gap-1">
            <Skull className="w-3 h-3" /> Eliminated
          </div>
          <div className="text-2xl font-pixel text-mc-redstone">{bracketCounts.eliminated}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* ─── Left Column: Participants ─── */}
        <div className="lg:col-span-1">
          <div className="bg-mc-cobble mc-block-border overflow-hidden">
            <div className="px-4 py-3 bg-mc-black border-b-2 border-mc-grass flex items-center justify-between">
              <h2 className="font-pixel text-xs text-mc-grass flex items-center gap-2">
                <Users className="w-4 h-4 text-mc-grass" />
                Participants ({t.participants.length})
              </h2>
              <button
                onClick={addAllActive}
                className="mc-btn !py-1 !px-2 !text-xs flex items-center gap-1"
              >
                <UserPlus className="w-3 h-3" /> Add All Active
              </button>
            </div>
            <div className="max-h-[500px] overflow-y-auto">
              {t.participants.length === 0 ? (
                <div className="px-4 py-8 text-center text-mc-textMuted text-sm font-mono">
                  No participants. Click &quot;Add All Active&quot; to import active bots.
                </div>
              ) : (
                <div>
                  {t.participants.map((p, i) => (
                    <div key={p.submission_id} className={`px-3 py-2 flex items-center gap-2 hover:bg-mc-grass hover:bg-opacity-10 transition-colors ${i % 2 === 0 ? 'bg-mc-cobble' : 'bg-mc-stone'}`}>
                      <span className={`w-2 h-2 ${
                        p.bracket === 'winners' ? 'bg-mc-gold' :
                        p.bracket === 'losers' ? 'bg-mc-dirt' :
                        p.bracket === 'eliminated' ? 'bg-mc-redstone' :
                        'bg-mc-textMuted'
                      }`} />
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-mono text-mc-textPrimary truncate">{p.bot_name}</div>
                        <div className="text-xs text-mc-textMuted">{p.username}</div>
                      </div>
                      <span className={`font-pixel text-xs px-1 py-0.5 mc-block-border ${
                        p.bracket === 'winners' ? 'bg-mc-black text-mc-gold' :
                        p.bracket === 'losers' ? 'bg-mc-black text-mc-dirt' :
                        p.bracket === 'eliminated' ? 'bg-mc-black text-mc-redstone' :
                        'bg-mc-black text-mc-textMuted'
                      }`}>{p.bracket}</span>
                      {t.status === 'setup' && (
                        <button onClick={() => removeParticipant(p.submission_id)}
                          className="text-mc-cobbleLight hover:text-mc-redstone transition-colors">
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ─── Right Column: Rounds & Matches ─── */}
        <div className="lg:col-span-2 space-y-4">
          {/* Generate Round Button */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowGenRound(!showGenRound)}
              className="mc-btn mc-btn-gold flex items-center gap-2"
            >
              <Shuffle className="w-4 h-4" />
              Generate Round
            </button>
          </div>

          {/* Generate Round Form */}
          {showGenRound && (
            <div className="bg-mc-cobble mc-block-border p-6">
              <h3 className="font-pixel text-sm text-mc-grass mb-3 flex items-center gap-2">
                <Settings className="w-4 h-4 text-mc-grass" /> Round Configuration
              </h3>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-3">
                <div>
                  <label className="block font-pixel text-xs text-mc-textMuted mb-1">Round #</label>
                  <input type="number" min={1} value={genRoundNum}
                    onChange={e => setGenRoundNum(Number(e.target.value))}
                    className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-sm px-2 py-1.5 w-full focus:outline-none focus:shadow-mc-glow" />
                </div>
                <div>
                  <label className="block font-pixel text-xs text-mc-textMuted mb-1">Bracket</label>
                  <select value={genBracket} onChange={e => setGenBracket(e.target.value)}
                    className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-sm px-2 py-1.5 w-full focus:outline-none focus:shadow-mc-glow">
                    <option value="initial">Initial (All)</option>
                    <option value="winners">Winners</option>
                    <option value="losers">Losers</option>
                    <option value="final">Final</option>
                  </select>
                </div>
                <div>
                  <label className="block font-pixel text-xs text-mc-textMuted mb-1">Players/Match</label>
                  <input type="number" min={2} max={20} value={genPPM}
                    onChange={e => setGenPPM(Number(e.target.value))}
                    className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-sm px-2 py-1.5 w-full focus:outline-none focus:shadow-mc-glow" />
                </div>
                <div>
                  <label className="block font-pixel text-xs text-mc-textMuted mb-1">Advance to Winners</label>
                  <input type="number" min={0} max={20} value={genWinners}
                    onChange={e => setGenWinners(Number(e.target.value))}
                    className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-sm px-2 py-1.5 w-full focus:outline-none focus:shadow-mc-glow" />
                </div>
                <div>
                  <label className="block font-pixel text-xs text-mc-textMuted mb-1">Advance to Losers</label>
                  <input type="number" min={0} max={20} value={genLosers}
                    onChange={e => setGenLosers(Number(e.target.value))}
                    className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-sm px-2 py-1.5 w-full focus:outline-none focus:shadow-mc-glow" />
                </div>
                <div>
                  <label className="block font-pixel text-xs text-mc-textMuted mb-1">Round Name (opt)</label>
                  <input value={genName} onChange={e => setGenName(e.target.value)}
                    className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-sm px-2 py-1.5 w-full focus:outline-none focus:shadow-mc-glow"
                    placeholder="e.g. Round 1 - Heats" />
                </div>
              </div>
              <div className="flex gap-2">
                <button onClick={generateRound}
                  className="mc-btn mc-btn-gold flex items-center gap-2">
                  <Shuffle className="w-4 h-4" /> Generate
                </button>
                <button onClick={() => setShowGenRound(false)}
                  className="mc-btn mc-btn-red">Cancel</button>
              </div>
              <p className="font-mono text-xs text-mc-textMuted mt-2">
                This will shuffle qualifying participants into matches of {genPPM}.
                Top {genWinners} per match → Winners. Next {genLosers} → Losers. Rest → Eliminated.
              </p>
            </div>
          )}

          {/* Rounds */}
          {t.rounds.length === 0 ? (
            <div className="bg-mc-cobble mc-block-border text-center py-8 text-mc-textMuted text-sm font-mono">
              No rounds yet. Generate a round to start the tournament.
            </div>
          ) : (
            t.rounds.map(round => (
              <RoundCard
                key={`${round.round_number}-${round.bracket}`}
                round={round}
                tournamentId={t.id}
                getParticipantName={getParticipantName}
                runningMatch={runningMatch}
                loadingReplay={loadingReplay}
                onRunMatch={runMatch}
                onViewMatch={setViewingMatch}
                onLoadReplay={loadReplay}
              />
            ))
          )}
        </div>
      </div>

      {/* Match Viewer Modal */}
      {viewingMatch && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-mc-black mc-block-border overflow-hidden w-full max-w-[1200px] max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-4 py-3 bg-mc-black border-b-2 border-mc-grass">
              <h3 className="font-pixel text-xs text-mc-grass flex items-center gap-2">
                <Swords className="w-4 h-4 text-mc-gold" />
                {adminPlaybackReady ? 'Match Replay' : 'Waiting for Players...'}
              </h3>
              <button onClick={() => setViewingMatch(null)}
                className="mc-btn mc-btn-red !py-1 !px-3 !text-xs">
                Close (Esc)
              </button>
            </div>
            {!adminPlaybackReady && adminCountdown != null && (
              <div className="px-4 py-2 bg-mc-stone border-b border-mc-border">
                <p className="font-pixel text-xs text-mc-gold flex items-center gap-2">
                  <Timer className="w-4 h-4 animate-pulse" />
                  Synchronized start in {adminCountdown}s — all players seeing countdown
                </p>
              </div>
            )}
            <div className="flex-1 min-h-0" style={{ height: '70vh' }}>
              {adminPlaybackReady ? (
                <GameRenderer frames={viewingMatch.frames} results={viewingMatch.results} />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-6 bg-[#1a1a2e]">
                  <div className="font-pixel text-5xl text-mc-gold animate-bounce">
                    {adminCountdown ?? '...'}
                  </div>
                  <p className="font-pixel text-sm text-mc-textMuted">
                    Players are receiving spawn maps...
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ─── Round Card Component ─────────────────────────────── */
function RoundCard({
  round,
  tournamentId,
  getParticipantName,
  runningMatch,
  loadingReplay,
  onRunMatch,
  onViewMatch,
  onLoadReplay,
}: {
  round: TournamentRound;
  tournamentId: string;
  getParticipantName: (id: string) => string;
  runningMatch: string | null;
  loadingReplay: string | null;
  onRunMatch: (roundNumber: number, matchId: string) => void;
  onViewMatch: (data: { frames: any[]; results: any[] } | null) => void;
  onLoadReplay: (matchId: string) => void;
}) {
  const [expanded, setExpanded] = useState(true);

  const statusIcon = round.status === 'completed'
    ? <CheckCircle className="w-4 h-4 text-mc-grass" />
    : round.status === 'in_progress'
    ? <Clock className="w-4 h-4 text-mc-gold" />
    : <Circle className="w-4 h-4 text-mc-cobbleLight" />;

  const bracketColor = round.bracket === 'winners' ? 'text-mc-gold' :
    round.bracket === 'losers' ? 'text-mc-dirt' :
    round.bracket === 'final' ? 'text-mc-redstone' :
    'text-mc-textMuted';

  return (
    <div className={`bg-mc-cobble mc-block-border overflow-hidden border-l-4 ${
      round.bracket === 'winners' ? 'border-l-mc-gold' :
      round.bracket === 'losers' ? 'border-l-mc-dirt' :
      round.bracket === 'final' ? 'border-l-mc-redstone' :
      'border-l-mc-cobbleLight'
    }`}>
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full px-4 py-3 flex items-center gap-3 hover:bg-mc-stone transition-colors"
      >
        {statusIcon}
        <div className="flex-1 text-left">
          <div className="font-pixel text-xs text-mc-textPrimary">{round.name}</div>
          <div className="text-xs text-mc-textMuted font-mono">
            {round.matches.length} match{round.matches.length !== 1 ? 'es' : ''}
            {' · '}Advance: {round.advance_winners_count}W / {round.advance_losers_count}L
          </div>
        </div>
        <span className={`font-pixel text-xs px-2 py-0.5 mc-block-border bg-mc-black ${bracketColor}`}>
          {round.bracket.toUpperCase()}
        </span>
        {expanded ? <ChevronUp className="w-4 h-4 text-mc-textMuted" /> : <ChevronDown className="w-4 h-4 text-mc-textMuted" />}
      </button>

      {expanded && (
        <div className="border-t-2 border-mc-border">
          {round.matches.map((match, mi) => (
            <MatchCard
              key={match.match_id}
              match={match}
              matchIndex={mi}
              roundNumber={round.round_number}
              getParticipantName={getParticipantName}
              runningMatch={runningMatch}
              loadingReplay={loadingReplay}
              onRun={() => onRunMatch(round.round_number, match.match_id)}
              onReplay={() => onLoadReplay(match.match_id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/* ─── Match Card Component ─────────────────────────────── */
function MatchCard({
  match,
  matchIndex,
  roundNumber,
  getParticipantName,
  runningMatch,
  loadingReplay,
  onRun,
  onReplay,
}: {
  match: TournamentMatch;
  matchIndex: number;
  roundNumber: number;
  getParticipantName: (id: string) => string;
  runningMatch: string | null;
  loadingReplay: string | null;
  onRun: () => void;
  onReplay: () => void;
}) {
  const [showDetails, setShowDetails] = useState(false);
  const isRunning = runningMatch === match.match_id;

  return (
    <div className="px-4 py-3 border-b border-mc-border last:border-b-0">
      <div className="flex items-center gap-3 mb-2">
        <span className="font-pixel text-xs text-mc-cobbleLight">Match {matchIndex + 1}</span>
        <span className="text-xs text-mc-textMuted font-mono">
          [{match.participants.length} bots]
        </span>
        <span className={`font-pixel text-xs px-1.5 py-0.5 mc-block-border ${
          match.status === 'completed' ? 'bg-mc-black text-mc-grass' : 'bg-mc-black text-mc-textMuted'
        }`}>
          {match.status}
        </span>
        <div className="flex-1" />
        {match.status === 'pending' && (
          <button
            onClick={onRun}
            disabled={isRunning}
            className="mc-btn mc-btn-gold !py-1 !px-3 !text-xs flex items-center gap-1.5 disabled:opacity-50"
          >
            {isRunning
              ? <RefreshCw className="w-3 h-3 animate-spin" />
              : <Play className="w-3 h-3" />
            }
            {isRunning ? 'Running...' : 'Run Match'}
          </button>
        )}
        {match.status === 'completed' && (
          <div className="flex items-center gap-2">
            <button
              onClick={onReplay}
              disabled={loadingReplay === match.match_id}
              className="mc-btn mc-btn-gold !py-1 !px-3 !text-xs flex items-center gap-1.5 disabled:opacity-50"
            >
              {loadingReplay === match.match_id
                ? <RefreshCw className="w-3 h-3 animate-spin" />
                : <Play className="w-3 h-3" />
              }
              {loadingReplay === match.match_id ? 'Loading...' : 'Replay'}
            </button>
            <button
              onClick={() => setShowDetails(!showDetails)}
              className="font-pixel text-xs flex items-center gap-1 text-mc-textMuted hover:text-mc-textPrimary transition-colors"
            >
              <Eye className="w-3 h-3" />
              {showDetails ? 'Hide' : 'Results'}
            </button>
          </div>
        )}
      </div>

      {/* Participant Pills */}
      <div className="flex flex-wrap gap-1.5 mb-1">
        {match.participants.map(subId => {
          const name = getParticipantName(subId);
          const isWinner = match.advanced_winners?.includes(subId);
          const isLoser = match.advanced_losers?.includes(subId);
          const isElim = match.eliminated?.includes(subId);
          return (
            <span key={subId} className={`font-mono text-xs px-1.5 py-0.5 mc-block-border ${
              isWinner ? 'bg-mc-black text-mc-gold' :
              isLoser ? 'bg-mc-black text-mc-dirt' :
              isElim ? 'bg-mc-black text-mc-redstone line-through' :
              'bg-mc-black text-mc-textMuted'
            }`}>
              {name}
            </span>
          );
        })}
      </div>

      {/* Results Detail */}
      {showDetails && match.results && (
        <div className="mt-2 bg-mc-stone mc-block-border overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-mc-black font-pixel text-xs text-mc-gold border-b-2 border-mc-grass">
                <th className="text-left px-2 py-1">#</th>
                <th className="text-left px-2 py-1">Bot</th>
                <th className="text-right px-2 py-1">Kills</th>
                <th className="text-right px-2 py-1">Dmg</th>
                <th className="text-right px-2 py-1">Survived</th>
                <th className="text-center px-2 py-1">Fate</th>
              </tr>
            </thead>
            <tbody>
              {match.results
                .sort((a, b) => a.placement - b.placement)
                .map((r, i) => {
                  const isW = match.advanced_winners?.includes(r.submission_id);
                  const isL = match.advanced_losers?.includes(r.submission_id);
                  return (
                    <tr key={r.submission_id} className={`font-mono ${i % 2 === 0 ? 'bg-mc-stone' : 'bg-mc-cobble'}`}>
                      <td className="px-2 py-1">
                        <span className={`font-pixel ${
                          i === 0 ? 'text-mc-gold' : i === 1 ? 'text-mc-textMuted' : i === 2 ? 'text-mc-dirt' : 'text-mc-cobbleLight'
                        }`}>{r.placement}</span>
                      </td>
                      <td className="px-2 py-1 font-mono text-mc-textPrimary">
                        <span className="inline-block w-2 h-2 mr-1"
                          style={{ backgroundColor: `rgb(${r.color?.join(',') || '200,200,200'})` }} />
                        {r.username}/{r.bot_name}
                      </td>
                      <td className="text-right px-2 py-1 text-mc-redstone">{r.kills}</td>
                      <td className="text-right px-2 py-1 text-mc-goldDark">{r.damage_dealt}</td>
                      <td className="text-right px-2 py-1 text-mc-sky">{r.survived_turns}</td>
                      <td className="text-center px-2 py-1">
                        {isW && <span className="text-mc-gold font-pixel text-xs">WINNER</span>}
                        {isL && <span className="text-mc-dirt font-pixel text-xs">LOSER</span>}
                        {!isW && !isL && <span className="text-mc-redstone font-pixel text-xs">ELIM</span>}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
          {match.total_turns && (
            <div className="px-2 py-1 font-mono text-xs text-mc-textMuted bg-mc-black border-t-2 border-mc-grass">
              Completed in {match.total_turns} turns
            </div>
          )}
        </div>
      )}
    </div>
  );
}
