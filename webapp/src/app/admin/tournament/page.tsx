'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import dynamic from 'next/dynamic';
import {
  Shield, Users, Trophy, Play, Loader2, Plus, Trash2, ChevronDown,
  ChevronUp, ArrowRight, Crown, Skull, CheckCircle, Circle, Clock,
  Swords, UserPlus, Shuffle, Settings, ArrowLeft, Eye, RotateCcw,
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
  const [viewingMatch, setViewingMatch] = useState<{ frames: any[]; results: any[] } | null>(null);
  const [runningMatch, setRunningMatch] = useState<string | null>(null);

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
        // Also update in list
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
      setViewingMatch({ frames: data.frames, results: data.results });
      await refreshTournament(activeTournament.id);
      toast.success(`Match completed — ${data.total_turns} turns`);
    } catch (e: any) {
      toast.error(e.message);
    }
    setRunningMatch(null);
  };

  const getParticipantName = (subId: string): string => {
    const p = activeTournament?.participants.find(p => p.submission_id === subId);
    if (p) return `${p.username}/${p.bot_name}`;
    return subId.slice(0, 8);
  };

  if (authLoading || !user?.is_admin) {
    return (
      <div className="min-h-[calc(100vh-64px)] flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-purple-400" />
      </div>
    );
  }

  // ─── Tournament List View ────────────────────────────────
  if (!activeTournament) {
    return (
      <div className="max-w-[1400px] mx-auto px-4 py-8">
        <div className="flex items-center gap-3 mb-8">
          <button onClick={() => router.push('/admin')} className="text-slate-500 hover:text-white transition-colors">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <Trophy className="w-8 h-8 text-yellow-400" />
          <h1 className="text-3xl font-bold gradient-text" style={{ fontFamily: 'var(--font-orbitron)' }}>
            Tournament Manager
          </h1>
        </div>

        {/* Create Tournament */}
        <div className="card mb-6">
          <h2 className="font-semibold text-white mb-3 flex items-center gap-2">
            <Plus className="w-4 h-4 text-purple-400" /> Create Tournament
          </h2>
          <div className="flex flex-wrap gap-3 items-end">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Name</label>
              <input
                value={newName}
                onChange={e => setNewName(e.target.value)}
                className="input-field !py-2 !px-3 text-sm w-64"
                placeholder="e.g. BotBattle Championship 2025"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Players/Match</label>
              <input
                type="number" min={2} max={20} value={newPPM}
                onChange={e => setNewPPM(Number(e.target.value))}
                className="input-field !py-2 !px-3 text-sm w-24"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Rounds</label>
              <input
                type="number" min={1} max={10} value={newRounds}
                onChange={e => setNewRounds(Number(e.target.value))}
                className="input-field !py-2 !px-3 text-sm w-20"
              />
            </div>
            <button
              onClick={handleCreate}
              disabled={creating || !newName.trim()}
              className="btn-primary !py-2 !px-4 text-sm flex items-center gap-2 disabled:opacity-50"
            >
              {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              Create
            </button>
          </div>
        </div>

        {/* Tournament List */}
        {loading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-purple-400" />
          </div>
        ) : tournaments.length === 0 ? (
          <div className="card text-center py-12 text-slate-500">
            <Trophy className="w-12 h-12 mx-auto mb-3 opacity-30" />
            <p>No tournaments yet. Create one above.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {tournaments.map(t => (
              <div key={t.id} className="card !p-4 flex items-center gap-4 hover:border-purple-500/30 transition-colors cursor-pointer"
                onClick={() => setActiveTournament(t)}>
                <Trophy className={`w-5 h-5 flex-shrink-0 ${
                  t.status === 'completed' ? 'text-yellow-400' :
                  t.status === 'in_progress' ? 'text-cyan-400' : 'text-slate-500'
                }`} />
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-white text-sm">{t.name}</div>
                  <div className="text-xs text-slate-500 flex gap-3">
                    <span>{t.participants?.length ?? 0} participants</span>
                    <span>{t.rounds?.length ?? 0} rounds</span>
                    <span>{new Date(t.created_at).toLocaleDateString()}</span>
                  </div>
                </div>
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                  t.status === 'completed' ? 'bg-green-500/20 text-green-400' :
                  t.status === 'in_progress' ? 'bg-cyan-500/20 text-cyan-400' :
                  'bg-slate-500/20 text-slate-400'
                }`}>{t.status.replace('_', ' ').toUpperCase()}</span>
                <button
                  onClick={e => { e.stopPropagation(); handleDelete(t.id); }}
                  className="text-slate-600 hover:text-red-400 transition-colors p-1"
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
    <div className="max-w-[1600px] mx-auto px-4 py-6">
      {/* Header */}
      <div className="flex items-center gap-3 mb-6">
        <button
          onClick={() => { setActiveTournament(null); setViewingMatch(null); }}
          className="text-slate-500 hover:text-white transition-colors"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <Trophy className="w-6 h-6 text-yellow-400" />
        <h1 className="text-2xl font-bold gradient-text flex-1" style={{ fontFamily: 'var(--font-orbitron)' }}>
          {t.name}
        </h1>
        <span className={`text-xs px-2 py-1 rounded-full ${
          t.status === 'completed' ? 'bg-green-500/20 text-green-400' :
          t.status === 'in_progress' ? 'bg-cyan-500/20 text-cyan-400' :
          'bg-slate-500/20 text-slate-400'
        }`}>{t.status.replace('_', ' ').toUpperCase()}</span>
        <button
          onClick={() => refreshTournament(t.id)}
          className="p-2 rounded-lg hover:bg-white/5 text-slate-400 hover:text-white transition-colors"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>

      {/* Bracket Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <div className="card !p-3 text-center">
          <div className="text-xs text-slate-500 mb-1">Pending</div>
          <div className="text-2xl font-bold text-slate-300">{bracketCounts.pending}</div>
        </div>
        <div className="card !p-3 text-center border-yellow-500/20">
          <div className="text-xs text-yellow-400 mb-1 flex items-center justify-center gap-1">
            <Crown className="w-3 h-3" /> Winners
          </div>
          <div className="text-2xl font-bold text-yellow-400">{bracketCounts.winners}</div>
        </div>
        <div className="card !p-3 text-center border-orange-500/20">
          <div className="text-xs text-orange-400 mb-1">Losers Bracket</div>
          <div className="text-2xl font-bold text-orange-400">{bracketCounts.losers}</div>
        </div>
        <div className="card !p-3 text-center border-red-500/20">
          <div className="text-xs text-red-400 mb-1 flex items-center justify-center gap-1">
            <Skull className="w-3 h-3" /> Eliminated
          </div>
          <div className="text-2xl font-bold text-red-400">{bracketCounts.eliminated}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* ─── Left Column: Participants ─── */}
        <div className="lg:col-span-1">
          <div className="card !p-0">
            <div className="px-4 py-3 border-b border-[var(--border-color)] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-purple-400" />
                Participants ({t.participants.length})
              </h2>
              <button
                onClick={addAllActive}
                className="text-xs px-2 py-1 rounded bg-purple-500/10 text-purple-300 hover:bg-purple-500/20 transition-colors flex items-center gap-1"
              >
                <UserPlus className="w-3 h-3" /> Add All Active
              </button>
            </div>
            <div className="max-h-[500px] overflow-y-auto">
              {t.participants.length === 0 ? (
                <div className="px-4 py-8 text-center text-slate-600 text-sm">
                  No participants. Click &quot;Add All Active&quot; to import active bots.
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-color)]">
                  {t.participants.map(p => (
                    <div key={p.submission_id} className="px-3 py-2 flex items-center gap-2 hover:bg-white/5">
                      <span className={`w-2 h-2 rounded-full ${
                        p.bracket === 'winners' ? 'bg-yellow-400' :
                        p.bracket === 'losers' ? 'bg-orange-400' :
                        p.bracket === 'eliminated' ? 'bg-red-500' :
                        'bg-slate-500'
                      }`} />
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-mono text-slate-300 truncate">{p.bot_name}</div>
                        <div className="text-[10px] text-slate-600">{p.username}</div>
                      </div>
                      <span className={`text-[9px] px-1 py-0.5 rounded ${
                        p.bracket === 'winners' ? 'bg-yellow-500/10 text-yellow-400' :
                        p.bracket === 'losers' ? 'bg-orange-500/10 text-orange-400' :
                        p.bracket === 'eliminated' ? 'bg-red-500/10 text-red-400' :
                        'bg-slate-500/10 text-slate-500'
                      }`}>{p.bracket}</span>
                      {t.status === 'setup' && (
                        <button onClick={() => removeParticipant(p.submission_id)}
                          className="text-slate-700 hover:text-red-400 transition-colors">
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
              className="btn-primary !py-2 !px-4 text-sm flex items-center gap-2"
            >
              <Shuffle className="w-4 h-4" />
              Generate Round
            </button>
          </div>

          {/* Generate Round Form */}
          {showGenRound && (
            <div className="card">
              <h3 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
                <Settings className="w-4 h-4 text-cyan-400" /> Round Configuration
              </h3>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-3">
                <div>
                  <label className="block text-[10px] text-slate-500 mb-1">Round #</label>
                  <input type="number" min={1} value={genRoundNum}
                    onChange={e => setGenRoundNum(Number(e.target.value))}
                    className="input-field !py-1.5 !px-2 text-sm w-full" />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-500 mb-1">Bracket</label>
                  <select value={genBracket} onChange={e => setGenBracket(e.target.value)}
                    className="input-field !py-1.5 !px-2 text-sm w-full bg-[var(--bg-secondary)]">
                    <option value="initial">Initial (All)</option>
                    <option value="winners">Winners</option>
                    <option value="losers">Losers</option>
                    <option value="final">Final</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] text-slate-500 mb-1">Players/Match</label>
                  <input type="number" min={2} max={20} value={genPPM}
                    onChange={e => setGenPPM(Number(e.target.value))}
                    className="input-field !py-1.5 !px-2 text-sm w-full" />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-500 mb-1">Advance to Winners</label>
                  <input type="number" min={0} max={20} value={genWinners}
                    onChange={e => setGenWinners(Number(e.target.value))}
                    className="input-field !py-1.5 !px-2 text-sm w-full" />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-500 mb-1">Advance to Losers</label>
                  <input type="number" min={0} max={20} value={genLosers}
                    onChange={e => setGenLosers(Number(e.target.value))}
                    className="input-field !py-1.5 !px-2 text-sm w-full" />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-500 mb-1">Round Name (opt)</label>
                  <input value={genName} onChange={e => setGenName(e.target.value)}
                    className="input-field !py-1.5 !px-2 text-sm w-full"
                    placeholder="e.g. Round 1 - Heats" />
                </div>
              </div>
              <div className="flex gap-2">
                <button onClick={generateRound}
                  className="btn-primary !py-1.5 !px-4 text-sm flex items-center gap-2">
                  <Shuffle className="w-4 h-4" /> Generate
                </button>
                <button onClick={() => setShowGenRound(false)}
                  className="btn-secondary !py-1.5 !px-4 text-sm">Cancel</button>
              </div>
              <p className="text-[10px] text-slate-600 mt-2">
                This will shuffle qualifying participants into matches of {genPPM}.
                Top {genWinners} per match → Winners. Next {genLosers} → Losers. Rest → Eliminated.
              </p>
            </div>
          )}

          {/* Rounds */}
          {t.rounds.length === 0 ? (
            <div className="card text-center py-8 text-slate-600 text-sm">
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
                onRunMatch={runMatch}
                onViewMatch={setViewingMatch}
              />
            ))
          )}
        </div>
      </div>

      {/* Match Viewer Modal */}
      {viewingMatch && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-[#0a0a1e] rounded-xl border border-[var(--border-color)] overflow-hidden w-full max-w-[1200px] max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-color)]">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Swords className="w-4 h-4 text-purple-400" /> Match Replay
              </h3>
              <button onClick={() => setViewingMatch(null)}
                className="text-slate-500 hover:text-white transition-colors text-sm">
                Close (Esc)
              </button>
            </div>
            <div className="flex-1 min-h-0" style={{ height: '70vh' }}>
              <GameRenderer frames={viewingMatch.frames} results={viewingMatch.results} />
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
  onRunMatch,
  onViewMatch,
}: {
  round: TournamentRound;
  tournamentId: string;
  getParticipantName: (id: string) => string;
  runningMatch: string | null;
  onRunMatch: (roundNumber: number, matchId: string) => void;
  onViewMatch: (data: { frames: any[]; results: any[] } | null) => void;
}) {
  const [expanded, setExpanded] = useState(true);

  const statusIcon = round.status === 'completed'
    ? <CheckCircle className="w-4 h-4 text-green-400" />
    : round.status === 'in_progress'
    ? <Clock className="w-4 h-4 text-cyan-400" />
    : <Circle className="w-4 h-4 text-slate-600" />;

  const bracketColor = round.bracket === 'winners' ? 'text-yellow-400 border-yellow-500/20' :
    round.bracket === 'losers' ? 'text-orange-400 border-orange-500/20' :
    round.bracket === 'final' ? 'text-purple-400 border-purple-500/20' :
    'text-slate-400 border-slate-500/20';

  return (
    <div className={`card !p-0 overflow-hidden border-l-2 ${
      round.bracket === 'winners' ? 'border-l-yellow-500/50' :
      round.bracket === 'losers' ? 'border-l-orange-500/50' :
      round.bracket === 'final' ? 'border-l-purple-500/50' :
      'border-l-slate-500/30'
    }`}>
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full px-4 py-3 flex items-center gap-3 hover:bg-white/5 transition-colors"
      >
        {statusIcon}
        <div className="flex-1 text-left">
          <div className="text-sm font-semibold text-white">{round.name}</div>
          <div className="text-[10px] text-slate-500">
            {round.matches.length} match{round.matches.length !== 1 ? 'es' : ''}
            {' · '}Advance: {round.advance_winners_count}W / {round.advance_losers_count}L
          </div>
        </div>
        <span className={`text-[10px] px-2 py-0.5 rounded-full border ${bracketColor}`}>
          {round.bracket.toUpperCase()}
        </span>
        {expanded ? <ChevronUp className="w-4 h-4 text-slate-500" /> : <ChevronDown className="w-4 h-4 text-slate-500" />}
      </button>

      {expanded && (
        <div className="border-t border-[var(--border-color)] divide-y divide-[var(--border-color)]">
          {round.matches.map((match, mi) => (
            <MatchCard
              key={match.match_id}
              match={match}
              matchIndex={mi}
              roundNumber={round.round_number}
              getParticipantName={getParticipantName}
              runningMatch={runningMatch}
              onRun={() => onRunMatch(round.round_number, match.match_id)}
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
  onRun,
}: {
  match: TournamentMatch;
  matchIndex: number;
  roundNumber: number;
  getParticipantName: (id: string) => string;
  runningMatch: string | null;
  onRun: () => void;
}) {
  const [showDetails, setShowDetails] = useState(false);
  const isRunning = runningMatch === match.match_id;

  return (
    <div className="px-4 py-3">
      <div className="flex items-center gap-3 mb-2">
        <span className="text-xs font-mono text-slate-600">Match {matchIndex + 1}</span>
        <span className="text-[10px] text-slate-700">
          [{match.participants.length} bots]
        </span>
        <span className={`text-[10px] px-1.5 py-0.5 rounded ${
          match.status === 'completed' ? 'bg-green-500/10 text-green-400' : 'bg-slate-500/10 text-slate-500'
        }`}>
          {match.status}
        </span>
        <div className="flex-1" />
        {match.status === 'pending' && (
          <button
            onClick={onRun}
            disabled={isRunning}
            className="btn-primary !py-1 !px-3 text-xs flex items-center gap-1.5 disabled:opacity-50"
          >
            {isRunning
              ? <Loader2 className="w-3 h-3 animate-spin" />
              : <Play className="w-3 h-3" />
            }
            {isRunning ? 'Running...' : 'Run Match'}
          </button>
        )}
        {match.status === 'completed' && (
          <button
            onClick={() => setShowDetails(!showDetails)}
            className="text-xs flex items-center gap-1 text-slate-500 hover:text-white transition-colors"
          >
            <Eye className="w-3 h-3" />
            {showDetails ? 'Hide' : 'Results'}
          </button>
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
            <span key={subId} className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${
              isWinner ? 'bg-yellow-500/10 text-yellow-400 border border-yellow-500/20' :
              isLoser ? 'bg-orange-500/10 text-orange-300 border border-orange-500/20' :
              isElim ? 'bg-red-500/10 text-red-400 line-through border border-red-500/20' :
              'bg-white/5 text-slate-400 border border-white/10'
            }`}>
              {name}
            </span>
          );
        })}
      </div>

      {/* Results Detail */}
      {showDetails && match.results && (
        <div className="mt-2 rounded-lg overflow-hidden border border-[var(--border-color)]">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-[10px] text-slate-500 bg-white/5">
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
                    <tr key={r.submission_id} className="border-t border-[var(--border-color)]">
                      <td className="px-2 py-1">
                        <span className={`font-bold ${
                          i === 0 ? 'text-yellow-400' : i === 1 ? 'text-slate-300' : i === 2 ? 'text-orange-400' : 'text-slate-600'
                        }`}>{r.placement}</span>
                      </td>
                      <td className="px-2 py-1 font-mono text-slate-300">
                        <span className="inline-block w-2 h-2 rounded-sm mr-1"
                          style={{ backgroundColor: `rgb(${r.color?.join(',') || '200,200,200'})` }} />
                        {r.username}/{r.bot_name}
                      </td>
                      <td className="text-right px-2 py-1 text-red-400">{r.kills}</td>
                      <td className="text-right px-2 py-1 text-orange-400">{r.damage_dealt}</td>
                      <td className="text-right px-2 py-1 text-cyan-400">{r.survived_turns}</td>
                      <td className="text-center px-2 py-1">
                        {isW && <span className="text-yellow-400 text-[9px]">WINNER</span>}
                        {isL && <span className="text-orange-300 text-[9px]">LOSER</span>}
                        {!isW && !isL && <span className="text-red-400 text-[9px]">ELIM</span>}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
          {match.total_turns && (
            <div className="px-2 py-1 text-[10px] text-slate-600 bg-white/5">
              Completed in {match.total_turns} turns
            </div>
          )}
        </div>
      )}
    </div>
  );
}
