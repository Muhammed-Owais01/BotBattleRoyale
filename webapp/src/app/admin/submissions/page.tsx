'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { ArrowLeft, Download, FileCode, RefreshCw, Filter } from 'lucide-react';
import toast from 'react-hot-toast';
import { getBotSpritePath } from '@/lib/botSprite';

interface Submission {
  id: string;
  user_id: string;
  username?: string | null;
  bot_name: string;
  code?: string;
  submitted_at: string;
  updated_at: string;
  is_active: boolean;
  tournament_id?: string | null;
  round_number?: number | null;
  submission_source?: 'user' | 'auto' | null;
}

interface TournamentSummary {
  id: string;
  name: string;
}

interface Pagination {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
}

const PAGE_SIZE = 50;

type RoundFilter = 'all' | '1' | '2' | '3';

type TournamentFilter = 'all' | string;

export default function AdminSubmissionsPage() {
  const { user, token, loading: authLoading } = useAuth();
  const router = useRouter();

  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [tournaments, setTournaments] = useState<TournamentSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [roundFilter, setRoundFilter] = useState<RoundFilter>('all');
  const [tournamentFilter, setTournamentFilter] = useState<TournamentFilter>('all');
  const [includeInactive, setIncludeInactive] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const headers = useCallback(() => ({ Authorization: `Bearer ${token}` }), [token]);

  const fetchTournaments = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/admin/tournaments', { headers: headers() });
      if (!res.ok) return;
      const data = await res.json();
      setTournaments((data.tournaments ?? []).map((t: any) => ({ id: t.id, name: t.name })));
    } catch { }
  }, [token, headers]);

  const fetchSubmissions = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', String(PAGE_SIZE));
      if (includeInactive) params.set('include_inactive', '1');
      if (roundFilter !== 'all') params.set('round', roundFilter);
      if (tournamentFilter !== 'all') params.set('tournament_id', tournamentFilter);

      const res = await fetch(`/api/admin/submissions?${params.toString()}`, { headers: headers() });
      if (!res.ok) return;
      const data = await res.json();
      setSubmissions(data.submissions ?? []);
      const pagination: Pagination | undefined = data.pagination;
      if (pagination) {
        setTotalPages(Math.max(1, pagination.total_pages));
      } else {
        setTotalPages(1);
      }
    } catch { }
    setLoading(false);
  }, [token, headers, page, includeInactive, roundFilter, tournamentFilter]);

  useEffect(() => {
    if (!authLoading && (!user || !user.is_admin)) router.push('/');
  }, [user, authLoading, router]);

  useEffect(() => {
    if (!token) return;
    fetchTournaments();
    fetchSubmissions();
  }, [token, fetchTournaments, fetchSubmissions]);

  const grouped = useMemo(() => {
    const byUser = new Map<string, Submission[]>();
    for (const sub of submissions) {
      const key = sub.user_id || sub.username || 'unknown';
      const arr = byUser.get(key) ?? [];
      arr.push(sub);
      byUser.set(key, arr);
    }
    for (const list of byUser.values()) {
      list.sort((a, b) => new Date(a.submitted_at).getTime() - new Date(b.submitted_at).getTime());
    }
    return Array.from(byUser.entries()).map(([key, list]) => ({
      key,
      username: list[0]?.username ?? 'unknown',
      submissions: list,
    }));
  }, [submissions]);

  const downloadSubmission = (sub: Submission) => {
    if (!sub.code) {
      toast.error('No code found for this submission');
      return;
    }
    const dateStamp = new Date(sub.submitted_at).toISOString().replace(/[:.]/g, '-');
    const roundTag = sub.round_number ? `R${sub.round_number}` : 'R-';
    const filename = `${sub.username ?? 'user'}_${roundTag}_${dateStamp}.js`;
    const blob = new Blob([sub.code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (authLoading || !user?.is_admin) {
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
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1700px] mx-auto px-4 py-8 font-mono">
      <div className="flex items-center gap-3 mb-6">
        <button
          onClick={() => router.push('/admin')}
          className="text-mc-textMuted hover:text-mc-textPrimary transition-colors"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="bg-mc-black mc-block-border p-2">
          <FileCode className="w-5 h-5 text-mc-gold" />
        </div>
        <h1 className="font-pixel text-lg text-mc-gold mc-gold-shadow flex-1">
          Submissions Archive
        </h1>
        <button
          onClick={() => fetchSubmissions()}
          className="mc-btn !py-1 !px-3 !text-xs flex items-center gap-2"
        >
          <RefreshCw className="w-3 h-3" /> Refresh
        </button>
      </div>

      <div className="bg-mc-cobble mc-block-border p-3 mb-6 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-mc-textMuted" />
          <span className="text-xs text-mc-textMuted font-pixel">Filters</span>
        </div>
        <label className="text-xs text-mc-textMuted font-pixel">Round</label>
        <select
          value={roundFilter}
          onChange={(e) => { setPage(1); setRoundFilter(e.target.value as RoundFilter); }}
          className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-xs px-2 py-1"
        >
          <option value="all">All</option>
          <option value="1">Round 1</option>
          <option value="2">Round 2</option>
          <option value="3">Round 3</option>
        </select>
        <label className="text-xs text-mc-textMuted font-pixel">Tournament</label>
        <select
          value={tournamentFilter}
          onChange={(e) => { setPage(1); setTournamentFilter(e.target.value); }}
          className="bg-mc-black mc-block-border-inset text-mc-textPrimary font-mono text-xs px-2 py-1 min-w-[180px]"
        >
          <option value="all">All</option>
          {tournaments.map(t => (
            <option key={t.id} value={t.id}>{t.name}</option>
          ))}
        </select>
        <label className="text-xs text-mc-textMuted font-pixel flex items-center gap-2">
          <input
            type="checkbox"
            checked={includeInactive}
            onChange={(e) => { setPage(1); setIncludeInactive(e.target.checked); }}
          />
          Include inactive
        </label>
      </div>

      {loading ? (
        <div className="flex flex-col items-center gap-4 py-12">
          <div className="font-pixel text-mc-grass text-sm animate-pulse">Loading...</div>
          <div className="w-64 h-4 bg-mc-black mc-block-border overflow-hidden">
            <div
              className="h-full bg-mc-grass"
              style={{ animation: 'mcLoad 1.5s steps(8) infinite', width: '60%' }}
            />
          </div>
        </div>
      ) : grouped.length === 0 ? (
        <div className="text-center py-10 text-mc-textMuted">No submissions found.</div>
      ) : (
        <div className="space-y-6">
          {grouped.map(group => {
            const byRound: Record<string, Submission[]> = { '1': [], '2': [], '3': [], other: [] };
            for (const s of group.submissions) {
              const r = s.round_number != null ? String(s.round_number) : 'other';
              if (r === '1' || r === '2' || r === '3') byRound[r].push(s);
              else byRound.other.push(s);
            }

            return (
              <div key={group.key} className="bg-mc-stone mc-block-border p-4">
                <div className="flex items-center gap-3 mb-4">
                  <img
                    src={getBotSpritePath(group.username ?? 'unknown')}
                    alt={group.username ?? 'unknown'}
                    width={24}
                    height={24}
                    style={{ imageRendering: 'pixelated' }}
                  />
                  <div className="font-pixel text-xs text-mc-textPrimary">{group.username}</div>
                  <span className="text-xs text-mc-textMuted">{group.submissions.length} submissions</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {(['1', '2', '3'] as const).map(round => (
                    <div key={round} className="bg-mc-cobble mc-block-border p-3">
                      <div className="font-pixel text-xs text-mc-gold mb-2">Round {round}</div>
                      {byRound[round].length === 0 ? (
                        <div className="text-xs text-mc-textMuted italic">No submissions</div>
                      ) : (
                        <div className="space-y-2">
                          {byRound[round].map(sub => (
                            <div key={sub.id} className="bg-mc-black mc-block-border p-2 flex items-center gap-2">
                              <img
                                src={getBotSpritePath(sub.bot_name ?? 'unknown')}
                                alt={sub.bot_name ?? 'unknown'}
                                width={18}
                                height={18}
                                style={{ imageRendering: 'pixelated' }}
                              />
                              <div className="flex-1 min-w-0">
                                <div className="text-xs text-mc-textPrimary truncate">{sub.bot_name}</div>
                                <div className="text-[10px] text-mc-textMuted">
                                  {new Date(sub.submitted_at).toLocaleString()} • {sub.submission_source?.toUpperCase() ?? 'UNKNOWN'}
                                </div>
                              </div>
                              <button
                                onClick={() => downloadSubmission(sub)}
                                className="mc-btn !py-0.5 !px-2 !text-[10px] flex items-center gap-1"
                                title="Download code snapshot"
                              >
                                <Download className="w-3 h-3" />
                              </button>
                              {sub.is_active && (
                                <span className="font-pixel text-[10px] px-1.5 py-0.5 bg-mc-black mc-block-border text-mc-grass">ACTIVE</span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {byRound.other.length > 0 && (
                  <div className="mt-3 bg-mc-cobble mc-block-border p-3">
                    <div className="font-pixel text-xs text-mc-textMuted mb-2">Unknown Round</div>
                    <div className="space-y-2">
                      {byRound.other.map(sub => (
                        <div key={sub.id} className="bg-mc-black mc-block-border p-2 flex items-center gap-2">
                          <img
                            src={getBotSpritePath(sub.bot_name ?? 'unknown')}
                            alt={sub.bot_name ?? 'unknown'}
                            width={18}
                            height={18}
                            style={{ imageRendering: 'pixelated' }}
                          />
                          <div className="flex-1 min-w-0">
                            <div className="text-xs text-mc-textPrimary truncate">{sub.bot_name}</div>
                            <div className="text-[10px] text-mc-textMuted">
                              {new Date(sub.submitted_at).toLocaleString()} • {sub.submission_source?.toUpperCase() ?? 'UNKNOWN'}
                            </div>
                          </div>
                          <button
                            onClick={() => downloadSubmission(sub)}
                            className="mc-btn !py-0.5 !px-2 !text-[10px] flex items-center gap-1"
                            title="Download code snapshot"
                          >
                            <Download className="w-3 h-3" />
                          </button>
                          {sub.is_active && (
                            <span className="font-pixel text-[10px] px-1.5 py-0.5 bg-mc-black mc-block-border text-mc-grass">ACTIVE</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 mt-6">
          <button
            onClick={() => setPage(p => Math.max(1, p - 1))}
            disabled={page <= 1}
            className="mc-btn !py-0.5 !px-2 !text-xs disabled:opacity-50"
          >
            Prev
          </button>
          <span className="text-xs text-mc-textMuted font-mono">Page {page} / {totalPages}</span>
          <button
            onClick={() => setPage(p => Math.min(totalPages, p + 1))}
            disabled={page >= totalPages}
            className="mc-btn !py-0.5 !px-2 !text-xs disabled:opacity-50"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
