'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import dynamic from 'next/dynamic';
import {
  Shield, Users, Trophy, Play, Plus, Trash2, ChevronDown,
  ChevronUp, ArrowRight, Crown, Skull, CheckCircle, Circle, Clock,
  Swords, UserPlus, Shuffle, Settings, ArrowLeft, Eye, RotateCcw, RefreshCw,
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
      toast.success(`Match completed â€” ${data.total_turns} turns`);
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
        <div className="flex flex-col items-center gap-4 p-8">
          <div className="font-pixel text-sw-cyan text-sm animate-pulse">Loading...</div>
          <div className="w-64 h-4 bg-sw-deep border border-sw-border overflow-hidden">
            <div className="h-full bg-sw-cyan" style={{ animation: 'swLoad 1.5s steps(8) infinite', width: '60%' }} />
          </div>
        </div>
      </div>
    );
  }

  // â”€â”€â”€ Tournament List View â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  if (!activeTournament) {
    return (
      <div className="max-w-[1400px] mx-auto px-4 py-8 font-mono">
        <div className="flex items-center gap-3 mb-8">
          <button onClick={() => router.push('/admin')} className="text-sw-textMuted hover:text-sw-textPrimary transition-colors">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="bg-sw-deep border border-sw-border p-2">
            <Trophy className="w-6 h-6 text-sw-gold" />
          </div>
          <h1 className="font-pixel text-2xl text-sw-gold sw-title-gold">
            Tournament Manager
          </h1>
        </div>

        {/* Create Tournament */}
        <div className="bg-sw-panel border border-sw-border p-6 mb-6">
          <h2 className="font-pixel text-sm text-sw-textPrimary mb-3 flex items-center gap-2">
            <Plus className="w-4 h-4 text-sw-cyan" /> Create Tournament
          </h2>
          <div className="flex flex-wrap gap-3 items-end">
            <div>
              <label className="block font-pixel text-xs text-sw-textMuted mb-1">Name</label>
              <input
                value={newName}
                onChange={e => setNewName(e.target.value)}
                className="bg-sw-deep sw-input text-sw-textPrimary font-mono text-sm px-3 py-2 w-64 focus:outline-none focus:shadow-sw-glow"
                placeholder="e.g. BotBattle Championship 2025"
              />
            </div>
            <div>
              <label className="block font-pixel text-xs text-sw-textMuted mb-1">Players/Match</label>
              <input
                type="number" min={2} max={20} value={newPPM}
                onChange={e => setNewPPM(Number(e.target.value))}
                className="bg-sw-deep sw-input text-sw-textPrimary font-mono text-sm px-3 py-2 w-24 focus:outline-none focus:shadow-sw-glow"
              />
            </div>
            <div>
              <label className="block font-pixel text-xs text-sw-textMuted mb-1">Rounds</label>
              <input
                type="number" min={1} max={10} value={newRounds}
                onChange={e => setNewRounds(Number(e.target.value))}
                className="bg-sw-deep sw-input text-sw-textPrimary font-mono text-sm px-3 py-2 w-20 focus:outline-none focus:shadow-sw-glow"
              />
            </div>
            <button
              onClick={handleCreate}
              disabled={creating || !newName.trim()}
              className="sw-btn sw-btn-gold flex items-center gap-2 disabled:opacity-50"
            >
              {creating ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              Create
            </button>
          </div>
        </div>

        {/* Tournament List */}
        {loading ? (
          <div className="flex flex-col items-center gap-4 py-12">
            <div className="font-pixel text-sw-cyan text-sm animate-pulse">Loading...</div>
            <div className="w-64 h-4 bg-sw-deep border border-sw-border overflow-hidden">
              <div className="h-full bg-sw-cyan" style={{ animation: 'swLoad 1.5s steps(8) infinite', width: '60%' }} />
            </div>
          </div>
        ) : tournaments.length === 0 ? (
          <div className="bg-sw-panel border border-sw-border text-center py-12 text-sw-textMuted">
            <Trophy className="w-12 h-12 mx-auto mb-3 opacity-30" />
            <p className="font-mono">No tournaments yet. Create one above.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {tournaments.map(t => (
              <div key={t.id} className="bg-sw-navy border border-sw-border p-4 flex items-center gap-4 hover:shadow-sw-glow transition-all cursor-pointer"
                onClick={() => setActiveTournament(t)}>
                <Trophy className={`w-5 h-5 flex-shrink-0 ${
                  t.status === 'completed' ? 'text-sw-gold' :
                  t.status === 'in_progress' ? 'text-sw-cyan' : 'text-sw-textMuted'
                }`} />
                <div className="flex-1 min-w-0">
                  <div className="font-pixel text-xs text-sw-textPrimary">{t.name}</div>
                  <div className="text-xs text-sw-textMuted font-mono flex gap-3">
                    <span>{t.participants?.length ?? 0} participants</span>
                    <span>{t.rounds?.length ?? 0} rounds</span>
                    <span>{new Date(t.created_at).toLocaleDateString()}</span>
                  </div>
                </div>
                <span className={`font-pixel text-xs px-2 py-0.5 border border-sw-border ${
                  t.status === 'completed' ? 'bg-sw-deep text-sw-cyan' :
                  t.status === 'in_progress' ? 'bg-sw-deep text-sw-gold' :
                  'bg-sw-deep text-sw-textMuted'
                }`}>{t.status.replace('_', ' ').toUpperCase()}</span>
                <button
                  onClick={e => { e.stopPropagation(); handleDelete(t.id); }}
                  className="sw-btn sw-btn-red !py-1 !px-2"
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

  // â”€â”€â”€ Active Tournament Detail View â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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
          className="text-sw-textMuted hover:text-sw-textPrimary transition-colors"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="bg-sw-deep border border-sw-border p-1.5">
          <Trophy className="w-5 h-5 text-sw-gold" />
        </div>
        <h1 className="font-pixel text-lg text-sw-gold sw-title-gold flex-1">
          {t.name}
        </h1>
        <span className={`font-pixel text-xs px-2 py-1 border border-sw-border ${
          t.status === 'completed' ? 'bg-sw-deep text-sw-cyan' :
          t.status === 'in_progress' ? 'bg-sw-deep text-sw-gold' :
          'bg-sw-deep text-sw-textMuted'
        }`}>{t.status.replace('_', ' ').toUpperCase()}</span>
        <button
          onClick={() => refreshTournament(t.id)}
          className="border border-sw-border bg-sw-navy p-2 text-sw-textMuted hover:text-sw-textPrimary hover:shadow-sw-glow transition-all"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>

      {/* Bracket Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <div className="bg-sw-panel border border-sw-border p-3 text-center">
          <div className="font-pixel text-xs text-sw-textMuted mb-1">Pending</div>
          <div className="text-2xl font-pixel text-sw-textPrimary">{bracketCounts.pending}</div>
        </div>
        <div className="bg-sw-panel border border-sw-border p-3 text-center border-l-4 border-l-sw-gold">
          <div className="font-pixel text-xs text-sw-gold mb-1 flex items-center justify-center gap-1">
            <Crown className="w-3 h-3" /> Winners
          </div>
          <div className="text-2xl font-pixel text-sw-gold">{bracketCounts.winners}</div>
        </div>
        <div className="bg-sw-panel border border-sw-border p-3 text-center border-l-4 border-l-sw-purple">
          <div className="font-pixel text-xs text-sw-purple mb-1">Losers Bracket</div>
          <div className="text-2xl font-pixel text-sw-purple">{bracketCounts.losers}</div>
        </div>
        <div className="bg-sw-panel border border-sw-border p-3 text-center border-l-4 border-l-sw-red">
          <div className="font-pixel text-xs text-sw-red mb-1 flex items-center justify-center gap-1">
            <Skull className="w-3 h-3" /> Eliminated
          </div>
          <div className="text-2xl font-pixel text-sw-red">{bracketCounts.eliminated}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* â”€â”€â”€ Left Column: Participants â”€â”€â”€ */}
        <div className="lg:col-span-1">
          <div className="bg-sw-panel border border-sw-border overflow-hidden">
            <div className="px-4 py-3 bg-sw-deep border-b-2 border-sw-cyan/30 flex items-center justify-between">
              <h2 className="font-pixel text-xs text-sw-cyan flex items-center gap-2">
                <Users className="w-4 h-4 text-sw-cyan" />
                Participants ({t.participants.length})
              </h2>
              <button
                onClick={addAllActive}
                className="sw-btn !py-1 !px-2 !text-xs flex items-center gap-1"
              >
                <UserPlus className="w-3 h-3" /> Add All Active
              </button>
            </div>
            <div className="max-h-[500px] overflow-y-auto">
              {t.participants.length === 0 ? (
                <div className="px-4 py-8 text-center text-sw-textMuted text-sm font-mono">
                  No participants. Click &quot;Add All Active&quot; to import active bots.
                </div>
              ) : (
                <div>
                  {t.participants.map((p, i) => (
                    <div key={p.submission_id} className={`px-3 py-2 flex items-center gap-2 hover:bg-sw-cyan hover:bg-opacity-10 transition-colors ${i % 2 === 0 ? 'bg-sw-panel' : 'bg-sw-navy'}`}>
                      <span className={`w-2 h-2 ${
                        p.bracket === 'winners' ? 'bg-sw-gold' :
                        p.bracket === 'losers' ? 'bg-sw-purple' :
                        p.bracket === 'eliminated' ? 'bg-sw-red' :
                        'bg-sw-textMuted'
                      }`} />
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-mono text-sw-textPrimary truncate">{p.bot_name}</div>
                        <div className="text-xs text-sw-textMuted">{p.username}</div>
                      </div>
                      <span className={`font-pixel text-xs px-1 py-0.5 border border-sw-border ${
                        p.bracket === 'winners' ? 'bg-sw-deep text-sw-gold' :
                        p.bracket === 'losers' ? 'bg-sw-deep text-sw-purple' :
                        p.bracket === 'eliminated' ? 'bg-sw-deep text-sw-red' :
                        'bg-sw-deep text-sw-textMuted'
                      }`}>{p.bracket}</span>
                      {t.status === 'setup' && (
                        <button onClick={() => removeParticipant(p.submission_id)}
                          className="text-sw-textMuted hover:text-sw-red transition-colors">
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

        {/* â”€â”€â”€ Right Column: Rounds & Matches â”€â”€â”€ */}
        <div className="lg:col-span-2 space-y-4">
          {/* Generate Round Button */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowGenRound(!showGenRound)}
              className="sw-btn sw-btn-gold flex items-center gap-2"
            >
              <Shuffle className="w-4 h-4" />
              Generate Round
            </button>
          </div>

          {/* Generate Round Form */}
          {showGenRound && (
            <div className="bg-sw-panel border border-sw-border p-6">
              <h3 className="font-pixel text-sm text-sw-cyan mb-3 flex items-center gap-2">
                <Settings className="w-4 h-4 text-sw-cyan" /> Round Configuration
              </h3>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-3">
                <div>
                  <label className="block font-pixel text-xs text-sw-textMuted mb-1">Round #</label>
                  <input type="number" min={1} value={genRoundNum}
                    onChange={e => setGenRoundNum(Number(e.target.value))}
                    className="bg-sw-deep sw-input text-sw-textPrimary font-mono text-sm px-2 py-1.5 w-full focus:outline-none focus:shadow-sw-glow" />
                </div>
                <div>
                  <label className="block font-pixel text-xs text-sw-textMuted mb-1">Bracket</label>
                  <select value={genBracket} onChange={e => setGenBracket(e.target.value)}
                    className="bg-sw-deep sw-input text-sw-textPrimary font-mono text-sm px-2 py-1.5 w-full focus:outline-none focus:shadow-sw-glow">
                    <option value="initial">Initial (All)</option>
                    <option value="winners">Winners</option>
                    <option value="losers">Losers</option>
                    <option value="final">Final</option>
                  </select>
                </div>
                <div>
                  <label className="block font-pixel text-xs text-sw-textMuted mb-1">Players/Match</label>
                  <input type="number" min={2} max={20} value={genPPM}
                    onChange={e => setGenPPM(Number(e.target.value))}
                    className="bg-sw-deep sw-input text-sw-textPrimary font-mono text-sm px-2 py-1.5 w-full focus:outline-none focus:shadow-sw-glow" />
                </div>
                <div>
                  <label className="block font-pixel text-xs text-sw-textMuted mb-1">Advance to Winners</label>
                  <input type="number" min={0} max={20} value={genWinners}
                    onChange={e => setGenWinners(Number(e.target.value))}
                    className="bg-sw-deep sw-input text-sw-textPrimary font-mono text-sm px-2 py-1.5 w-full focus:outline-none focus:shadow-sw-glow" />
                </div>
                <div>
                  <label className="block font-pixel text-xs text-sw-textMuted mb-1">Advance to Losers</label>
                  <input type="number" min={0} max={20} value={genLosers}
                    onChange={e => setGenLosers(Number(e.target.value))}
                    className="bg-sw-deep sw-input text-sw-textPrimary font-mono text-sm px-2 py-1.5 w-full focus:outline-none focus:shadow-sw-glow" />
                </div>
                <div>
                  <label className="block font-pixel text-xs text-sw-textMuted mb-1">Round Name (opt)</label>
                  <input value={genName} onChange={e => setGenName(e.target.value)}
                    className="bg-sw-deep sw-input text-sw-textPrimary font-mono text-sm px-2 py-1.5 w-full focus:outline-none focus:shadow-sw-glow"
                    placeholder="e.g. Round 1 - Heats" />
                </div>
              </div>
              <div className="flex gap-2">
                <button onClick={generateRound}
                  className="sw-btn sw-btn-gold flex items-center gap-2">
                  <Shuffle className="w-4 h-4" /> Generate
                </button>
                <button onClick={() => setShowGenRound(false)}
                  className="sw-btn sw-btn-red">Cancel</button>
              </div>
              <p className="font-mono text-xs text-sw-textMuted mt-2">
                This will shuffle qualifying participants into matches of {genPPM}.
                Top {genWinners} per match â†’ Winners. Next {genLosers} â†’ Losers. Rest â†’ Eliminated.
              </p>
            </div>
          )}

          {/* Rounds */}
          {t.rounds.length === 0 ? (
            <div className="bg-sw-panel border border-sw-border text-center py-8 text-sw-textMuted text-sm font-mono">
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
          <div className="bg-sw-deep border border-sw-border overflow-hidden w-full max-w-[1200px] max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-4 py-3 bg-sw-deep border-b-2 border-sw-cyan/30">
              <h3 className="font-pixel text-xs text-sw-cyan flex items-center gap-2">
                <Swords className="w-4 h-4 text-sw-gold" /> Match Replay
              </h3>
              <button onClick={() => setViewingMatch(null)}
                className="sw-btn sw-btn-red !py-1 !px-3 !text-xs">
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

/* â”€â”€â”€ Round Card Component â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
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
    ? <CheckCircle className="w-4 h-4 text-sw-cyan" />
    : round.status === 'in_progress'
    ? <Clock className="w-4 h-4 text-sw-gold" />
    : <Circle className="w-4 h-4 text-sw-textMuted" />;

  const bracketColor = round.bracket === 'winners' ? 'text-sw-gold' :
    round.bracket === 'losers' ? 'text-sw-purple' :
    round.bracket === 'final' ? 'text-sw-red' :
    'text-sw-textMuted';

  return (
    <div className={`bg-sw-panel border border-sw-border overflow-hidden border-l-4 ${
      round.bracket === 'winners' ? 'border-l-sw-gold' :
      round.bracket === 'losers' ? 'border-l-sw-purple' :
      round.bracket === 'final' ? 'border-l-sw-red' :
      'border-l-sw-textMuted'
    }`}>
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full px-4 py-3 flex items-center gap-3 hover:bg-sw-navy transition-colors"
      >
        {statusIcon}
        <div className="flex-1 text-left">
          <div className="font-pixel text-xs text-sw-textPrimary">{round.name}</div>
          <div className="text-xs text-sw-textMuted font-mono">
            {round.matches.length} match{round.matches.length !== 1 ? 'es' : ''}
            {' Â· '}Advance: {round.advance_winners_count}W / {round.advance_losers_count}L
          </div>
        </div>
        <span className={`font-pixel text-xs px-2 py-0.5 border border-sw-border bg-sw-deep ${bracketColor}`}>
          {round.bracket.toUpperCase()}
        </span>
        {expanded ? <ChevronUp className="w-4 h-4 text-sw-textMuted" /> : <ChevronDown className="w-4 h-4 text-sw-textMuted" />}
      </button>

      {expanded && (
        <div className="border-t-2 border-sw-border">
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

/* â”€â”€â”€ Match Card Component â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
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
    <div className="px-4 py-3 border-b border-sw-border last:border-b-0">
      <div className="flex items-center gap-3 mb-2">
        <span className="font-pixel text-xs text-sw-textMuted">Match {matchIndex + 1}</span>
        <span className="text-xs text-sw-textMuted font-mono">
          [{match.participants.length} bots]
        </span>
        <span className={`font-pixel text-xs px-1.5 py-0.5 border border-sw-border ${
          match.status === 'completed' ? 'bg-sw-deep text-sw-cyan' : 'bg-sw-deep text-sw-textMuted'
        }`}>
          {match.status}
        </span>
        <div className="flex-1" />
        {match.status === 'pending' && (
          <button
            onClick={onRun}
            disabled={isRunning}
            className="sw-btn sw-btn-gold !py-1 !px-3 !text-xs flex items-center gap-1.5 disabled:opacity-50"
          >
            {isRunning
              ? <RefreshCw className="w-3 h-3 animate-spin" />
              : <Play className="w-3 h-3" />
            }
            {isRunning ? 'Running...' : 'Run Match'}
          </button>
        )}
        {match.status === 'completed' && (
          <button
            onClick={() => setShowDetails(!showDetails)}
            className="font-pixel text-xs flex items-center gap-1 text-sw-textMuted hover:text-sw-textPrimary transition-colors"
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
            <span key={subId} className={`font-mono text-xs px-1.5 py-0.5 border border-sw-border ${
              isWinner ? 'bg-sw-deep text-sw-gold' :
              isLoser ? 'bg-sw-deep text-sw-purple' :
              isElim ? 'bg-sw-deep text-sw-red line-through' :
              'bg-sw-deep text-sw-textMuted'
            }`}>
              {name}
            </span>
          );
        })}
      </div>

      {/* Results Detail */}
      {showDetails && match.results && (
        <div className="mt-2 bg-sw-navy border border-sw-border overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-sw-deep font-pixel text-xs text-sw-gold border-b-2 border-sw-cyan/30">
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
                    <tr key={r.submission_id} className={`font-mono ${i % 2 === 0 ? 'bg-sw-navy' : 'bg-sw-panel'}`}>
                      <td className="px-2 py-1">
                        <span className={`font-pixel ${
                          i === 0 ? 'text-sw-gold' : i === 1 ? 'text-sw-textMuted' : i === 2 ? 'text-sw-purple' : 'text-sw-textMuted'
                        }`}>{r.placement}</span>
                      </td>
                      <td className="px-2 py-1 font-mono text-sw-textPrimary">
                        <span className="inline-block w-2 h-2 mr-1"
                          style={{ backgroundColor: `rgb(${r.color?.join(',') || '200,200,200'})` }} />
                        {r.username}/{r.bot_name}
                      </td>
                      <td className="text-right px-2 py-1 text-sw-red">{r.kills}</td>
                      <td className="text-right px-2 py-1 text-sw-goldDark">{r.damage_dealt}</td>
                      <td className="text-right px-2 py-1 text-sw-purple">{r.survived_turns}</td>
                      <td className="text-center px-2 py-1">
                        {isW && <span className="text-sw-gold font-pixel text-xs">WINNER</span>}
                        {isL && <span className="text-sw-purple font-pixel text-xs">LOSER</span>}
                        {!isW && !isL && <span className="text-sw-red font-pixel text-xs">ELIM</span>}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
          {match.total_turns && (
            <div className="px-2 py-1 font-mono text-xs text-sw-textMuted bg-sw-deep border-t-2 border-sw-cyan/30">
              Completed in {match.total_turns} turns
            </div>
          )}
        </div>
      )}
    </div>
  );
}
