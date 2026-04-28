'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '@/components/AuthProvider';
import dynamic from 'next/dynamic';
import { Swords, Zap, CheckCircle, Lock, Timer } from 'lucide-react';
import { getRealtimeSocket } from '@/lib/realtime-client';

const GameRenderer = dynamic(() => import('@/components/GameRenderer'), { ssr: false });

const DISMISSED_KEY = 'tournament_dismissed_matches';
const ENABLE_POLL_FALLBACK = process.env.NEXT_PUBLIC_REALTIME_POLL_FALLBACK === 'true';

function isDismissed(matchId: string): boolean {
  try {
    const raw = sessionStorage.getItem(DISMISSED_KEY);
    if (!raw) return false;
    const ids: string[] = JSON.parse(raw);
    return ids.includes(matchId);
  } catch { return false; }
}

function markDismissed(matchId: string) {
  try {
    const raw = sessionStorage.getItem(DISMISSED_KEY);
    const ids: string[] = raw ? JSON.parse(raw) : [];
    if (!ids.includes(matchId)) ids.push(matchId);
    sessionStorage.setItem(DISMISSED_KEY, JSON.stringify(ids.slice(-20)));
  } catch { /* sessionStorage unavailable */ }
}

/**
 * Global modal that polls for active tournament matches.
 * Shows a countdown until playback_start, then plays the spawn phase replay.
 * All user clients start at the same wall-clock timestamp for synchronization.
 */
export default function TournamentLiveModal() {
  const { user, token } = useAuth();
  const [liveData, setLiveData] = useState<{
    match_id: string;
    tournament_id: string;
    frames: any[];
    results: any[];
    playback_start: number;
  } | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [playbackReady, setPlaybackReady] = useState(false);
  const [completed, setCompleted] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoCloseRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearAutoClose = useCallback(() => {
    if (autoCloseRef.current) {
      clearTimeout(autoCloseRef.current);
      autoCloseRef.current = null;
    }
  }, []);

  const closeModal = useCallback((dismissMatch: boolean) => {
    clearAutoClose();
    setLiveData(prev => {
      if (prev && dismissMatch) markDismissed(prev.match_id);
      return null;
    });
    setCompleted(false);
    setPlaybackReady(false);
    setCountdown(null);
  }, [clearAutoClose]);

  const fetchLive = useCallback(async () => {
    if (!token || !user) return;
    if (user.is_admin) return;
    try {
      const res = await fetch('/api/tournament/live', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.active && !isDismissed(data.match_id)) {
        setLiveData(prev => {
          if (prev?.match_id === data.match_id) return prev;
          setCompleted(false);
          setPlaybackReady(false);
          setCountdown(null);
          return {
            match_id: data.match_id,
            tournament_id: data.tournament_id,
            frames: data.frames,
            results: data.results,
            playback_start: data.playback_start,
          };
        });
      }
    } catch {
      // Silently ignore fetch failures
    }
  }, [token, user]);

  // Socket-first live update subscription
  useEffect(() => {
    if (!token || !user || user.is_admin) return;

    // Initial snapshot to handle page load races.
    fetchLive();

    const socket = getRealtimeSocket(token);
    const onLiveStart = (evt: { userId?: string }) => {
      if (evt?.userId && evt.userId !== user.id) return;
      void fetchLive();
    };

    socket.on('tournament:live:start', onLiveStart);

    if (ENABLE_POLL_FALLBACK) {
      pollRef.current = setInterval(fetchLive, 1500);
    }

    return () => {
      socket.off('tournament:live:start', onLiveStart);
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [fetchLive, token, user]);

  // Countdown to playback_start — tick every 100ms for smooth display
  useEffect(() => {
    if (!liveData || playbackReady) return;

    const tick = () => {
      const remaining = liveData.playback_start - Date.now();
      if (remaining <= 0) {
        setCountdown(0);
        setPlaybackReady(true);
        if (countdownRef.current) clearInterval(countdownRef.current);
      } else {
        setCountdown(Math.ceil(remaining / 1000));
      }
    };

    tick(); // immediate check
    countdownRef.current = setInterval(tick, 100);
    return () => {
      if (countdownRef.current) clearInterval(countdownRef.current);
    };
  }, [liveData, playbackReady]);

  // When replay finishes, show completion message then auto-close
  const handleReplayComplete = useCallback(() => {
    setCompleted(true);
    clearAutoClose();
    autoCloseRef.current = setTimeout(() => {
      closeModal(true);
    }, 4000);
  }, [clearAutoClose, closeModal]);

  useEffect(() => {
    return () => {
      clearAutoClose();
    };
  }, [clearAutoClose]);

  if (!liveData || !liveData.frames?.length) return null;

  return (
    <div className="fixed inset-0 z-[100] bg-black/90 flex items-center justify-center p-4 animate-fade-in">
      <div className="bg-mc-black mc-block-border overflow-hidden w-full max-w-[1200px] max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 bg-mc-black border-b-2 border-mc-grass">
          <div className="flex items-center gap-3">
            <Swords className="w-5 h-5 text-mc-gold animate-pulse" />
            <h3 className="font-pixel text-xs text-mc-grass">
              TOURNAMENT MATCH LIVE
            </h3>
            <span className="font-pixel text-xs px-2 py-0.5 bg-mc-stone mc-block-border text-mc-gold flex items-center gap-1">
              <Zap className="w-3 h-3" /> SPAWN PHASE
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="font-pixel text-xs text-mc-textMuted flex items-center gap-1">
              <Lock className="w-3 h-3" /> Auto-closes when phase ends
            </span>
            <button
              onClick={() => closeModal(true)}
              className="mc-btn mc-btn-red !py-1 !px-3 !text-xs"
            >
              Close
            </button>
          </div>
        </div>

        {/* Info / Completion / Countdown Bar */}
        <div className={`px-4 py-2 border-b border-mc-border ${completed ? 'bg-mc-grass/20' : 'bg-mc-stone'}`}>
          {completed ? (
            <p className="font-pixel text-xs text-mc-grass flex items-center gap-2">
              <CheckCircle className="w-4 h-4" />
              Your bot has entered the main battle arena! Good luck!
              <span className="text-mc-textMuted font-mono ml-2">(Closing in a few seconds...)</span>
            </p>
          ) : !playbackReady ? (
            <p className="font-pixel text-xs text-mc-gold flex items-center gap-2">
              <Timer className="w-4 h-4 animate-pulse" />
              Synchronizing with all players... Starting in {countdown ?? '...'}s
            </p>
          ) : (
            <p className="font-mono text-xs text-mc-textMuted">
              Your bot is competing in a tournament! This is your private spawn map.
              Collect items and level up — then head for the tunnel to join the main battle.
            </p>
          )}
        </div>

        {/* Game Viewer — only mounted after countdown finishes */}
        <div className="flex-1 min-h-0" style={{ height: '65vh' }}>
          {playbackReady ? (
            <GameRenderer
              frames={liveData.frames}
              results={liveData.results}
              onComplete={handleReplayComplete}
              highlightBotId={user?.username}
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center gap-6 bg-[#1a1a2e]">
              <div className="font-pixel text-4xl text-mc-gold animate-bounce">
                {countdown ?? '...'}
              </div>
              <p className="font-pixel text-sm text-mc-textMuted">
                Get ready — your spawn map is loading...
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
