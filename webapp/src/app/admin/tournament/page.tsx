'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import dynamic from 'next/dynamic';
import {
  Shield, Users, Trophy, Play, Plus, Trash2, ChevronDown,
  ChevronUp, ArrowRight, Crown, Skull, CheckCircle, Circle, Clock,
  Swords, UserPlus, Shuffle, Settings, ArrowLeft, Eye, RotateCcw, RefreshCw, Timer,
  Lock, Unlock, ArrowRightCircle, MoveRight, GripVertical, X, Edit3, Save, ExternalLink, Copy,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { getBotSpritePath } from '@/lib/botSprite';
import { getRoundGameplayRules } from '@/lib/round-rules';
import { getRealtimeSocket } from '@/lib/realtime-client';

const GameRenderer = dynamic(() => import('@/components/GameRenderer'), { ssr: false });
const ENABLE_POLL_FALLBACK = process.env.NEXT_PUBLIC_REALTIME_POLL_FALLBACK === 'true';

interface Participant {
  submission_id: string;
  bot_name: string;
  username: string;
  user_id: string;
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
  advance_winners_override?: number;
  advance_losers_override?: number;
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
  advance_winners_override?: number;
  advance_losers_override?: number;
}

interface RoundConfig {
  round_number: number;
  coding_time_minutes: number;
  target_playback_seconds: number;
  winners_per_match: number;
  losers_per_match: number;
}

interface Tournament {
  id: string;
  name: string;
  status: string;
  created_at: string;
  config: { players_per_match: number; total_rounds: number };
  participants: Participant[];
  rounds: TournamentRound[];
  competition_phase?: string;
  coding_deadline?: number | null;
  submissions_locked?: boolean;
  carried_levels?: Record<string, any>;
  round_configs?: RoundConfig[];
  auto_submitted?: string[];
}

interface ReplayViewData {
  match_id?: string;
  frames: any[];
  results: any[];
  playback_start?: number;
  round_number?: number;
  live_event_debug?: any;
  debug_log_path?: string;
}

interface ReplayLiveEventFlags {
  lavaEventActive: boolean;
  tntEventActive: boolean;
  liveEventStartTurn: number;
  liveEventEndTurn?: number;
  eventType: 'pulse' | 'bomb' | 'lava' | 'unknown';
}

interface SubmissionPagination {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
}

const REPLAY_TURNS_PER_SECOND = 20;

function formatReplayTimestamp(turn: number): string {
  const totalSeconds = Math.max(0, turn) / REPLAY_TURNS_PER_SECOND;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.floor(totalSeconds % 60);
  const tenths = Math.floor((totalSeconds - Math.floor(totalSeconds)) * 10);
  return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}.${tenths}`;
}

function sampleRandom<T>(items: T[], count: number): T[] {
  const pool = [...items];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

function generateRandomBotName(): string {
  const adjectives = [
    'ember', 'silent', 'iron', 'dusty', 'crimson', 'frost', 'wild', 'shadow', 'gold', 'storm',
    'swift', 'brave', 'keen', 'bold', 'sharp', 'bright', 'dark', 'fierce', 'swift', 'quick',
  ];
  const animals = [
    'fox', 'raven', 'wolf', 'eagle', 'bear', 'tiger', 'shark', 'hawk', 'viper', 'drake',
    'lynx', 'serpent', 'cobra', 'falcon', 'rogue', 'phantom', 'wraith', 'specter', 'imp', 'daemon',
  ];
  const adj = adjectives[Math.floor(Math.random() * adjectives.length)];
  const animal = animals[Math.floor(Math.random() * animals.length)];
  const suffix = Math.floor(Math.random() * 900 + 100);
  return `npc_${adj}_${animal}_${suffix}`;
}

export default function TournamentPage() {
  const { user, token, loading: authLoading } = useAuth();
  const router = useRouter();

  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [submissionsPage, setSubmissionsPage] = useState(1);
  const [submissionsTotal, setSubmissionsTotal] = useState(0);
  const [submissionsTotalPages, setSubmissionsTotalPages] = useState(1);
  const [submissionsLoading, setSubmissionsLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [activeTournament, setActiveTournament] = useState<Tournament | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPPM, setNewPPM] = useState(10);

  // Round config state for creation
  const [roundConfigs, setRoundConfigs] = useState<RoundConfig[]>([
    { round_number: 1, coding_time_minutes: 20, target_playback_seconds: 120, winners_per_match: 5, losers_per_match: 5 },
    { round_number: 2, coding_time_minutes: 20, target_playback_seconds: 120, winners_per_match: 5, losers_per_match: 0 },
    { round_number: 3, coding_time_minutes: 25, target_playback_seconds: 180, winners_per_match: 1, losers_per_match: 0 },
  ]);

  // Match viewer state
  const [viewingMatch, setViewingMatch] = useState<ReplayViewData | null>(null);
  const [replayFrameIndex, setReplayFrameIndex] = useState(0);
  const [runningMatch, setRunningMatch] = useState<string | null>(null);
  const [loadingReplay, setLoadingReplay] = useState<string | null>(null);
  const [replayCache, setReplayCache] = useState<Record<string, ReplayViewData>>({});
  const [latestDebugLogPath, setLatestDebugLogPath] = useState<string | null>(null);
  const [debugLogCache, setDebugLogCache] = useState<Record<string, any>>({});
  const [loadingDebugLogMatchId, setLoadingDebugLogMatchId] = useState<string | null>(null);

  const SUBMISSIONS_PAGE_SIZE = 25;

  // Admin playback sync
  const [adminPlaybackReady, setAdminPlaybackReady] = useState(false);
  const [adminCountdown, setAdminCountdown] = useState<number | null>(null);
  const adminCountdownRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Competition flow state
  const [codingTimeLeft, setCodingTimeLeft] = useState<string>('');
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  // Move participant state
  const [movingParticipant, setMovingParticipant] = useState<{ subId: string; fromMatchId: string } | null>(null);

  // Adding participant to match state
  const [addingToMatch, setAddingToMatch] = useState<string | null>(null); // match_id

  // Edit round config state
  const [editingConfig, setEditingConfig] = useState(false);
  const [editConfigs, setEditConfigs] = useState<RoundConfig[]>([]);

  // Manual random draft state
  const [randomDraftCount, setRandomDraftCount] = useState(2);
  const [randomDraftBracket, setRandomDraftBracket] = useState<'all' | 'winners' | 'losers'>('all');
  const [randomDraft, setRandomDraft] = useState<Array<{ participant: Participant; randomName: string }>>([]);
  const [randomDraftOnlyUnassigned, setRandomDraftOnlyUnassigned] = useState(true);

  useEffect(() => {
    if (!viewingMatch) {
      setAdminPlaybackReady(false);
      setAdminCountdown(null);
      if (adminCountdownRef.current) clearInterval(adminCountdownRef.current);
      return;
    }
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

  // Coding phase countdown timer
  useEffect(() => {
    if (!activeTournament?.coding_deadline) {
      setCodingTimeLeft('');
      return;
    }
    const update = () => {
      const remaining = (activeTournament.coding_deadline ?? 0) - Date.now();
      if (remaining <= 0) {
        setCodingTimeLeft('00:00');
      } else {
        const m = Math.floor(remaining / 60000);
        const s = Math.floor((remaining % 60000) / 1000);
        setCodingTimeLeft(`${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`);
      }
    };
    update();
    const interval = setInterval(update, 500);
    return () => clearInterval(interval);
  }, [activeTournament?.coding_deadline]);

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
    } catch { }
  }, [token]);

  const fetchSubmissions = useCallback(async (page = 1) => {
    if (!token) return;
    setSubmissionsLoading(true);
    try {
      const res = await fetch(`/api/admin/submissions?page=${page}&limit=${SUBMISSIONS_PAGE_SIZE}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setSubmissions(data.submissions ?? []);
        const pagination: SubmissionPagination | undefined = data.pagination;
        if (pagination) {
          setSubmissionsPage(pagination.page);
          setSubmissionsTotal(pagination.total);
          setSubmissionsTotalPages(Math.max(1, pagination.total_pages));
        } else {
          setSubmissionsPage(1);
          setSubmissionsTotal((data.submissions ?? []).length);
          setSubmissionsTotalPages(1);
        }
      }
    } catch { }
    finally {
      setSubmissionsLoading(false);
    }
  }, [token, SUBMISSIONS_PAGE_SIZE]);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      await Promise.all([fetchTournaments(), fetchSubmissions(1)]);
      setLoading(false);
    };
    load();
  }, [fetchTournaments, fetchSubmissions]);

  const goToSubmissionsPage = useCallback((nextPage: number) => {
    if (submissionsLoading) return;
    if (nextPage < 1 || nextPage > submissionsTotalPages) return;
    void fetchSubmissions(nextPage);
  }, [fetchSubmissions, submissionsLoading, submissionsTotalPages]);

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
    } catch { }
  };

  // Socket-driven tournament updates (poll only if fallback flag is enabled)
  useEffect(() => {
    if (!token) return;

    const socket = getRealtimeSocket(token);
    socket.emit('admin:subscribe');

    const activeId = activeTournament?.id;
    if (activeId) {
      socket.emit('tournament:subscribe', { tournamentId: activeId });
    }

    const onTournamentSnapshot = (evt: { tournamentId?: string; data?: any }) => {
      if (!evt?.tournamentId || !evt?.data) return;
      if (!activeTournament || evt.tournamentId !== activeTournament.id) return;
      const merged = {
        ...activeTournament,
        ...evt.data,
        id: activeTournament.id,
      } as Tournament;
      setActiveTournament(merged);
      setTournaments(prev => prev.map(t => t.id === merged.id ? merged : t));
    };

    const onTournamentUpdate = (evt: { tournamentId?: string; data?: any }) => {
      if (!evt?.tournamentId) return;
      if (!activeTournament || evt.tournamentId !== activeTournament.id) return;

      const d = evt.data;
      const hasFullPayload = d && Array.isArray(d.rounds) && Array.isArray(d.participants);
      if (hasFullPayload) {
        const merged = {
          ...activeTournament,
          ...d,
          id: activeTournament.id,
        } as Tournament;
        setActiveTournament(merged);
        setTournaments(prev => prev.map(t => t.id === merged.id ? merged : t));
      } else {
        // Partial updates (e.g. match completion summary) trigger a one-shot pull.
        void refreshTournament(activeTournament.id);
      }
    };

    socket.on('tournament:snapshot', onTournamentSnapshot);
    socket.on('tournament:update', onTournamentUpdate);

    let interval: ReturnType<typeof setInterval> | undefined;
    if (ENABLE_POLL_FALLBACK && activeId) {
      interval = setInterval(() => refreshTournament(activeId), 5000);
    }

    return () => {
      socket.off('tournament:snapshot', onTournamentSnapshot);
      socket.off('tournament:update', onTournamentUpdate);
      if (activeId) socket.emit('tournament:unsubscribe', { tournamentId: activeId });
      if (interval) clearInterval(interval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, activeTournament?.id]);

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
          total_rounds: 3,
          round_configs: roundConfigs,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setTournaments(prev => [data.tournament, ...prev]);
        setActiveTournament(data.tournament);
        setNewName('');
        toast.success('Competition created!');
      }
    } catch (e: any) {
      toast.error(e.message);
    }
    setCreating(false);
  };

  const handleDelete = async (id: string) => {
    if (!token) return;
    if (!confirm('Delete this competition?')) return;
    await fetch(`/api/admin/tournaments/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    setTournaments(prev => prev.filter(t => t.id !== id));
    if (activeTournament?.id === id) setActiveTournament(null);
    toast.success('Competition deleted');
  };

  const addAllActive = async () => {
    if (!token || !activeTournament) return;
    setActionLoading('add_all');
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
    setActionLoading(null);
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

  // ── Competition Flow Actions ──

  const doAction = async (action: string, extra: Record<string, any> = {}) => {
    if (!token || !activeTournament) return;
    setActionLoading(action);
    try {
      const res = await fetch('/api/admin/tournaments', {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({
          action,
          tournament_id: activeTournament.id,
          ...extra,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      if (data.tournament) {
        setActiveTournament(data.tournament);
        setTournaments(prev => prev.map(t => t.id === activeTournament.id ? data.tournament : t));
      }
      if (data.auto_submitted?.length > 0) {
        toast.success(`Default code auto-submitted for: ${data.auto_submitted.join(', ')}`);
      }
      if (data.auto_added?.length > 0) {
        toast.success(`Auto-added participants: ${data.auto_added.join(', ')}`);
      }
      if (data.offline_skipped?.length > 0) {
        toast(`Auto-submit skipped (offline): ${data.offline_skipped.join(', ')}`);
      }
      if (data.online_check_failed) {
        toast.error('Online check failed — auto-submission skipped for safety');
      }
      return data;
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setActionLoading(null);
    }
  };

  const startCoding = (roundNumber: number) => doAction('start_coding_phase', { round_number: roundNumber });
  const lockSubs = () => doAction('lock_submissions');
  const startMatches = (roundNumber: number) => doAction('start_matches_phase', { round_number: roundNumber });
  const autoGenMatches = (roundNumber: number) => doAction('auto_generate_matches', { round_number: roundNumber });
  const advancePhase = () => doAction('advance_phase');
  const refreshParticipants = async () => {
    const data = await doAction('refresh_participants');
    if (data?.refreshed !== undefined) {
      const msg = [
        data.refreshed > 0 ? `${data.refreshed} bot code updates` : '',
        data.added > 0 ? `${data.added} new participants added` : '',
      ].filter(Boolean).join(' and ');
      toast.success(msg || 'Participants up to date');
    }
  };

  const drawRandomDraft = () => {
    if (!currentRoundObj) return;
    if (draftPool.length === 0) {
      toast.error('No available participants in this pool.');
      return;
    }
    const safeCount = Math.max(1, Math.min(randomDraftCount, draftPool.length));
    if (safeCount < randomDraftCount) {
      toast(`Only ${draftPool.length} available — picking ${safeCount}.`);
    }
    const selectedParticipants = sampleRandom(draftPool, safeCount);
    const drafted = selectedParticipants.map(p => ({
      participant: p,
      randomName: generateRandomBotName(),
    }));
    setRandomDraft(drafted);
  };

  const placeDraftParticipant = async (originalSubmissionId: string, matchId: string, randomName: string) => {
    await addToMatchAction(currentRound, matchId, originalSubmissionId, 'add_draft_to_match', randomName);
    setRandomDraft(prev => prev.filter(d => d.participant.submission_id !== originalSubmissionId));
  };

  useEffect(() => {
    if (!activeTournament) {
      setRandomDraft([]);
      return;
    }
    const phase = activeTournament.competition_phase ?? 'setup';
    const roundNumber = phase.includes('1') ? 1 : phase.includes('2') ? 2 : phase.includes('3') ? 3 : 0;
    const roundObj = activeTournament.rounds.find(r => r.round_number === roundNumber);
    if (!roundObj) {
      setRandomDraft([]);
      return;
    }
    const assigned = new Set(roundObj.matches.flatMap(m => m.participants));
    const eligibleIds = new Set(
      activeTournament.participants
        .filter(p => p.bracket !== 'eliminated')
        .map(p => p.submission_id),
    );
    const unassignedIds = new Set(
      activeTournament.participants
        .filter(p => p.bracket !== 'eliminated' && !assigned.has(p.submission_id))
        .map(p => p.submission_id),
    );
    const allowedIds = randomDraftOnlyUnassigned ? unassignedIds : eligibleIds;
    setRandomDraft(prev => prev.filter(d => allowedIds.has(d.participant.submission_id)));
  }, [activeTournament, randomDraftOnlyUnassigned]);

  // Manual match management
  const createMatch = (roundNumber: number) => doAction('create_match', { round_number: roundNumber });
  const deleteMatchAction = (roundNumber: number, matchId: string) => {
    if (!confirm('Delete this match?')) return;
    doAction('delete_match', { round_number: roundNumber, match_id: matchId });
  };
  const addToMatchAction = async (roundNumber: number, matchId: string, submissionId: string, actionType: string = 'add_to_match', participantName: string = '') => {
    const payload: any = { round_number: roundNumber, match_id: matchId, submission_id: submissionId };
    if (actionType === 'add_draft_to_match') {
      payload.participant_name = participantName;
    }
    await doAction(actionType, payload);
    setAddingToMatch(null);
  };
  const removeFromMatchAction = (roundNumber: number, matchId: string, submissionId: string) => {
    doAction('remove_from_match', { round_number: roundNumber, match_id: matchId, submission_id: submissionId });
  };
  const resetMatchAction = async (roundNumber: number, matchId: string) => {
    if (!confirm('Reset this match to pending? This will clear results.')) return;
    await doAction('reset_match', { round_number: roundNumber, match_id: matchId });
  };

  // ── Manual Control Actions ──
  const rollbackRound = async (roundNumber: number) => {
    const t = activeTournament;
    const msg = t?.status === 'completed'
      ? `Rollback Round ${roundNumber}? This will clear round ${roundNumber} and restore to the previous round's bracket state.`
      : `Rollback Round ${roundNumber}? This will restart the round.`;
    if (!confirm(msg)) return;
    await doAction('rollback_round', { round_number: roundNumber });
  };

  const editMatchParticipants = async (roundNumber: number, matchId: string, participants: string[]) => {
    await doAction('edit_match_participants', { round_number: roundNumber, match_id: matchId, participants });
  };

  const editMatchAdvances = async (roundNumber: number, matchId: string, winnersCount: number, losersCount: number) => {
    await doAction('edit_match_advances', { round_number: roundNumber, match_id: matchId, advance_winners: winnersCount, advance_losers: losersCount });
  };

  const removeParticipantFully = async (submissionId: string) => {
    if (!confirm(`Remove this participant from tournament? This cannot be undone.`)) return;
    await doAction('remove_participant_from_tournament', { submission_id: submissionId });
  };

  const saveRoundConfigs = async () => {
    await doAction('update_round_config', { round_configs: editConfigs });
    setEditingConfig(false);
    toast.success('Round config updated');
  };

  const resolveLiveEventFlags = (roundNumber?: number, frames?: any[]): ReplayLiveEventFlags => {
    const explicitDebug = viewingMatch?.live_event_debug;
    if (explicitDebug && typeof explicitDebug === 'object') {
      const inferredType: 'pulse' | 'bomb' | 'lava' | 'unknown' =
        explicitDebug.type && explicitDebug.type !== 'none'
          ? explicitDebug.type
          : (explicitDebug.bombSpawnsTriggered ?? 0) > 0
            ? 'bomb'
            : explicitDebug.lavaActivatedTurn != null
              ? 'lava'
              : (explicitDebug.pulseBurstsTriggered ?? 0) > 0
                ? 'pulse'
                : 'unknown';
      const inferredStart =
        explicitDebug.startTurn ??
        (inferredType === 'lava' ? explicitDebug.lavaActivatedTurn : undefined) ??
        (inferredType === 'bomb' ? explicitDebug.bombSpawnTurns?.[0] : undefined) ??
        0;
      const inferredEnd =
        explicitDebug.endTurn ??
        (inferredType === 'lava' ? (explicitDebug.lavaEndedTurn ?? undefined) : undefined);
      return {
        lavaEventActive: inferredType === 'lava',
        tntEventActive: inferredType === 'bomb',
        liveEventStartTurn: inferredStart,
        liveEventEndTurn: inferredEnd,
        eventType: inferredType,
      };
    }

    if (roundNumber && roundNumber >= 1 && roundNumber <= 3) {
      const rules = getRoundGameplayRules(roundNumber);
      const liveEventEndTurn =
        rules.lavaEventDurationTurns != null
          ? rules.liveEventStartDelayTurns + rules.lavaEventDurationTurns
          : undefined;
      return {
        lavaEventActive: rules.liveEvent === 'lava',
        tntEventActive: rules.liveEvent === 'bomb',
        liveEventStartTurn: rules.liveEventStartDelayTurns,
        liveEventEndTurn,
        eventType: rules.liveEvent === 'none' ? 'unknown' : rules.liveEvent,
      };
    }

    let sawLava = false;
    let firstLavaTurn: number | null = null;
    let lastLavaTurn: number | null = null;
    let firstBombTurn: number | null = null;
    if (Array.isArray(frames)) {
      for (const frame of frames) {
        const events = frame?.events;
        if (!Array.isArray(events)) continue;
        for (const evt of events) {
          if (evt?.type === 'bomb_spawn' || evt?.type === 'bomb_explode') {
            if (firstBombTurn == null) firstBombTurn = frame?.turn ?? 0;
          }
          if (evt?.attacker === 'floor_is_lava') {
            sawLava = true;
            if (firstLavaTurn == null) firstLavaTurn = frame?.turn ?? 0;
            lastLavaTurn = frame?.turn ?? 0;
          }
        }
      }
    }
    const liveEventStartTurn = firstBombTurn ?? firstLavaTurn ?? 0;
    const liveEventEndTurn = lastLavaTurn ?? undefined;
    return {
      lavaEventActive: sawLava,
      tntEventActive: firstBombTurn != null,
      liveEventStartTurn,
      liveEventEndTurn,
      eventType: firstBombTurn != null ? 'bomb' : sawLava ? 'lava' : 'unknown',
    };
  };

  const moveParticipant = async (subId: string, fromMatchId: string, toMatchId: string) => {
    const phase = activeTournament?.competition_phase ?? '';
    const roundNumber = phase.includes('1') ? 1 : phase.includes('2') ? 2 : 3;
    await doAction('move_participant', {
      round_number: roundNumber,
      submission_id: subId,
      from_match_id: fromMatchId,
      to_match_id: toMatchId,
    });
    setMovingParticipant(null);
  };

  const fetchDebugLog = async (matchId: string, roundNumber?: number, silent = false) => {
    if (!token || !activeTournament || !matchId) return;
    if (debugLogCache[matchId]) return;
    setLoadingDebugLogMatchId(matchId);
    try {
      const qs = new URLSearchParams({ match_id: matchId });
      if (typeof roundNumber === 'number') {
        qs.set('round_number', String(roundNumber));
      }
      const res = await fetch(`/api/admin/tournaments/${activeTournament.id}/debug?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Debug log not found');
      setDebugLogCache(prev => ({ ...prev, [matchId]: data.debug_log }));
      if (!silent) toast.success('Debug log loaded');
    } catch (e: any) {
      if (!silent) toast.error(`Debug log: ${e.message}`);
    } finally {
      setLoadingDebugLogMatchId(null);
    }
  };

  const runMatch = async (roundNumber: number, matchId: string, advW?: number, advL?: number) => {
    if (!token || !activeTournament) return;
    setRunningMatch(matchId);
    setViewingMatch(null);
    setReplayFrameIndex(0);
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
      const matchData: ReplayViewData = {
        match_id: matchId,
        frames: data.frames,
        results: data.results,
        playback_start: data.playback_start as number | undefined,
        round_number: roundNumber,
        live_event_debug: data.live_event_debug,
        debug_log_path: data.debug_log_path,
      };
      setViewingMatch(matchData);
      setReplayFrameIndex(0);
      setReplayCache(prev => ({ ...prev, [matchId]: matchData }));
      if (typeof data.debug_log_path === 'string' && data.debug_log_path.length > 0) {
        setLatestDebugLogPath(data.debug_log_path);
      }
      void fetchDebugLog(matchId, roundNumber, true);
      await refreshTournament(activeTournament.id);
      toast.success(`Match completed — ${data.total_turns} turns`);
    } catch (e: any) {
      toast.error(e.message);
    }
    setRunningMatch(null);
  };

  const loadReplay = async (matchId: string, roundNumber?: number) => {
    if (replayCache[matchId]) {
      const cached = replayCache[matchId];
      setViewingMatch({
        ...cached,
        match_id: matchId,
        round_number: roundNumber ?? cached.round_number,
      });
      setReplayFrameIndex(0);
      void fetchDebugLog(matchId, roundNumber ?? cached.round_number, true);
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
      const matchData: ReplayViewData = { frames: data.frames, results: data.results, round_number: roundNumber };
      matchData.match_id = matchId;
      matchData.live_event_debug = data.live_event_debug;
      setViewingMatch(matchData);
      setReplayFrameIndex(0);
      setReplayCache(prev => ({ ...prev, [matchId]: matchData }));
      void fetchDebugLog(matchId, roundNumber, true);
    } catch (e: any) {
      toast.error(`Replay: ${e.message}`);
    }
    setLoadingReplay(null);
  };

  const getParticipantName = (subId: string): string => {
    const p = activeTournament?.participants.find(p => p.submission_id === subId);
    if (p) return p.bot_name || p.username || 'unknown';
    return subId.slice(0, 8);
  };

  const getParticipantBotName = (subId: string): string => {
    const p = activeTournament?.participants.find(p => p.submission_id === subId);
    return p?.bot_name ?? 'unknown';
  };

  const replayLiveEvent = resolveLiveEventFlags(viewingMatch?.round_number, viewingMatch?.frames);
  const replayTurn = viewingMatch?.frames?.[replayFrameIndex]?.turn ?? 0;
  const replayTimestamp = formatReplayTimestamp(replayTurn);
  const replayEventActive =
    replayTurn >= replayLiveEvent.liveEventStartTurn &&
    (replayLiveEvent.liveEventEndTurn == null || replayTurn <= replayLiveEvent.liveEventEndTurn);
  const visibleDebugLogPath = viewingMatch?.debug_log_path ?? latestDebugLogPath;
  const currentDebugLog = viewingMatch?.match_id ? debugLogCache[viewingMatch.match_id] : null;

  const toFileUrl = (localPath: string): string => {
    const slashNormalized = localPath.replace(/\\/g, '/');
    if (/^[A-Za-z]:\//.test(slashNormalized)) {
      return `file:///${slashNormalized}`;
    }
    return `file://${slashNormalized}`;
  };

  const openDebugLog = () => {
    if (!visibleDebugLogPath) {
      toast.error('No debug log path available yet');
      return;
    }
    if (visibleDebugLogPath.startsWith('mongo:')) {
      if (viewingMatch?.match_id) {
        void fetchDebugLog(viewingMatch.match_id, viewingMatch.round_number);
      } else {
        toast.error('No current match selected for debug fetch');
      }
      return;
    }
    const opened = window.open(toFileUrl(visibleDebugLogPath), '_blank', 'noopener,noreferrer');
    if (!opened) {
      toast.error('Could not open file directly. Use Copy Path.');
    }
  };

  const copyDebugLogPath = async () => {
    if (!visibleDebugLogPath) {
      toast.error('No debug log path available yet');
      return;
    }
    try {
      await navigator.clipboard.writeText(visibleDebugLogPath);
      toast.success('Debug log path copied');
    } catch {
      toast.error('Clipboard copy failed');
    }
  };

  const copyDebugLogJson = async () => {
    if (!currentDebugLog) {
      toast.error('No debug log loaded yet');
      return;
    }
    try {
      await navigator.clipboard.writeText(JSON.stringify(currentDebugLog, null, 2));
      toast.success('Debug log JSON copied');
    } catch {
      toast.error('Clipboard copy failed');
    }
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
            Competition Manager
          </h1>
        </div>

        {/* Create Competition */}
        <div className="bg-mc-cobble mc-block-border p-6 mb-6">
          <h2 className="font-pixel text-sm text-mc-textPrimary mb-4 flex items-center gap-2">
            <Plus className="w-4 h-4 text-mc-grass" /> Create Competition
          </h2>
          <div className="flex flex-wrap gap-3 items-end mb-4">
            <div>
              <label className="block font-pixel text-xs text-mc-textMuted mb-1">Name</label>
              <input
                value={newName}
                onChange={e => setNewName(e.target.value)}
                className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-sm px-3 py-2 w-64 focus:outline-none focus:shadow-mc-glow"
                placeholder="e.g. BotBattle Championship"
              />
            </div>
            <div>
              <label className="block font-pixel text-xs text-mc-textMuted mb-1">Players/Match</label>
              <input
                type="number" min={2} max={50} value={newPPM}
                onChange={e => setNewPPM(Number(e.target.value))}
                className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-sm px-3 py-2 w-24 focus:outline-none focus:shadow-mc-glow"
              />
            </div>
          </div>

          {/* Round Configs */}
          <h3 className="font-pixel text-xs text-mc-textMuted mb-2">Round Configuration</h3>
          <div className="space-y-2 mb-4">
            {roundConfigs.map((rc, i) => (
              <div key={rc.round_number} className="bg-mc-stone mc-block-border p-3 grid grid-cols-2 md:grid-cols-5 gap-2 items-end">
                <div className="font-pixel text-xs text-mc-grass">Round {rc.round_number}</div>
                <div>
                  <label className="block text-xs text-mc-textMuted mb-0.5">Code Time (min)</label>
                  <input type="number" min={1} max={60} value={rc.coding_time_minutes}
                    onChange={e => {
                      const v = [...roundConfigs];
                      v[i] = { ...v[i], coding_time_minutes: Number(e.target.value) };
                      setRoundConfigs(v);
                    }}
                    className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-xs px-2 py-1 w-full focus:outline-none" />
                </div>
                <div>
                  <label className="block text-xs text-mc-textMuted mb-0.5">Match Time (sec)</label>
                  <input type="number" min={30} max={600} value={rc.target_playback_seconds}
                    onChange={e => {
                      const v = [...roundConfigs];
                      v[i] = { ...v[i], target_playback_seconds: Number(e.target.value) };
                      setRoundConfigs(v);
                    }}
                    className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-xs px-2 py-1 w-full focus:outline-none" />
                </div>
                <div>
                  <label className="block text-xs text-mc-textMuted mb-0.5">Winners/Match</label>
                  <input type="number" min={1} max={50} value={rc.winners_per_match}
                    onChange={e => {
                      const v = [...roundConfigs];
                      v[i] = { ...v[i], winners_per_match: Number(e.target.value) };
                      setRoundConfigs(v);
                    }}
                    className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-xs px-2 py-1 w-full focus:outline-none" />
                </div>
                <div>
                  <label className="block text-xs text-mc-textMuted mb-0.5">Losers/Match</label>
                  <input type="number" min={0} max={50} value={rc.losers_per_match}
                    onChange={e => {
                      const v = [...roundConfigs];
                      v[i] = { ...v[i], losers_per_match: Number(e.target.value) };
                      setRoundConfigs(v);
                    }}
                    className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-xs px-2 py-1 w-full focus:outline-none" />
                </div>
              </div>
            ))}
          </div>

          <button
            onClick={handleCreate}
            disabled={creating || !newName.trim()}
            className="mc-btn mc-btn-gold flex items-center gap-2 disabled:opacity-50"
          >
            {creating ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            Create Competition
          </button>
        </div>

        {/* Competition List */}
        {loading ? (
          <div className="flex flex-col items-center gap-4 py-12">
            <div className="font-pixel text-mc-grass text-sm animate-pulse">Loading...</div>
          </div>
        ) : tournaments.length === 0 ? (
          <div className="bg-mc-cobble mc-block-border text-center py-12 text-mc-textMuted">
            <Trophy className="w-12 h-12 mx-auto mb-3 opacity-30" />
            <p className="font-mono">No competitions yet. Create one above.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {tournaments.map(t => (
              <div key={t.id} className="bg-mc-stone mc-block-border p-4 flex items-center gap-4 hover:shadow-mc-glow transition-all cursor-pointer"
                onClick={() => { setActiveTournament(t); refreshTournament(t.id); }}>
                <Trophy className={`w-5 h-5 flex-shrink-0 ${t.status === 'completed' ? 'text-mc-gold' :
                  t.status === 'in_progress' ? 'text-mc-grass' : 'text-mc-textMuted'
                  }`} />
                <div className="flex-1 min-w-0">
                  <div className="font-pixel text-xs text-mc-textPrimary">{t.name}</div>
                  <div className="text-xs text-mc-textMuted font-mono flex gap-3">
                    <span>{t.participants?.length ?? 0} participants</span>
                    <span>{t.competition_phase?.replace(/_/g, ' ') ?? 'setup'}</span>
                  </div>
                </div>
                <span className={`font-pixel text-xs px-2 py-0.5 mc-block-border ${t.competition_phase === 'completed' ? 'bg-mc-black text-mc-grass' :
                  t.status === 'in_progress' ? 'bg-mc-black text-mc-gold' :
                    'bg-mc-black text-mc-textMuted'
                  }`}>{(t.competition_phase ?? 'setup').replace(/_/g, ' ').toUpperCase()}</span>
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

  // ─── Active Competition Detail View ────────────────────────
  const t = activeTournament;
  const phase = t.competition_phase ?? 'setup';
  const currentRound = phase.includes('1') ? 1 : phase.includes('2') ? 2 : phase.includes('3') ? 3 : 0;
  const isCoding = phase.endsWith('_coding');
  const isMatches = phase.endsWith('_matches');
  const bracketCounts = {
    pending: t.participants.filter(p => p.bracket === 'pending').length,
    winners: t.participants.filter(p => p.bracket === 'winners').length,
    losers: t.participants.filter(p => p.bracket === 'losers').length,
    eliminated: t.participants.filter(p => p.bracket === 'eliminated').length,
  };
  const currentRoundConfig = t.round_configs?.find(rc => rc.round_number === currentRound);
  const currentRoundObj = t.rounds.find(r => r.round_number === currentRound);
  const allMatchesDone = currentRoundObj?.matches.every(m => m.status === 'completed') ?? false;
  const participantBracketMap = new Map(t.participants.map(p => [p.submission_id, p.bracket]));
  const getMatchBracketType = (match: TournamentMatch): 'winners' | 'losers' | 'mixed' => {
    let winnersCount = 0;
    let losersCount = 0;
    for (const subId of match.participants) {
      const bracket = participantBracketMap.get(subId);
      if (bracket === 'winners') winnersCount += 1;
      if (bracket === 'losers') losersCount += 1;
    }
    if (winnersCount > 0 && losersCount === 0) return 'winners';
    if (losersCount > 0 && winnersCount === 0) return 'losers';
    if (winnersCount >= losersCount) return 'winners';
    if (losersCount > winnersCount) return 'losers';
    return 'mixed';
  };

  const assignedIds = new Set(currentRoundObj?.matches.flatMap(m => m.participants) ?? []);
  const unassignedParticipants = currentRoundObj
    ? t.participants.filter(p => p.bracket !== 'eliminated' && !assignedIds.has(p.submission_id))
    : [];
  const eligibleParticipants = t.participants.filter(p => p.bracket !== 'eliminated');
  const draftBasePool = randomDraftOnlyUnassigned ? unassignedParticipants : eligibleParticipants;
  const draftPool = currentRound === 2 && randomDraftBracket !== 'all'
    ? draftBasePool.filter(p => p.bracket === randomDraftBracket)
    : draftBasePool;
  const draftMatchOptions = currentRoundObj
    ? currentRoundObj.matches
      .map((match, idx) => ({ match, index: idx + 1 }))
      .filter(({ match }) => match.status === 'pending')
      .filter(({ match }) => {
        if (currentRound !== 2 || randomDraftBracket === 'all') return true;
        return getMatchBracketType(match) === randomDraftBracket;
      })
    : [];

  return (
    <div className="max-w-[1600px] mx-auto px-4 py-6 font-mono">
      {/* Header */}
      <div className="flex items-center gap-3 mb-4">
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
        <span className={`font-pixel text-xs px-2 py-1 mc-block-border bg-mc-black ${phase === 'completed' ? 'text-mc-grass' : 'text-mc-gold'
          }`}>{phase.replace(/_/g, ' ').toUpperCase()}</span>
        <button
          onClick={() => refreshTournament(t.id)}
          className="mc-block-border bg-mc-stone p-2 text-mc-textMuted hover:text-mc-textPrimary hover:shadow-mc-glow transition-all"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>

      {/* ── Phase Progress Bar ── */}
      <div className="bg-mc-cobble mc-block-border p-3 mb-4">
        <div className="flex items-center gap-1 text-xs font-pixel">
          {['setup', 'R1 Code', 'R1 Match', 'R2 Code', 'R2 Match', 'R3 Code', 'R3 Match', 'Done'].map((label, i) => {
            const phases = ['setup', 'round_1_coding', 'round_1_matches', 'round_2_coding', 'round_2_matches', 'round_3_coding', 'round_3_matches', 'completed'];
            const idx = phases.indexOf(phase);
            const isActive = i === idx;
            const isDone = i < idx;
            return (
              <div key={label} className="flex items-center gap-1">
                {i > 0 && <ArrowRight className={`w-3 h-3 ${isDone ? 'text-mc-grass' : 'text-mc-cobbleLight'}`} />}
                <span className={`px-1.5 py-0.5 mc-block-border ${isActive ? 'bg-mc-gold text-mc-black' :
                  isDone ? 'bg-mc-grass/20 text-mc-grass' :
                    'bg-mc-black text-mc-cobbleLight'
                  }`}>{label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* ── SETUP PHASE ── */}
      {phase === 'setup' && (
        <div className="space-y-4">
          {/* Participants */}
          <div className="bg-mc-cobble mc-block-border overflow-hidden">
            <div className="px-4 py-3 bg-mc-black border-b-2 border-mc-grass flex items-center justify-between">
              <h2 className="font-pixel text-xs text-mc-grass flex items-center gap-2">
                <Users className="w-4 h-4" /> Participants ({t.participants.length})
              </h2>
              <button onClick={addAllActive} disabled={actionLoading === 'add_all'}
                className="mc-btn !py-1 !px-2 !text-xs flex items-center gap-1">
                {actionLoading === 'add_all' ? <RefreshCw className="w-3 h-3 animate-spin" /> : <UserPlus className="w-3 h-3" />}
                Add All Active
              </button>
            </div>
            <div className="px-4 py-2 bg-mc-stone border-b border-mc-cobbleLight/30 flex items-center justify-between text-xs text-mc-textMuted">
              <span>
                Active submissions: {submissionsTotal} • Page {submissionsPage}/{submissionsTotalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => goToSubmissionsPage(submissionsPage - 1)}
                  disabled={submissionsLoading || submissionsPage <= 1}
                  className="mc-btn !py-0.5 !px-2 !text-xs disabled:opacity-50"
                >
                  Prev
                </button>
                <button
                  onClick={() => goToSubmissionsPage(submissionsPage + 1)}
                  disabled={submissionsLoading || submissionsPage >= submissionsTotalPages}
                  className="mc-btn !py-0.5 !px-2 !text-xs disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
            <div className="max-h-[400px] overflow-y-auto">
              {t.participants.length === 0 ? (
                <div className="px-4 py-8 text-center text-mc-textMuted text-sm">
                  No participants. Click &quot;Add All Active&quot; to import active bots.
                </div>
              ) : (
                t.participants.map((p, i) => (
                  <div key={p.submission_id} className={`px-3 py-2 flex items-center gap-2 ${i % 2 === 0 ? 'bg-mc-cobble' : 'bg-mc-stone'}`}>
                    <img
                      src={getBotSpritePath(p.bot_name ?? 'unknown')}
                      alt={p.bot_name ?? 'unknown'}
                      width={22}
                      height={22}
                      style={{ imageRendering: 'pixelated' }}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-mono text-mc-textPrimary truncate">{p.bot_name}</div>
                      <div className="text-xs text-mc-textMuted">{p.username}</div>
                    </div>
                    <button onClick={() => removeParticipant(p.submission_id)}
                      className="text-mc-cobbleLight hover:text-mc-redstone transition-colors">
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Round Config Summary (editable) */}
          <div className="bg-mc-cobble mc-block-border p-4">
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-pixel text-xs text-mc-textMuted flex items-center gap-2">
                <Settings className="w-3 h-3" /> Round Configuration
              </h3>
              {!editingConfig ? (
                <button onClick={() => { setEditConfigs(t.round_configs ?? roundConfigs); setEditingConfig(true); }}
                  className="mc-btn !py-1 !px-2 !text-xs flex items-center gap-1">
                  <Edit3 className="w-3 h-3" /> Edit
                </button>
              ) : (
                <div className="flex gap-2">
                  <button onClick={() => setEditingConfig(false)}
                    className="mc-btn mc-btn-red !py-1 !px-2 !text-xs">Cancel</button>
                  <button onClick={saveRoundConfigs} disabled={!!actionLoading}
                    className="mc-btn mc-btn-gold !py-1 !px-2 !text-xs flex items-center gap-1">
                    <Save className="w-3 h-3" /> Save
                  </button>
                </div>
              )}
            </div>
            {!editingConfig ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                {(t.round_configs ?? roundConfigs).map(rc => (
                  <div key={rc.round_number} className="bg-mc-stone mc-block-border p-2 text-xs">
                    <div className="font-pixel text-mc-grass mb-1">Round {rc.round_number}</div>
                    <div className="text-mc-textMuted">
                      Code: {rc.coding_time_minutes}min · Match: {rc.target_playback_seconds}s · W:{rc.winners_per_match} L:{rc.losers_per_match}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                {editConfigs.map((rc, i) => (
                  <div key={rc.round_number} className="bg-mc-stone mc-block-border p-3 grid grid-cols-2 md:grid-cols-5 gap-2 items-end">
                    <div className="font-pixel text-xs text-mc-grass">Round {rc.round_number}</div>
                    <div>
                      <label className="block text-xs text-mc-textMuted mb-0.5">Code Time (min)</label>
                      <input type="number" min={1} max={60} value={rc.coding_time_minutes}
                        onChange={e => { const v = [...editConfigs]; v[i] = { ...v[i], coding_time_minutes: Number(e.target.value) }; setEditConfigs(v); }}
                        className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-xs px-2 py-1 w-full focus:outline-none" />
                    </div>
                    <div>
                      <label className="block text-xs text-mc-textMuted mb-0.5">Match Time (sec)</label>
                      <input type="number" min={30} max={600} value={rc.target_playback_seconds}
                        onChange={e => { const v = [...editConfigs]; v[i] = { ...v[i], target_playback_seconds: Number(e.target.value) }; setEditConfigs(v); }}
                        className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-xs px-2 py-1 w-full focus:outline-none" />
                    </div>
                    <div>
                      <label className="block text-xs text-mc-textMuted mb-0.5">Winners/Match</label>
                      <input type="number" min={1} max={50} value={rc.winners_per_match}
                        onChange={e => { const v = [...editConfigs]; v[i] = { ...v[i], winners_per_match: Number(e.target.value) }; setEditConfigs(v); }}
                        className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-xs px-2 py-1 w-full focus:outline-none" />
                    </div>
                    <div>
                      <label className="block text-xs text-mc-textMuted mb-0.5">Losers/Match</label>
                      <input type="number" min={0} max={50} value={rc.losers_per_match}
                        onChange={e => { const v = [...editConfigs]; v[i] = { ...v[i], losers_per_match: Number(e.target.value) }; setEditConfigs(v); }}
                        className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-xs px-2 py-1 w-full focus:outline-none" />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Start Competition Button */}
          <button
            onClick={() => startCoding(1)}
            disabled={!!actionLoading}
            className="mc-btn mc-btn-gold w-full flex items-center justify-center gap-2 py-3 text-sm disabled:opacity-50"
          >
            {actionLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            Start Competition — Begin Round 1 Coding
          </button>
        </div>
      )}

      {/* ── CODING PHASE ── */}
      {isCoding && (
        <div className="space-y-4">
          {/* Big Timer */}
          <div className="bg-mc-black mc-block-border p-8 text-center">
            <div className="font-pixel text-xs text-mc-textMuted mb-2">Round {currentRound} — Coding Phase</div>
            <div className={`font-pixel text-6xl mb-4 ${codingTimeLeft === '00:00' ? 'text-mc-redstone animate-pulse' : 'text-mc-gold'
              }`}>
              {codingTimeLeft || '--:--'}
            </div>
            <div className="flex justify-center gap-3">
              <button onClick={lockSubs} disabled={!!actionLoading || t.submissions_locked === true}
                className="mc-btn mc-btn-red flex items-center gap-2 disabled:opacity-50">
                {actionLoading === 'lock_submissions' ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                {t.submissions_locked ? 'Submissions Locked' : 'Lock Submissions Now'}
              </button>
              {t.submissions_locked && (
                <button onClick={() => startMatches(currentRound)} disabled={!!actionLoading}
                  className="mc-btn mc-btn-gold flex items-center gap-2 disabled:opacity-50">
                  {actionLoading === 'start_matches_phase' ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ArrowRightCircle className="w-4 h-4" />}
                  Proceed to Matches
                </button>
              )}
              {(t.status === 'completed' || currentRound > 1) && (
                <button onClick={() => rollbackRound(currentRound)} disabled={!!actionLoading}
                  className="mc-btn mc-btn-redstone flex items-center gap-2 disabled:opacity-50">
                  <RotateCcw className="w-4 h-4" /> {t.status === 'completed' ? `Rollback Round ${currentRound}` : `Rollback to Round ${currentRound - 1}`}
                </button>
              )}
            </div>
            {codingTimeLeft === '00:00' && !t.submissions_locked && (
              <p className="font-pixel text-xs text-mc-redstone mt-3 animate-pulse">
                Time is up! Lock submissions to proceed.
              </p>
            )}
          </div>

          {/* Submission Tracker */}
          <div className="bg-mc-cobble mc-block-border p-4">
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-pixel text-xs text-mc-textMuted flex items-center gap-2">
                <Users className="w-3 h-3" /> Participants ({t.participants.filter(p => p.bracket !== 'eliminated').length})
              </h3>
              <div className="flex gap-2">
                <button onClick={refreshParticipants} disabled={!!actionLoading}
                  className="mc-btn !py-1 !px-2 !text-xs flex items-center gap-1 disabled:opacity-50">
                  <RefreshCw className={`w-3 h-3 ${actionLoading === 'refresh_participants' ? 'animate-spin' : ''}`} />
                  Refresh Submissions
                </button>
              </div>
            </div>
            <p className="text-xs text-mc-textMuted mb-2">Players are writing and submitting code. Click &quot;Refresh Submissions&quot; to see latest submissions.</p>
            <div className="max-h-[300px] overflow-y-auto">
              {t.participants.filter(p => p.bracket !== 'eliminated').map((p, i) => (
                <div key={p.submission_id} className={`px-3 py-1.5 flex items-center gap-2 ${i % 2 === 0 ? 'bg-mc-cobble' : 'bg-mc-stone'}`}>
                  <img
                    src={getBotSpritePath(p.bot_name ?? 'unknown')}
                    alt={p.bot_name ?? 'unknown'}
                    width={20}
                    height={20}
                    style={{ imageRendering: 'pixelated' }}
                  />
                  <div className="flex-1 min-w-0">
                    <span className="text-xs font-mono text-mc-textPrimary truncate">{p.bot_name || p.username || 'unknown'}</span>
                  </div>
                  <button onClick={() => removeParticipant(p.submission_id)}
                    className="text-mc-cobbleLight hover:text-mc-redstone transition-colors" title="Remove from competition">
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── MATCHES PHASE ── */}
      {isMatches && (
        <div className="space-y-4">
          {/* Bracket Summary */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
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
              <div className="font-pixel text-xs text-mc-dirt mb-1">Losers</div>
              <div className="text-2xl font-pixel text-mc-dirt">{bracketCounts.losers}</div>
            </div>
            <div className="bg-mc-cobble mc-block-border p-3 text-center border-l-4 border-l-mc-redstone">
              <div className="font-pixel text-xs text-mc-redstone mb-1 flex items-center justify-center gap-1">
                <Skull className="w-3 h-3" /> Eliminated
              </div>
              <div className="text-2xl font-pixel text-mc-redstone">{bracketCounts.eliminated}</div>
            </div>
          </div>

          {/* Auto Generate + Match Controls */}
          <div className="flex items-center gap-2 flex-wrap">
            {!currentRoundObj && (
              <button onClick={() => autoGenMatches(currentRound)} disabled={!!actionLoading}
                className="mc-btn mc-btn-gold flex items-center gap-2 disabled:opacity-50">
                {actionLoading === 'auto_generate_matches' ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Shuffle className="w-4 h-4" />}
                Auto-Generate Round {currentRound} Matches
              </button>
            )}
            {currentRoundObj && !allMatchesDone && (
              <>
                <button onClick={() => autoGenMatches(currentRound)} disabled={!!actionLoading}
                  className="mc-btn flex items-center gap-2 disabled:opacity-50">
                  {actionLoading === 'auto_generate_matches' ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Shuffle className="w-3 h-3" />}
                  Regenerate Matches
                </button>
                <button onClick={() => createMatch(currentRound)} disabled={!!actionLoading}
                  className="mc-btn flex items-center gap-2 disabled:opacity-50">
                  <Plus className="w-3 h-3" /> Add Empty Match
                </button>
              </>
            )}
            {currentRoundObj && (t.status === 'completed' || currentRound > 1) && (
              <button onClick={() => rollbackRound(currentRound)} disabled={!!actionLoading}
                className="mc-btn mc-btn-redstone flex items-center gap-2 disabled:opacity-50">
                <RotateCcw className="w-3 h-3" /> {t.status === 'completed' ? `Rollback Round ${currentRound}` : `Rollback to Round ${currentRound - 1}`}
              </button>
            )}
            {allMatchesDone && currentRound < 3 && (
              <button onClick={() => startCoding(currentRound + 1)} disabled={!!actionLoading}
                className="mc-btn mc-btn-gold flex items-center gap-2 disabled:opacity-50">
                {actionLoading === 'start_coding_phase' ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ArrowRightCircle className="w-4 h-4" />}
                Start Round {currentRound + 1} Coding
              </button>
            )}
            {allMatchesDone && currentRound === 3 && (
              <button onClick={advancePhase} disabled={!!actionLoading}
                className="mc-btn mc-btn-gold flex items-center gap-2 disabled:opacity-50">
                {actionLoading === 'advance_phase' ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Trophy className="w-4 h-4" />}
                Complete Competition
              </button>
            )}
          </div>

          {currentRoundObj && (
            <div className="bg-mc-stone mc-block-border p-3">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-pixel text-xs text-mc-textMuted flex items-center gap-2">
                  <Shuffle className="w-3 h-3" /> Random Draft (manual placement)
                </h3>
                <span className="text-xs text-mc-textMuted">Pool: {draftPool.length} available</span>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <div>
                  <label className="block text-xs text-mc-textMuted mb-0.5">Pick count</label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={randomDraftCount}
                    onChange={e => setRandomDraftCount(Math.max(1, Number(e.target.value) || 1))}
                    className="w-24 bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-xs px-2 py-1"
                  />
                </div>
                <label className="text-xs text-mc-textMuted flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={randomDraftOnlyUnassigned}
                    onChange={e => setRandomDraftOnlyUnassigned(e.target.checked)}
                  />
                  Only unassigned
                </label>
                {currentRound === 2 && (
                  <div>
                    <label className="block text-xs text-mc-textMuted mb-0.5">Bracket pool</label>
                    <select
                      value={randomDraftBracket}
                      onChange={e => setRandomDraftBracket(e.target.value as 'all' | 'winners' | 'losers')}
                      className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-xs px-2 py-1"
                    >
                      <option value="all">All eligible</option>
                      <option value="winners">Winners</option>
                      <option value="losers">Losers</option>
                    </select>
                  </div>
                )}
                <button
                  onClick={drawRandomDraft}
                  disabled={draftPool.length === 0}
                  className="mc-btn mc-btn-gold !py-1 !px-3 !text-xs flex items-center gap-1 disabled:opacity-50"
                >
                  <Shuffle className="w-3 h-3" /> Pick Random
                </button>
                {randomDraft.length > 0 && (
                  <button
                    onClick={() => setRandomDraft([])}
                    className="mc-btn mc-btn-red !py-1 !px-2 !text-xs"
                  >
                    Clear Draft
                  </button>
                )}
              </div>
              <p className="text-xs text-mc-textMuted mt-2">
                Uses current participants. Enable &quot;Only unassigned&quot; to avoid moving bots already in matches.
              </p>

              {randomDraft.length > 0 && (
                <div className="mt-3 space-y-2">
                  {randomDraft.map(({ participant: p, randomName }) => (
                    <div key={p.submission_id} className="flex flex-wrap items-center gap-2 bg-mc-black mc-block-border px-2 py-1">
                      <img
                        src={getBotSpritePath(p.bot_name ?? 'unknown')}
                        alt={p.bot_name ?? 'unknown'}
                        width={16}
                        height={16}
                        style={{ imageRendering: 'pixelated' }}
                      />
                      <span className="text-xs font-mono text-mc-textPrimary">{randomName}</span>
                      <span className="text-[10px] text-mc-textMuted italic">({p.username})</span>
                      <span className={`font-pixel text-[10px] ${p.bracket === 'winners' ? 'text-mc-gold' : p.bracket === 'losers' ? 'text-mc-dirt' : 'text-mc-textMuted'}`}>
                        {p.bracket}
                      </span>
                      <div className="flex flex-wrap gap-1 ml-auto">
                        {draftMatchOptions.length === 0 ? (
                          <span className="text-xs text-mc-textMuted italic">No pending matches available</span>
                        ) : (
                          draftMatchOptions.map(({ match, index }) => (
                            <button
                              key={match.match_id}
                              onClick={() => void placeDraftParticipant(p.submission_id, match.match_id, randomName)}
                              className="mc-btn !py-0.5 !px-2 !text-[10px]"
                            >
                              Match {index}
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Participants not in any match (unassigned pool) */}
          {currentRoundObj && unassignedParticipants.length > 0 && (
            <div className="bg-mc-stone mc-block-border p-3">
              <h3 className="font-pixel text-xs text-mc-textMuted mb-2 flex items-center gap-2">
                <Users className="w-3 h-3" /> Unassigned Participants ({unassignedParticipants.length})
              </h3>
              <p className="text-xs text-mc-textMuted mb-2">These participants are not in any match. Use &quot;+ Add&quot; on a match to assign them.</p>
              <div className="flex flex-wrap gap-1.5">
                {unassignedParticipants.map(p => (
                  <span key={p.submission_id} className="font-mono text-xs px-1.5 py-0.5 mc-block-border bg-mc-black text-mc-textMuted">
                    <img
                      src={getBotSpritePath(p.bot_name ?? 'unknown')}
                      alt={p.bot_name ?? 'unknown'}
                      width={16}
                      height={16}
                      style={{ imageRendering: 'pixelated', display: 'inline-block', verticalAlign: 'middle', marginRight: 4 }}
                    />
                    {p.bot_name || p.username || 'unknown'}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Matches */}
          {currentRoundObj ? (
            <div className="space-y-3">
              {currentRound === 2 ? (
                (() => {
                  const winnersMatches = currentRoundObj.matches.filter(m => getMatchBracketType(m) === 'winners');
                  const losersMatches = currentRoundObj.matches.filter(m => getMatchBracketType(m) === 'losers');
                  const mixedMatches = currentRoundObj.matches.filter(m => getMatchBracketType(m) === 'mixed');
                  return (
                    <>
                      <div className="bg-mc-black border-2 border-mc-gold px-4 py-2 flex items-center gap-2">
                        <Crown className="w-4 h-4 text-mc-gold" />
                        <span className="font-pixel text-xs text-mc-gold">ROUND 2 WINNERS BRACKET</span>
                      </div>
                      {winnersMatches.length > 0 ? winnersMatches.map((match, mi) => (
                        <CompMatchCard
                          key={match.match_id}
                          match={match}
                          matchIndex={mi}
                          roundNumber={currentRound}
                          allMatches={currentRoundObj.matches}
                          participants={t.participants}
                          getParticipantName={getParticipantName}
                          runningMatch={runningMatch}
                          loadingReplay={loadingReplay}
                          movingParticipant={movingParticipant}
                          addingToMatch={addingToMatch}
                          actionLoading={actionLoading}
                          onRun={() => runMatch(currentRound, match.match_id,
                            match.advance_winners_override,
                            match.advance_losers_override)}
                          onReplay={() => loadReplay(match.match_id, currentRound)}
                          onStartMove={(subId) => setMovingParticipant({ subId, fromMatchId: match.match_id })}
                          onConfirmMove={(toMatchId) => movingParticipant && moveParticipant(movingParticipant.subId, movingParticipant.fromMatchId, toMatchId)}
                          onCancelMove={() => setMovingParticipant(null)}
                          onDeleteMatch={() => deleteMatchAction(currentRound, match.match_id)}
                          onResetMatch={() => resetMatchAction(currentRound, match.match_id)}
                          onRemoveFromMatch={(subId) => removeFromMatchAction(currentRound, match.match_id, subId)}
                          onToggleAddToMatch={() => setAddingToMatch(addingToMatch === match.match_id ? null : match.match_id)}
                          onAddToMatch={(subId) => addToMatchAction(currentRound, match.match_id, subId)}
                          roundAdvanceWinners={currentRoundObj.advance_winners_count}
                          roundAdvanceLosers={currentRoundObj.advance_losers_count}
                          onBulkSetParticipants={(submissionIds) => editMatchParticipants(currentRound, match.match_id, submissionIds)}
                          onSaveAdvanceCounts={(winnersCount, losersCount) => editMatchAdvances(currentRound, match.match_id, winnersCount, losersCount)}
                          getParticipantBotName={getParticipantBotName}
                        />
                      )) : (
                        <div className="bg-mc-cobble mc-block-border text-center py-4 text-mc-textMuted text-xs">
                          No winners bracket matches detected yet.
                        </div>
                      )}

                      <div className="bg-mc-black border-2 border-mc-dirt px-4 py-2 flex items-center gap-2 mt-2">
                        <Skull className="w-4 h-4 text-mc-dirt" />
                        <span className="font-pixel text-xs text-mc-dirt">ROUND 2 LOSERS BRACKET</span>
                      </div>
                      {losersMatches.length > 0 ? losersMatches.map((match, mi) => (
                        <CompMatchCard
                          key={match.match_id}
                          match={match}
                          matchIndex={mi}
                          roundNumber={currentRound}
                          allMatches={currentRoundObj.matches}
                          participants={t.participants}
                          getParticipantName={getParticipantName}
                          runningMatch={runningMatch}
                          loadingReplay={loadingReplay}
                          movingParticipant={movingParticipant}
                          addingToMatch={addingToMatch}
                          actionLoading={actionLoading}
                          onRun={() => runMatch(currentRound, match.match_id,
                            match.advance_winners_override,
                            match.advance_losers_override)}
                          onReplay={() => loadReplay(match.match_id, currentRound)}
                          onStartMove={(subId) => setMovingParticipant({ subId, fromMatchId: match.match_id })}
                          onConfirmMove={(toMatchId) => movingParticipant && moveParticipant(movingParticipant.subId, movingParticipant.fromMatchId, toMatchId)}
                          onCancelMove={() => setMovingParticipant(null)}
                          onDeleteMatch={() => deleteMatchAction(currentRound, match.match_id)}
                          onResetMatch={() => resetMatchAction(currentRound, match.match_id)}
                          onRemoveFromMatch={(subId) => removeFromMatchAction(currentRound, match.match_id, subId)}
                          onToggleAddToMatch={() => setAddingToMatch(addingToMatch === match.match_id ? null : match.match_id)}
                          onAddToMatch={(subId) => addToMatchAction(currentRound, match.match_id, subId)}
                          roundAdvanceWinners={currentRoundObj.advance_winners_count}
                          roundAdvanceLosers={currentRoundObj.advance_losers_count}
                          onBulkSetParticipants={(submissionIds) => editMatchParticipants(currentRound, match.match_id, submissionIds)}
                          onSaveAdvanceCounts={(winnersCount, losersCount) => editMatchAdvances(currentRound, match.match_id, winnersCount, losersCount)}
                          getParticipantBotName={getParticipantBotName}
                        />
                      )) : (
                        <div className="bg-mc-cobble mc-block-border text-center py-4 text-mc-textMuted text-xs">
                          No losers bracket matches detected yet.
                        </div>
                      )}

                      {mixedMatches.length > 0 && (
                        <>
                          <div className="bg-mc-black border-2 border-mc-cobbleLight px-4 py-2 flex items-center gap-2 mt-2">
                            <Users className="w-4 h-4 text-mc-cobbleLight" />
                            <span className="font-pixel text-xs text-mc-cobbleLight">MIXED / UNCLASSIFIED MATCHES</span>
                          </div>
                          {mixedMatches.map((match, mi) => (
                            <CompMatchCard
                              key={match.match_id}
                              match={match}
                              matchIndex={mi}
                              roundNumber={currentRound}
                              allMatches={currentRoundObj.matches}
                              participants={t.participants}
                              getParticipantName={getParticipantName}
                              runningMatch={runningMatch}
                              loadingReplay={loadingReplay}
                              movingParticipant={movingParticipant}
                              addingToMatch={addingToMatch}
                              actionLoading={actionLoading}
                              onRun={() => runMatch(currentRound, match.match_id,
                                match.advance_winners_override,
                                match.advance_losers_override)}
                              onReplay={() => loadReplay(match.match_id, currentRound)}
                              onStartMove={(subId) => setMovingParticipant({ subId, fromMatchId: match.match_id })}
                              onConfirmMove={(toMatchId) => movingParticipant && moveParticipant(movingParticipant.subId, movingParticipant.fromMatchId, toMatchId)}
                              onCancelMove={() => setMovingParticipant(null)}
                              onDeleteMatch={() => deleteMatchAction(currentRound, match.match_id)}
                              onResetMatch={() => resetMatchAction(currentRound, match.match_id)}
                              onRemoveFromMatch={(subId) => removeFromMatchAction(currentRound, match.match_id, subId)}
                              onToggleAddToMatch={() => setAddingToMatch(addingToMatch === match.match_id ? null : match.match_id)}
                              onAddToMatch={(subId) => addToMatchAction(currentRound, match.match_id, subId)}
                              roundAdvanceWinners={currentRoundObj.advance_winners_count}
                              roundAdvanceLosers={currentRoundObj.advance_losers_count}
                              onBulkSetParticipants={(submissionIds) => editMatchParticipants(currentRound, match.match_id, submissionIds)}
                              onSaveAdvanceCounts={(winnersCount, losersCount) => editMatchAdvances(currentRound, match.match_id, winnersCount, losersCount)}
                              getParticipantBotName={getParticipantBotName}
                            />
                          ))}
                        </>
                      )}
                    </>
                  );
                })()
              ) : (
                currentRoundObj.matches.map((match, mi) => (
                  <CompMatchCard
                    key={match.match_id}
                    match={match}
                    matchIndex={mi}
                    roundNumber={currentRound}
                    allMatches={currentRoundObj.matches}
                    participants={t.participants}
                    getParticipantName={getParticipantName}
                    runningMatch={runningMatch}
                    loadingReplay={loadingReplay}
                    movingParticipant={movingParticipant}
                    addingToMatch={addingToMatch}
                    actionLoading={actionLoading}
                    onRun={() => runMatch(currentRound, match.match_id,
                      match.advance_winners_override,
                      match.advance_losers_override)}
                    onReplay={() => loadReplay(match.match_id, currentRound)}
                    onStartMove={(subId) => setMovingParticipant({ subId, fromMatchId: match.match_id })}
                    onConfirmMove={(toMatchId) => movingParticipant && moveParticipant(movingParticipant.subId, movingParticipant.fromMatchId, toMatchId)}
                    onCancelMove={() => setMovingParticipant(null)}
                    onDeleteMatch={() => deleteMatchAction(currentRound, match.match_id)}
                    onResetMatch={() => resetMatchAction(currentRound, match.match_id)}
                    onRemoveFromMatch={(subId) => removeFromMatchAction(currentRound, match.match_id, subId)}
                    onToggleAddToMatch={() => setAddingToMatch(addingToMatch === match.match_id ? null : match.match_id)}
                    onAddToMatch={(subId) => addToMatchAction(currentRound, match.match_id, subId)}
                    roundAdvanceWinners={currentRoundObj.advance_winners_count}
                    roundAdvanceLosers={currentRoundObj.advance_losers_count}
                    onBulkSetParticipants={(submissionIds) => editMatchParticipants(currentRound, match.match_id, submissionIds)}
                    onSaveAdvanceCounts={(winnersCount, losersCount) => editMatchAdvances(currentRound, match.match_id, winnersCount, losersCount)}
                    getParticipantBotName={getParticipantBotName}
                  />
                ))
              )}
            </div>
          ) : (
            <div className="bg-mc-cobble mc-block-border text-center py-8 text-mc-textMuted text-sm">
              No matches generated. Click &quot;Auto-Generate&quot; to create matches.
            </div>
          )}

          {/* Carried Levels Info */}
          {t.carried_levels && Object.keys(t.carried_levels).length > 0 && (
            <div className="bg-mc-stone mc-block-border p-3">
              <h3 className="font-pixel text-xs text-mc-textMuted mb-2">Carried Levels from Previous Round</h3>
              <div className="flex flex-wrap gap-1">
                {Object.entries(t.carried_levels).map(([subId, lvl]: [string, any]) => (
                  <span key={subId} className="text-xs font-mono px-1.5 py-0.5 mc-block-border bg-mc-black text-mc-gold">
                    {getParticipantName(subId)}: Lv{lvl.level} ({lvl.xp}xp)
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Round Config (editable in matches phase too) */}
          <div className="bg-mc-cobble mc-block-border p-3">
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-pixel text-xs text-mc-textMuted flex items-center gap-2">
                <Settings className="w-3 h-3" /> Round Config
              </h3>
              {!editingConfig ? (
                <button onClick={() => { setEditConfigs(t.round_configs ?? roundConfigs); setEditingConfig(true); }}
                  className="mc-btn !py-0.5 !px-2 !text-xs flex items-center gap-1">
                  <Edit3 className="w-3 h-3" /> Edit
                </button>
              ) : (
                <div className="flex gap-2">
                  <button onClick={() => setEditingConfig(false)}
                    className="mc-btn mc-btn-red !py-0.5 !px-2 !text-xs">Cancel</button>
                  <button onClick={saveRoundConfigs} disabled={!!actionLoading}
                    className="mc-btn mc-btn-gold !py-0.5 !px-2 !text-xs flex items-center gap-1">
                    <Save className="w-3 h-3" /> Save
                  </button>
                </div>
              )}
            </div>
            {!editingConfig ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                {(t.round_configs ?? []).map(rc => (
                  <div key={rc.round_number} className="bg-mc-stone mc-block-border p-2 text-xs">
                    <span className="font-pixel text-mc-grass">R{rc.round_number}</span>
                    <span className="text-mc-textMuted ml-2">Code:{rc.coding_time_minutes}m · Match:{rc.target_playback_seconds}s · W:{rc.winners_per_match} L:{rc.losers_per_match}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                {editConfigs.map((rc, i) => (
                  <div key={rc.round_number} className="bg-mc-stone mc-block-border p-2 grid grid-cols-2 md:grid-cols-5 gap-2 items-end">
                    <div className="font-pixel text-xs text-mc-grass">Round {rc.round_number}</div>
                    <div>
                      <label className="block text-xs text-mc-textMuted mb-0.5">Code (min)</label>
                      <input type="number" min={1} max={60} value={rc.coding_time_minutes}
                        onChange={e => { const v = [...editConfigs]; v[i] = { ...v[i], coding_time_minutes: Number(e.target.value) }; setEditConfigs(v); }}
                        className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-xs px-2 py-1 w-full focus:outline-none" />
                    </div>
                    <div>
                      <label className="block text-xs text-mc-textMuted mb-0.5">Match (sec)</label>
                      <input type="number" min={30} max={600} value={rc.target_playback_seconds}
                        onChange={e => { const v = [...editConfigs]; v[i] = { ...v[i], target_playback_seconds: Number(e.target.value) }; setEditConfigs(v); }}
                        className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-xs px-2 py-1 w-full focus:outline-none" />
                    </div>
                    <div>
                      <label className="block text-xs text-mc-textMuted mb-0.5">Win/Match</label>
                      <input type="number" min={1} max={50} value={rc.winners_per_match}
                        onChange={e => { const v = [...editConfigs]; v[i] = { ...v[i], winners_per_match: Number(e.target.value) }; setEditConfigs(v); }}
                        className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-xs px-2 py-1 w-full focus:outline-none" />
                    </div>
                    <div>
                      <label className="block text-xs text-mc-textMuted mb-0.5">Lose/Match</label>
                      <input type="number" min={0} max={50} value={rc.losers_per_match}
                        onChange={e => { const v = [...editConfigs]; v[i] = { ...v[i], losers_per_match: Number(e.target.value) }; setEditConfigs(v); }}
                        className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-xs px-2 py-1 w-full focus:outline-none" />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* All Participants List (with remove in any phase) */}
          <div className="bg-mc-cobble mc-block-border overflow-hidden">
            <button onClick={() => { }} className="w-full px-4 py-2 bg-mc-black border-b-2 border-mc-grass flex items-center justify-between cursor-default">
              <h3 className="font-pixel text-xs text-mc-grass flex items-center gap-2">
                <Users className="w-3 h-3" /> All Participants ({t.participants.length})
              </h3>
              <div className="flex gap-2">
                <button onClick={refreshParticipants} disabled={!!actionLoading}
                  className="mc-btn !py-0.5 !px-2 !text-xs flex items-center gap-1 disabled:opacity-50">
                  <RefreshCw className={`w-3 h-3 ${actionLoading === 'refresh_participants' ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>
            </button>
            <div className="max-h-[300px] overflow-y-auto">
              {t.participants.map((p, i) => (
                <div key={p.submission_id} className={`px-3 py-1.5 flex items-center gap-2 ${i % 2 === 0 ? 'bg-mc-cobble' : 'bg-mc-stone'}`}>
                  <img
                    src={getBotSpritePath(p.bot_name ?? 'unknown')}
                    alt={p.bot_name ?? 'unknown'}
                    width={20}
                    height={20}
                    style={{ imageRendering: 'pixelated' }}
                  />
                  <span className={`w-2 h-2 ${p.bracket === 'winners' ? 'bg-mc-gold' :
                    p.bracket === 'losers' ? 'bg-mc-dirt' :
                      p.bracket === 'eliminated' ? 'bg-mc-redstone' :
                        'bg-mc-textMuted'
                    }`} />
                  <div className="flex-1 min-w-0">
                    <span className="text-xs font-mono text-mc-textPrimary truncate">{p.bot_name || p.username || 'unknown'}</span>
                  </div>
                  <span className={`font-pixel text-xs ${p.bracket === 'winners' ? 'text-mc-gold' :
                    p.bracket === 'losers' ? 'text-mc-dirt' :
                      p.bracket === 'eliminated' ? 'text-mc-redstone' :
                        'text-mc-textMuted'
                    }`}>{p.bracket}</span>
                  {p.bracket !== 'eliminated' && (
                    <button onClick={() => removeParticipant(p.submission_id)}
                      className="text-mc-cobbleLight hover:text-mc-redstone transition-colors" title="Remove from competition">
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── COMPLETED PHASE ── */}
      {phase === 'completed' && (
        <div className="space-y-4">
          <div className="bg-mc-black mc-block-border p-8 text-center">
            <Trophy className="w-16 h-16 text-mc-gold mx-auto mb-4" />
            <div className="font-pixel text-2xl text-mc-gold mc-gold-shadow mb-2">Competition Complete!</div>
            <p className="text-mc-textMuted text-sm">All rounds have been played.</p>
          </div>

          {/* Final Bracket Summary */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-mc-cobble mc-block-border p-3 text-center border-l-4 border-l-mc-gold">
              <div className="font-pixel text-xs text-mc-gold mb-1">Winners</div>
              <div className="text-2xl font-pixel text-mc-gold">{bracketCounts.winners}</div>
            </div>
            <div className="bg-mc-cobble mc-block-border p-3 text-center border-l-4 border-l-mc-dirt">
              <div className="font-pixel text-xs text-mc-dirt mb-1">Losers</div>
              <div className="text-2xl font-pixel text-mc-dirt">{bracketCounts.losers}</div>
            </div>
            <div className="bg-mc-cobble mc-block-border p-3 text-center border-l-4 border-l-mc-redstone">
              <div className="font-pixel text-xs text-mc-redstone mb-1">Eliminated</div>
              <div className="text-2xl font-pixel text-mc-redstone">{bracketCounts.eliminated}</div>
            </div>
            <div className="bg-mc-cobble mc-block-border p-3 text-center">
              <div className="font-pixel text-xs text-mc-textMuted mb-1">Total</div>
              <div className="text-2xl font-pixel text-mc-textPrimary">{t.participants.length}</div>
            </div>
          </div>

          {/* All Rounds Replays */}
          {t.rounds.map(round => (
            <RoundCard
              key={`${round.round_number}-${round.bracket}`}
              round={round}
              tournamentId={t.id}
              getParticipantName={getParticipantName}
              getParticipantBotName={getParticipantBotName}
              runningMatch={runningMatch}
              loadingReplay={loadingReplay}
              onRunMatch={runMatch}
              onLoadReplay={loadReplay}
              onRollbackRound={rollbackRound}
              onRemoveParticipant={removeParticipantFully}
            />
          ))}
        </div>
      )}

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
            <div className="px-4 py-2 bg-mc-stone/80 border-b border-mc-border flex flex-wrap items-center gap-3">
              <span className="font-pixel text-[10px] text-mc-textPrimary">
                Live Event: {replayLiveEvent.eventType.toUpperCase()}
              </span>
              <span className="font-mono text-[11px] text-mc-textMuted">Turn {replayTurn}</span>
              <span className="font-mono text-[11px] text-mc-textMuted">Time {replayTimestamp}</span>
              <span className="font-mono text-[11px] text-mc-textMuted">Start {replayLiveEvent.liveEventStartTurn}</span>
              <span className="font-mono text-[11px] text-mc-textMuted">
                End {replayLiveEvent.liveEventEndTurn ?? '-'}
              </span>
              <span className={`font-pixel text-[10px] ${replayEventActive ? 'text-mc-grass' : 'text-mc-redstone'}`}>
                {replayEventActive ? 'ACTIVE' : 'INACTIVE'}
              </span>
              {visibleDebugLogPath && (
                <>
                  <span className="font-mono text-[10px] text-mc-cobbleLight truncate max-w-[520px]" title={visibleDebugLogPath}>
                    Log: {visibleDebugLogPath}
                  </span>
                  <button
                    onClick={openDebugLog}
                    className="mc-btn !py-0.5 !px-2 !text-[10px] flex items-center gap-1"
                    title={visibleDebugLogPath.startsWith('mongo:') ? 'Load latest debug log from Mongo' : 'Open latest debug log file'}
                  >
                    <ExternalLink className="w-3 h-3" /> {visibleDebugLogPath.startsWith('mongo:') ? 'Load Log' : 'Open Log'}
                  </button>
                  <button
                    onClick={copyDebugLogPath}
                    className="mc-btn !py-0.5 !px-2 !text-[10px] flex items-center gap-1"
                    title="Copy latest debug log path"
                  >
                    <Copy className="w-3 h-3" /> Copy Path
                  </button>
                  {viewingMatch?.match_id && (
                    <button
                      onClick={() => void fetchDebugLog(viewingMatch.match_id!, viewingMatch.round_number)}
                      disabled={loadingDebugLogMatchId === viewingMatch.match_id}
                      className="mc-btn !py-0.5 !px-2 !text-[10px] flex items-center gap-1 disabled:opacity-50"
                      title="Fetch debug log document"
                    >
                      {loadingDebugLogMatchId === viewingMatch.match_id ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Eye className="w-3 h-3" />}
                      Fetch JSON
                    </button>
                  )}
                  {currentDebugLog && (
                    <button
                      onClick={copyDebugLogJson}
                      className="mc-btn !py-0.5 !px-2 !text-[10px] flex items-center gap-1"
                      title="Copy fetched debug log JSON"
                    >
                      <Copy className="w-3 h-3" /> Copy JSON
                    </button>
                  )}
                </>
              )}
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
                <GameRenderer
                  frames={viewingMatch.frames}
                  results={viewingMatch.results}
                  onFrameChange={setReplayFrameIndex}
                  {...replayLiveEvent}
                />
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

/* ─── Competition Match Card (with full manual control) ─────────── */
function CompMatchCard({
  match,
  matchIndex,
  roundNumber,
  allMatches,
  participants,
  getParticipantName,
  runningMatch,
  loadingReplay,
  movingParticipant,
  addingToMatch,
  actionLoading,
  onRun,
  onReplay,
  onStartMove,
  onConfirmMove,
  onCancelMove,
  onDeleteMatch,
  onResetMatch,
  onRemoveFromMatch,
  onToggleAddToMatch,
  onAddToMatch,
  roundAdvanceWinners,
  roundAdvanceLosers,
  onBulkSetParticipants,
  onSaveAdvanceCounts,
  getParticipantBotName,
}: {
  match: TournamentMatch;
  matchIndex: number;
  roundNumber: number;
  allMatches: TournamentMatch[];
  participants: Participant[];
  getParticipantName: (id: string) => string;
  runningMatch: string | null;
  loadingReplay: string | null;
  movingParticipant: { subId: string; fromMatchId: string } | null;
  addingToMatch: string | null;
  actionLoading: string | null;
  onRun: () => void;
  onReplay: () => void;
  onStartMove: (subId: string) => void;
  onConfirmMove: (toMatchId: string) => void;
  onCancelMove: () => void;
  onDeleteMatch: () => void;
  onResetMatch: () => void;
  onRemoveFromMatch: (subId: string) => void;
  onToggleAddToMatch: () => void;
  onAddToMatch: (subId: string) => void;
  roundAdvanceWinners: number;
  roundAdvanceLosers: number;
  onBulkSetParticipants: (submissionIds: string[]) => void;
  onSaveAdvanceCounts: (winnersCount: number, losersCount: number) => void;
  getParticipantBotName: (id: string) => string;
}) {
  const [showDetails, setShowDetails] = useState(false);
  const [showBulkEditor, setShowBulkEditor] = useState(false);
  const [bulkSelected, setBulkSelected] = useState<string[]>(match.participants);
  const [winnersCount, setWinnersCount] = useState<number>(
    typeof match.advance_winners_override === 'number'
      ? match.advance_winners_override
      : (match.advanced_winners?.length ?? roundAdvanceWinners ?? 0)
  );
  const [losersCount, setLosersCount] = useState<number>(
    typeof match.advance_losers_override === 'number'
      ? match.advance_losers_override
      : (match.advanced_losers?.length ?? roundAdvanceLosers ?? 0)
  );
  const isRunning = runningMatch === match.match_id;
  const isFromMatch = movingParticipant?.fromMatchId === match.match_id;
  const canReceive = movingParticipant && !isFromMatch && match.status === 'pending';
  const isAddingHere = addingToMatch === match.match_id;

  useEffect(() => {
    setBulkSelected(match.participants);
    setWinnersCount(
      typeof match.advance_winners_override === 'number'
        ? match.advance_winners_override
        : (match.advanced_winners?.length ?? roundAdvanceWinners ?? 0)
    );
    setLosersCount(
      typeof match.advance_losers_override === 'number'
        ? match.advance_losers_override
        : (match.advanced_losers?.length ?? roundAdvanceLosers ?? 0)
    );
  }, [
    match.match_id,
    match.participants,
    match.advanced_winners,
    match.advanced_losers,
    match.advance_winners_override,
    match.advance_losers_override,
    roundAdvanceWinners,
    roundAdvanceLosers,
  ]);

  // Participants available to add: unassigned, not in any match, not eliminated
  const assignedInRound = new Set(
    allMatches.flatMap(m => m.participants)
  );
  const availableToAdd = participants.filter(p =>
    p.bracket !== 'eliminated' &&
    !assignedInRound.has(p.submission_id)
  );

  return (
    <div className={`bg-mc-cobble mc-block-border overflow-hidden ${canReceive ? 'ring-2 ring-mc-gold' : ''
      }`}>
      <div className="px-4 py-3 flex items-center gap-3">
        <span className="font-pixel text-xs text-mc-cobbleLight">Match {matchIndex + 1}</span>
        <span className="text-xs text-mc-textMuted font-mono">
          [{match.participants.length} bots]
        </span>
        <span className={`font-pixel text-xs px-1.5 py-0.5 mc-block-border ${match.status === 'completed' ? 'bg-mc-black text-mc-grass' : 'bg-mc-black text-mc-textMuted'
          }`}>
          {match.status}
        </span>
        <div className="flex-1" />

        {/* Move target button */}
        {canReceive && (
          <button onClick={() => onConfirmMove(match.match_id)}
            className="mc-btn mc-btn-gold !py-1 !px-3 !text-xs flex items-center gap-1">
            <MoveRight className="w-3 h-3" /> Move Here
          </button>
        )}

        {/* Pending match actions */}
        {match.status === 'pending' && !movingParticipant && (
          <div className="flex items-center gap-1.5">
            <button onClick={onToggleAddToMatch}
              className={`mc-btn !py-1 !px-2 !text-xs flex items-center gap-1 ${isAddingHere ? 'mc-btn-red' : ''}`}
              title={isAddingHere ? 'Cancel adding' : 'Add participant to match'}>
              {isAddingHere ? <X className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
              {isAddingHere ? 'Cancel' : 'Add'}
            </button>
            <button
              onClick={onRun}
              disabled={isRunning || match.participants.length < 2}
              className="mc-btn mc-btn-gold !py-1 !px-3 !text-xs flex items-center gap-1.5 disabled:opacity-50"
              title={match.participants.length < 2 ? 'Need at least 2 participants' : 'Run match'}
            >
              {isRunning ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
              {isRunning ? 'Running...' : 'Run'}
            </button>
            <button onClick={onDeleteMatch}
              className="mc-btn mc-btn-red !py-1 !px-2 !text-xs" title="Delete match">
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        )}

        {/* Completed match actions */}
        {match.status === 'completed' && (
          <div className="flex items-center gap-1.5">
            <button onClick={onReplay}
              disabled={loadingReplay === match.match_id}
              className="mc-btn mc-btn-gold !py-1 !px-3 !text-xs flex items-center gap-1.5 disabled:opacity-50">
              {loadingReplay === match.match_id ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
              Replay
            </button>
            <button onClick={onResetMatch}
              className="mc-btn !py-1 !px-2 !text-xs flex items-center gap-1" title="Reset match to re-run">
              <RotateCcw className="w-3 h-3" /> Re-run
            </button>
            <button onClick={() => setShowDetails(!showDetails)}
              className="font-pixel text-xs flex items-center gap-1 text-mc-textMuted hover:text-mc-textPrimary">
              <Eye className="w-3 h-3" /> {showDetails ? 'Hide' : 'Results'}
            </button>
          </div>
        )}

        {isFromMatch && (
          <button onClick={onCancelMove}
            className="mc-btn mc-btn-red !py-1 !px-2 !text-xs">Cancel Move</button>
        )}
      </div>

      <div className="px-4 pb-2 border-t border-mc-border pt-2 flex flex-wrap items-center gap-2">
        <button
          onClick={() => setShowBulkEditor(v => !v)}
          className={`mc-btn !py-1 !px-2 !text-xs flex items-center gap-1 ${showBulkEditor ? 'mc-btn-red' : ''}`}
          title="Bulk edit participants for this match"
        >
          <Users className="w-3 h-3" /> {showBulkEditor ? 'Close Editor' : 'Edit Participants'}
        </button>

        <span className="text-xs font-pixel text-mc-textMuted">Advances:</span>
        <label className="text-xs text-mc-gold flex items-center gap-1">
          W
          <input
            type="number"
            min={0}
            max={match.participants.length}
            value={winnersCount}
            onChange={e => setWinnersCount(Number(e.target.value))}
            className="w-14 bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono px-1 py-0.5"
          />
        </label>
        <label className="text-xs text-mc-dirt flex items-center gap-1">
          L
          <input
            type="number"
            min={0}
            max={match.participants.length}
            value={losersCount}
            onChange={e => setLosersCount(Number(e.target.value))}
            className="w-14 bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono px-1 py-0.5"
          />
        </label>
        <button
          onClick={() => onSaveAdvanceCounts(winnersCount, losersCount)}
          disabled={winnersCount + losersCount > match.participants.length}
          className="mc-btn !py-1 !px-2 !text-xs flex items-center gap-1 disabled:opacity-50"
          title="Save winners/losers advance counts for this match"
        >
          <Save className="w-3 h-3" /> Save W/L
        </button>
        {winnersCount + losersCount > match.participants.length && (
          <span className="text-xs text-mc-redstone">W + L cannot exceed participants</span>
        )}
      </div>

      {showBulkEditor && (
        <div className="px-4 pb-3 border-t border-mc-border pt-2">
          <div className="text-xs font-pixel text-mc-textMuted mb-2">
            Select participants for this match ({bulkSelected.length} selected)
          </div>
          <div className="max-h-[220px] overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-1.5 mb-2">
            {participants
              .filter(p => p.bracket !== 'eliminated' || match.participants.includes(p.submission_id))
              .map(p => {
                const checked = bulkSelected.includes(p.submission_id);
                return (
                  <label key={p.submission_id} className="flex items-center gap-2 bg-mc-stone mc-block-border px-2 py-1 text-xs font-mono cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        setBulkSelected(prev => checked
                          ? prev.filter(id => id !== p.submission_id)
                          : [...prev, p.submission_id]);
                      }}
                    />
                    <img
                      src={getBotSpritePath(p.bot_name ?? 'unknown')}
                      alt={p.bot_name ?? 'unknown'}
                      width={14}
                      height={14}
                      style={{ imageRendering: 'pixelated' }}
                    />
                    <span className="truncate">{p.bot_name || p.username || 'unknown'}</span>
                    <span className={`ml-auto font-pixel ${p.bracket === 'winners' ? 'text-mc-gold' : p.bracket === 'losers' ? 'text-mc-dirt' : 'text-mc-textMuted'}`}>
                      {p.bracket}
                    </span>
                  </label>
                );
              })}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => onBulkSetParticipants(bulkSelected)}
              className="mc-btn mc-btn-gold !py-1 !px-2 !text-xs flex items-center gap-1"
            >
              <Save className="w-3 h-3" /> Save Participants
            </button>
            <button
              onClick={() => setBulkSelected(match.participants)}
              className="mc-btn !py-1 !px-2 !text-xs"
            >
              Reset Selection
            </button>
          </div>
        </div>
      )}

      {/* Add participant dropdown */}
      {isAddingHere && match.status === 'pending' && (
        <div className="px-4 pb-2 border-t border-mc-border pt-2">
          <div className="text-xs text-mc-textMuted mb-1.5 font-pixel">Select participant to add:</div>
          <div className="flex flex-wrap gap-1.5 max-h-[150px] overflow-y-auto">
            {availableToAdd.length === 0 ? (
              <span className="text-xs text-mc-textMuted italic">All participants are already in this match</span>
            ) : (
              availableToAdd.map(p => (
                <button key={p.submission_id} onClick={() => onAddToMatch(p.submission_id)}
                  className="font-mono text-xs px-2 py-1 mc-block-border bg-mc-black text-mc-textPrimary hover:text-mc-gold hover:shadow-mc-glow transition-all flex items-center gap-1">
                  <img
                    src={getBotSpritePath(p.bot_name ?? 'unknown')}
                    alt={p.bot_name ?? 'unknown'}
                    width={16}
                    height={16}
                    style={{ imageRendering: 'pixelated' }}
                  />
                  {p.bot_name || p.username || 'unknown'}
                  <span className={`font-pixel text-xs ml-1 ${p.bracket === 'winners' ? 'text-mc-gold' :
                    p.bracket === 'losers' ? 'text-mc-dirt' : 'text-mc-textMuted'
                    }`}>({p.bracket})</span>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Participant Pills with move + remove buttons */}
      <div className="px-4 pb-3 flex flex-wrap gap-1.5">
        {match.participants.map(subId => {
          const name = getParticipantName(subId);
          const safeBotName = getParticipantBotName(subId) ?? 'unknown';
          const isWinner = match.advanced_winners?.includes(subId);
          const isLoser = match.advanced_losers?.includes(subId);
          const isElim = match.eliminated?.includes(subId);
          const isBeingMoved = movingParticipant?.subId === subId;
          return (
            <span key={subId} className={`font-mono text-xs px-1.5 py-0.5 mc-block-border flex items-center gap-1 ${isBeingMoved ? 'bg-mc-gold text-mc-black' :
              isWinner ? 'bg-mc-black text-mc-gold' :
                isLoser ? 'bg-mc-black text-mc-dirt' :
                  isElim ? 'bg-mc-black text-mc-redstone line-through' :
                    'bg-mc-black text-mc-textMuted'
              }`}>
              {match.status === 'pending' && !movingParticipant && (
                <button onClick={() => onStartMove(subId)}
                  className="hover:text-mc-gold transition-colors" title="Move to another match">
                  <GripVertical className="w-3 h-3" />
                </button>
              )}
              <img
                src={getBotSpritePath(safeBotName)}
                alt={safeBotName}
                width={16}
                height={16}
                style={{ imageRendering: 'pixelated' }}
              />
              {name}
              {match.status === 'pending' && !movingParticipant && (
                <button onClick={() => onRemoveFromMatch(subId)}
                  className="hover:text-mc-redstone transition-colors ml-0.5" title="Remove from match">
                  <X className="w-3 h-3" />
                </button>
              )}
            </span>
          );
        })}
        {match.participants.length === 0 && (
          <span className="text-xs text-mc-textMuted italic">Empty match — add participants using the + Add button</span>
        )}
      </div>

      {/* Results Detail */}
      {showDetails && match.results && (
        <div className="border-t-2 border-mc-border">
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
                        <span className={`font-pixel ${i === 0 ? 'text-mc-gold' : i === 1 ? 'text-mc-textMuted' : i === 2 ? 'text-mc-dirt' : 'text-mc-cobbleLight'
                          }`}>{r.placement}</span>
                      </td>
                      <td className="px-2 py-1 font-mono text-mc-textPrimary">
                        <img
                          src={getBotSpritePath(r.bot_name ?? 'unknown')}
                          alt={r.bot_name ?? 'unknown'}
                          width={18}
                          height={18}
                          style={{ imageRendering: 'pixelated', display: 'inline-block', marginRight: 4, verticalAlign: 'middle' }}
                        />
                        {r.bot_name || r.username || 'unknown'}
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

/* ─── Round Card (for completed view) ─────────────────────── */
function RoundCard({
  round,
  tournamentId,
  getParticipantName,
  getParticipantBotName,
  runningMatch,
  loadingReplay,
  onRunMatch,
  onLoadReplay,
  onRollbackRound,
  onRemoveParticipant,
}: {
  round: TournamentRound;
  tournamentId: string;
  getParticipantName: (id: string) => string;
  getParticipantBotName: (id: string) => string;
  runningMatch: string | null;
  loadingReplay: string | null;
  onRunMatch: (roundNumber: number, matchId: string) => void;
  onLoadReplay: (matchId: string, roundNumber?: number) => void;
  onRollbackRound?: (roundNumber: number) => void;
  onRemoveParticipant?: (submissionId: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const bracketColor = round.bracket === 'winners' ? 'text-mc-gold' :
    round.bracket === 'losers' ? 'text-mc-dirt' :
      round.bracket === 'final' ? 'text-mc-redstone' : 'text-mc-textMuted';

  // For Round 2, separate matches by bracket type
  const isRound2 = round.round_number === 2;
  const matchesByBracket = isRound2
    ? {
      winners: round.matches.filter(m => {
        // Match is part of winners bracket if it has winners
        return (m.advanced_winners?.length ?? 0) > 0 || m.participants.some(p => {
          // Check if any winner advanced from previous round
          return p.startsWith('69f05');  // heuristic check
        });
      }),
      losers: round.matches.filter(m => {
        // Match is part of losers bracket if it has losers advancing
        return (m.advanced_losers?.length ?? 0) > 0;
      }),
    }
    : { winners: round.matches, losers: [] };

  return (
    <div className={`bg-mc-cobble mc-block-border overflow-hidden border-l-4 ${round.bracket === 'winners' ? 'border-l-mc-gold' :
      round.bracket === 'losers' ? 'border-l-mc-dirt' :
        round.bracket === 'final' ? 'border-l-mc-redstone' : 'border-l-mc-cobbleLight'
      }`}>
      <button onClick={() => setExpanded(!expanded)}
        className="w-full px-4 py-3 flex items-center gap-3 hover:bg-mc-stone transition-colors">
        {round.status === 'completed'
          ? <CheckCircle className="w-4 h-4 text-mc-grass" />
          : <Circle className="w-4 h-4 text-mc-cobbleLight" />
        }
        <div className="flex-1 text-left">
          <div className="font-pixel text-xs text-mc-textPrimary">{round.name}</div>
          <div className="text-xs text-mc-textMuted font-mono">
            {round.matches.length} match{round.matches.length !== 1 ? 'es' : ''}
            {' · '}W:{round.advance_winners_count} / L:{round.advance_losers_count}
          </div>
        </div>
        <span className={`font-pixel text-xs px-2 py-0.5 mc-block-border bg-mc-black ${bracketColor}`}>
          {round.bracket.toUpperCase()}
        </span>
        {expanded ? <ChevronUp className="w-4 h-4 text-mc-textMuted" /> : <ChevronDown className="w-4 h-4 text-mc-textMuted" />}
      </button>
      {expanded && (
        <div className="border-t-2 border-mc-border">
          {/* Manual Control Buttons */}
          <div className="px-4 py-2 bg-mc-stone/50 border-b border-mc-border flex gap-2 flex-wrap">
            <button
              onClick={() => onRollbackRound?.(round.round_number)}
              className="mc-btn mc-btn-redstone !py-1 !px-2 !text-xs flex items-center gap-1"
              title="Reset round, clear results, restore previous bracket state"
            >
              <RotateCcw className="w-3 h-3" /> Rollback
            </button>
          </div>

          {/* Round 2: Show Winners and Losers Brackets Separately */}
          {isRound2 && matchesByBracket.winners.length > 0 && (
            <>
              <div className="px-4 py-2 bg-mc-gold/10 border-b border-mc-gold/50 flex items-center gap-2">
                <Crown className="w-4 h-4 text-mc-gold" />
                <span className="font-pixel text-xs text-mc-gold">WINNERS BRACKET</span>
              </div>
              {matchesByBracket.winners.map((match, mi) => (
                <MatchDisplay
                  key={match.match_id}
                  match={match}
                  matchIndex={mi}
                  roundNumber={round.round_number}
                  getParticipantName={getParticipantName}
                  getParticipantBotName={getParticipantBotName}
                  runningMatch={runningMatch}
                  loadingReplay={loadingReplay}
                  onRunMatch={onRunMatch}
                  onLoadReplay={onLoadReplay}
                  onRemoveParticipant={onRemoveParticipant}
                />
              ))}
            </>
          )}

          {/* Round 2: Losers Bracket */}
          {isRound2 && matchesByBracket.losers.length > 0 && (
            <>
              <div className="px-4 py-2 bg-mc-dirt/10 border-b border-mc-dirt/50 flex items-center gap-2">
                <Skull className="w-4 h-4 text-mc-dirt" />
                <span className="font-pixel text-xs text-mc-dirt">LOSERS BRACKET</span>
              </div>
              {matchesByBracket.losers.map((match, mi) => (
                <MatchDisplay
                  key={match.match_id}
                  match={match}
                  matchIndex={mi}
                  roundNumber={round.round_number}
                  getParticipantName={getParticipantName}
                  getParticipantBotName={getParticipantBotName}
                  runningMatch={runningMatch}
                  loadingReplay={loadingReplay}
                  onRunMatch={onRunMatch}
                  onLoadReplay={onLoadReplay}
                  onRemoveParticipant={onRemoveParticipant}
                />
              ))}
            </>
          )}

          {/* Other Rounds: Show all matches */}
          {!isRound2 && round.matches.map((match, mi) => (
            <MatchDisplay
              key={match.match_id}
              match={match}
              matchIndex={mi}
              roundNumber={round.round_number}
              getParticipantName={getParticipantName}
              getParticipantBotName={getParticipantBotName}
              runningMatch={runningMatch}
              loadingReplay={loadingReplay}
              onRunMatch={onRunMatch}
              onLoadReplay={onLoadReplay}
              onRemoveParticipant={onRemoveParticipant}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function MatchDisplay({
  match,
  matchIndex,
  roundNumber,
  getParticipantName,
  getParticipantBotName,
  runningMatch,
  loadingReplay,
  onRunMatch,
  onLoadReplay,
  onRemoveParticipant,
}: {
  match: TournamentMatch;
  matchIndex: number;
  roundNumber: number;
  getParticipantName: (id: string) => string;
  getParticipantBotName: (id: string) => string;
  runningMatch: string | null;
  loadingReplay: string | null;
  onRunMatch: (roundNumber: number, matchId: string) => void;
  onLoadReplay: (matchId: string, roundNumber?: number) => void;
  onRemoveParticipant?: (submissionId: string) => void;
}) {
  return (
    <div className="px-4 py-3 border-b border-mc-border last:border-b-0 hover:bg-mc-stone/30 transition-colors">
      <div className="flex items-center gap-3 mb-2">
        <span className="font-pixel text-xs text-mc-cobbleLight">Match {matchIndex + 1}</span>
        <span className={`font-pixel text-xs px-1.5 py-0.5 mc-block-border ${match.status === 'completed' ? 'bg-mc-black text-mc-grass' : 'bg-mc-black text-mc-textMuted'
          }`}>{match.status}</span>
        <div className="flex-1" />
        {match.status !== 'completed' && (
          <button
            onClick={() => onRunMatch(roundNumber, match.match_id)}
            disabled={runningMatch === match.match_id}
            className="mc-btn mc-btn-gold !py-1 !px-3 !text-xs flex items-center gap-1 disabled:opacity-50"
          >
            {runningMatch === match.match_id ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
            Run
          </button>
        )}
        {match.status === 'completed' && (
          <button onClick={() => onLoadReplay(match.match_id, roundNumber)}
            disabled={loadingReplay === match.match_id}
            className="mc-btn mc-btn-gold !py-1 !px-3 !text-xs flex items-center gap-1 disabled:opacity-50">
            {loadingReplay === match.match_id ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
            Replay
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {match.participants.map(subId => {
          const isW = match.advanced_winners?.includes(subId);
          const isL = match.advanced_losers?.includes(subId);
          const isElim = match.eliminated?.includes(subId);
          const safeBotName = getParticipantBotName(subId) ?? 'unknown';
          return (
            <div key={subId} className="relative group">
              <span className={`font-mono text-xs px-1.5 py-0.5 mc-block-border cursor-help ${isW ? 'bg-mc-black text-mc-gold' :
                isL ? 'bg-mc-black text-mc-dirt' :
                  isElim ? 'bg-mc-black text-mc-redstone line-through' :
                    'bg-mc-black text-mc-textMuted'
                }`}>
                <img
                  src={getBotSpritePath(safeBotName)}
                  alt={safeBotName}
                  width={14}
                  height={14}
                  style={{ imageRendering: 'pixelated', display: 'inline-block', marginRight: 4, verticalAlign: 'middle' }}
                />
                {getParticipantName(subId)}
              </span>
              {/* Tooltip with remove button */}
              <div className="absolute bottom-full left-0 mb-2 bg-mc-black border-2 border-mc-border p-2 rounded hidden group-hover:block z-10 whitespace-nowrap">
                <button
                  onClick={() => onRemoveParticipant?.(subId)}
                  className="mc-btn mc-btn-red !py-0.5 !px-2 !text-xs flex items-center gap-1 w-full"
                  title="Remove this participant from tournament"
                >
                  <Trash2 className="w-3 h-3" /> Remove
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
