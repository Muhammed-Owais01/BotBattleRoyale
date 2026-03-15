'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { Timer, Lock, Swords, Trophy } from 'lucide-react';

interface CompetitionStatus {
  active: boolean;
  tournament_name?: string;
  phase?: string;
  round_number?: number;
  is_coding?: boolean;
  is_matches?: boolean;
  coding_deadline?: number | null;
  submissions_locked?: boolean;
}

export default function CompetitionBanner() {
  const [status, setStatus] = useState<CompetitionStatus | null>(null);
  const [timeLeft, setTimeLeft] = useState<string>('');
  const pollRef = useRef<ReturnType<typeof setInterval>>();
  const timerRef = useRef<ReturnType<typeof setInterval>>();

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/competition/status');
      if (res.ok) {
        const data = await res.json();
        setStatus(data);
      }
    } catch {
      // silently fail
    }
  }, []);

  // Poll status every 2 seconds
  useEffect(() => {
    fetchStatus();
    pollRef.current = setInterval(fetchStatus, 2000);
    return () => clearInterval(pollRef.current);
  }, [fetchStatus]);

  // Countdown timer
  useEffect(() => {
    if (!status?.coding_deadline) {
      setTimeLeft('');
      if (timerRef.current) clearInterval(timerRef.current);
      return;
    }

    const updateTimer = () => {
      const now = Date.now();
      const remaining = (status.coding_deadline ?? 0) - now;
      if (remaining <= 0) {
        setTimeLeft('00:00');
        return;
      }
      const mins = Math.floor(remaining / 60000);
      const secs = Math.floor((remaining % 60000) / 1000);
      setTimeLeft(`${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`);
    };

    updateTimer();
    timerRef.current = setInterval(updateTimer, 500);
    return () => clearInterval(timerRef.current);
  }, [status?.coding_deadline]);

  if (!status?.active) return null;

  const { phase, round_number, is_coding, is_matches, submissions_locked, tournament_name } = status;

  // Determine banner content
  let icon = <Timer className="w-4 h-4" />;
  let message = '';
  let bgClass = 'bg-mc-grass/90';

  if (phase === 'completed') {
    icon = <Trophy className="w-4 h-4" />;
    message = `${tournament_name} — Competition Complete!`;
    bgClass = 'bg-mc-gold/90';
  } else if (is_coding && !submissions_locked) {
    icon = <Timer className="w-4 h-4 animate-pulse" />;
    message = `Round ${round_number} — ${timeLeft || '...'} remaining to code`;
    bgClass = timeLeft === '00:00' ? 'bg-mc-redstone/90' : 'bg-mc-grass/90';
  } else if (submissions_locked && is_coding) {
    icon = <Lock className="w-4 h-4" />;
    message = `Round ${round_number} — Submissions locked. Matches starting soon...`;
    bgClass = 'bg-mc-gold/90';
  } else if (is_matches) {
    icon = <Swords className="w-4 h-4" />;
    message = `Round ${round_number} — Matches in progress`;
    bgClass = 'bg-mc-redstone/90';
  }

  if (!message) return null;

  return (
    <div className={`${bgClass} text-white text-center py-2 px-4 font-pixel text-xs flex items-center justify-center gap-2 shadow-md z-50 animate-fade-in`}>
      {icon}
      <span>{message}</span>
    </div>
  );
}
