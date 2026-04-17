'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/components/AuthProvider';
import { getRealtimeSocket } from '@/lib/realtime-client';

export interface CompetitionStatus {
  active: boolean;
  tournament_id?: string;
  tournament_name?: string;
  phase?: string;
  round_number?: number;
  is_coding?: boolean;
  is_matches?: boolean;
  coding_deadline?: number | null;
  submissions_locked?: boolean;
  testing_phase_enabled?: boolean;
}

interface CompetitionStatusContextValue {
  status: CompetitionStatus | null;
  refreshStatus: () => Promise<void>;
}

const CompetitionStatusContext = createContext<CompetitionStatusContextValue | undefined>(undefined);
const ENABLE_POLL_FALLBACK = process.env.NEXT_PUBLIC_REALTIME_POLL_FALLBACK === 'true';

export function CompetitionStatusProvider({ children }: { children: React.ReactNode }) {
  const { token } = useAuth();
  const [status, setStatus] = useState<CompetitionStatus | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval>>();

  const refreshStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/competition/status');
      if (!res.ok) return;
      const data = await res.json();
      setStatus(data);
    } catch {
      // best effort only
    }
  }, []);

  useEffect(() => {
    void refreshStatus();

    if (token) {
      const socket = getRealtimeSocket(token);
      const onCompetitionUpdate = (evt: { data?: any }) => {
        const d = evt?.data;
        if (!d) return;
        const phase = typeof d.phase === 'string' ? d.phase : 'setup';
        setStatus((prev) => ({
          active: phase !== 'setup' && phase !== 'completed',
          tournament_id: d.id,
          tournament_name: d.name,
          phase,
          round_number: typeof d.round_number === 'number' ? d.round_number : undefined,
          is_coding: phase.endsWith('_coding'),
          is_matches: phase.endsWith('_matches'),
          coding_deadline: d.coding_deadline ?? null,
          submissions_locked: Boolean(d.submissions_locked),
          testing_phase_enabled: prev?.testing_phase_enabled,
        }));
      };

      socket.on('competition:update', onCompetitionUpdate);

      if (ENABLE_POLL_FALLBACK) {
        pollRef.current = setInterval(refreshStatus, 5000);
      }

      return () => {
        socket.off('competition:update', onCompetitionUpdate);
        if (pollRef.current) clearInterval(pollRef.current);
      };
    }

    if (ENABLE_POLL_FALLBACK) {
      pollRef.current = setInterval(refreshStatus, 5000);
      return () => clearInterval(pollRef.current);
    }
  }, [token, refreshStatus]);

  const value = useMemo<CompetitionStatusContextValue>(() => ({
    status,
    refreshStatus,
  }), [status, refreshStatus]);

  return (
    <CompetitionStatusContext.Provider value={value}>
      {children}
    </CompetitionStatusContext.Provider>
  );
}

export function useCompetitionStatus() {
  const ctx = useContext(CompetitionStatusContext);
  if (!ctx) {
    throw new Error('useCompetitionStatus must be used within CompetitionStatusProvider');
  }
  return ctx;
}
