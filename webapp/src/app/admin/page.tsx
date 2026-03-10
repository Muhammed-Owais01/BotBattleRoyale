'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import dynamic from 'next/dynamic';
import {
  Shield, Users, FileCode, Play, Trophy,
  Calendar, Hash, ChevronDown, ChevronUp, Swords, RefreshCw,
} from 'lucide-react';
import toast from 'react-hot-toast';

const GameRenderer = dynamic(() => import('@/components/GameRenderer'), { ssr: false });

export default function AdminPage() {
  const { user, token, loading: authLoading } = useAuth();
  const router = useRouter();
  const [tab, setTab] = useState<'submissions' | 'users' | 'competitions'>('submissions');
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [competitions, setCompetitions] = useState<any[]>([]);
  const [runningComp, setRunningComp] = useState(false);
  const [compResult, setCompResult] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const headers = useCallback(() => ({ Authorization: `Bearer ${token}` }), [token]);

  const fetchData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [subRes, usrRes, compRes] = await Promise.all([
        fetch('/api/admin/submissions', { headers: headers() }),
        fetch('/api/admin/users', { headers: headers() }),
        fetch('/api/admin/competitions', { headers: headers() }),
      ]);
      if (subRes.ok) { const d = await subRes.json(); setSubmissions(d.submissions ?? []); }
      if (usrRes.ok) { const d = await usrRes.json(); setUsers(d.users ?? []); }
      if (compRes.ok) { const d = await compRes.json(); setCompetitions(d.competitions ?? []); }
    } catch {}
    setLoading(false);
  }, [token, headers]);

  useEffect(() => { fetchData(); }, [fetchData]);
  useEffect(() => {
    if (!authLoading && (!user || !user.is_admin)) router.push('/');
  }, [user, authLoading, router]);

  const runCompetition = async () => {
    if (runningComp || !token) return;
    setRunningComp(true);
    setCompResult(null);
    try {
      const res = await fetch('/api/admin/run-competition', {
        method: 'POST',
        headers: { ...headers(), 'Content-Type': 'application/json' },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setCompResult(data);
      toast.success(`Competition finished in ${data.total_turns} turns!`);
      fetchData();
    } catch (err: any) {
      toast.error(err.message || 'Competition failed');
    } finally {
      setRunningComp(false);
    }
  };

  if (authLoading || !user?.is_admin) {
    return (
      <div className="min-h-[calc(100vh-64px)] flex items-center justify-center">
        <div className="flex flex-col items-center gap-4 p-8">
          <div className="font-pixel text-sw-cyan text-sm animate-pulse">Loading...</div>
          <div className="w-64 h-4 bg-sw-deep border border-sw-border overflow-hidden">
            <div
              className="h-full bg-sw-cyan"
              style={{ animation: 'swLoad 1.5s steps(8) infinite', width: '60%' }}
            />
          </div>
        </div>
      </div>
    );
  }

  const tabs = [
    { key: 'submissions' as const, label: 'Submissions', icon: FileCode, count: submissions.length },
    { key: 'users' as const, label: 'Users', icon: Users, count: users.length },
    { key: 'competitions' as const, label: 'Competitions', icon: Trophy, count: competitions.length },
  ];

  return (
    <div className="max-w-[1600px] mx-auto px-4 py-8 font-mono">
      <div className="flex items-center gap-3 mb-8">
        <div className="bg-sw-deep border border-sw-border p-2">
          <Shield className="w-6 h-6 text-sw-gold" />
        </div>
        <h1 className="font-pixel text-2xl text-sw-gold sw-title-gold">Admin Panel</h1>
      </div>

      {/* Tournament Manager Link */}
      <div className="sw-card mb-6 flex flex-col sm:flex-row items-start sm:items-center gap-4 p-6">
        <div className="flex-1">
          <h2 className="font-pixel text-sm text-sw-textPrimary mb-1 flex items-center gap-2">
            <Swords className="w-5 h-5 text-sw-gold" /> Tournament Manager
          </h2>
          <p className="text-sm text-sw-textMuted">Create brackets, assign groups of 10, run winners/losers bracket rounds</p>
        </div>
        <button onClick={() => router.push('/admin/tournament')}
          className="sw-btn sw-btn-gold flex items-center gap-2">
          <Trophy className="w-4 h-4" /> Open Tournament
        </button>
      </div>

      {/* Run Quick Competition */}
      <div className="sw-card mb-6 flex flex-col sm:flex-row items-start sm:items-center gap-4 p-6">
        <div className="flex-1">
          <h2 className="font-pixel text-sm text-sw-textPrimary mb-1">Quick Competition</h2>
          <p className="text-sm text-sw-textMuted">{submissions.length} active bots — runs all in a single match</p>
        </div>
        <button onClick={runCompetition} disabled={runningComp || submissions.length < 2}
          className="sw-btn sw-btn-gold flex items-center gap-2 disabled:opacity-50">
          {runningComp ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
          {runningComp ? 'Running...' : 'Run Now'}
        </button>
      </div>

      {/* Competition Result Viewer */}
      {compResult && (
        <div className="sw-card p-6 mb-6">
          <h3 className="font-pixel text-sm text-sw-cyan mb-3">Latest Competition Result</h3>
          <div className="border border-sw-border overflow-hidden bg-sw-deep mb-4"
            style={{ height: 'calc(100vh - 300px)', minHeight: 500, maxHeight: 750 }}>
            <GameRenderer frames={compResult.frames} results={compResult.results} />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-sw-deep font-pixel text-xs text-sw-cyan border-b border-sw-cyan/30">
                  <th className="text-left px-3 py-2">#</th>
                  <th className="text-left px-3 py-2">Bot</th>
                  <th className="text-right px-3 py-2">Kills</th>
                  <th className="text-right px-3 py-2">Damage</th>
                  <th className="text-right px-3 py-2">Survived</th>
                </tr>
              </thead>
              <tbody>
                {compResult.results
                  .sort((a: any, b: any) => a.placement - b.placement)
                  .map((r: any, i: number) => (
                    <tr key={r.id} className={`font-mono text-sw-textPrimary hover:bg-sw-cyan/5 transition-colors ${i % 2 === 0 ? 'bg-sw-panel' : 'bg-sw-navy'}`}>
                      <td className={`px-3 py-2 font-pixel ${
                        i === 0 ? 'text-sw-gold' : i === 1 ? 'text-sw-textMuted' : i === 2 ? 'text-sw-purple' : 'text-sw-muted'
                      }`}>{r.placement}</td>
                      <td className="px-3 py-2 font-mono text-sw-textPrimary">{r.id}</td>
                      <td className="text-right px-3 py-2 text-sw-red">{r.kills}</td>
                      <td className="text-right px-3 py-2 text-sw-goldDark">{r.damage_dealt}</td>
                      <td className="text-right px-3 py-2 text-sw-purple">{r.survived_turns}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 mb-6 overflow-x-auto">
        {tabs.map(t => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`flex items-center gap-2 px-4 py-2.5 border font-pixel text-xs transition-all whitespace-nowrap
              ${tab === t.key ? 'text-sw-cyan shadow-sw-glow bg-sw-navy border-sw-cyan/40' : 'text-sw-textMuted hover:text-sw-textPrimary hover:bg-sw-navy border-sw-border'}`}>
            <t.icon className="w-4 h-4" /> {t.label}
            <span className="bg-sw-deep border border-sw-border px-1.5 py-0.5 text-xs font-mono">{t.count}</span>
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex flex-col items-center gap-4 py-12">
          <div className="font-pixel text-sw-cyan text-sm animate-pulse">Loading...</div>
          <div className="w-64 h-4 bg-sw-deep border border-sw-border overflow-hidden">
            <div
              className="h-full bg-sw-cyan"
              style={{ animation: 'swLoad 1.5s steps(8) infinite', width: '60%' }}
            />
          </div>
        </div>
      ) : (
        <>
          {tab === 'submissions' && (
            <div className="space-y-3">
              {submissions.length === 0 ? (
                <p className="text-sw-textMuted text-center py-8 font-mono">No active submissions</p>
              ) : submissions.map((s: any) => (
                <div key={s.id} className="sw-card p-4 flex items-center gap-4 hover:shadow-sw-glow transition-all">
                  <div className="w-3 h-3" style={{ backgroundColor: `rgb(${(s.color || [200,200,200]).join(',')})` }} />
                  <div className="flex-1 min-w-0">
                    <div className="font-mono text-sm text-sw-textPrimary">{s.bot_name}</div>
                    <div className="text-xs text-sw-textMuted">by {s.username} • {new Date(s.submitted_at).toLocaleDateString()}</div>
                  </div>
                  {s.is_active && <span className="font-pixel text-xs px-2 py-0.5 bg-sw-deep border border-sw-cyan/30 text-sw-cyan">ACTIVE</span>}
                </div>
              ))}
            </div>
          )}

          {tab === 'users' && (
            <div className="overflow-x-auto sw-card">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-sw-deep font-pixel text-xs text-sw-cyan border-b border-sw-cyan/30">
                    <th className="text-left px-4 py-2">Username</th>
                    <th className="text-left px-4 py-2">Email</th>
                    <th className="text-right px-4 py-2">Role</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u: any, i: number) => (
                    <tr key={u.id} className={`font-mono hover:bg-sw-cyan/5 transition-colors ${i % 2 === 0 ? 'bg-sw-panel' : 'bg-sw-navy'}`}>
                      <td className="px-4 py-3 font-mono text-sw-cyan">{u.username}</td>
                      <td className="px-4 py-3 text-sw-textMuted">{u.email}</td>
                      <td className="text-right px-4 py-3">
                        {u.is_admin
                          ? <span className="font-pixel text-xs bg-sw-deep border border-sw-gold/30 text-sw-gold px-2 py-0.5">Admin</span>
                          : <span className="text-xs text-sw-textMuted">User</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'competitions' && (
            <div className="space-y-3">
              {competitions.length === 0 ? (
                <p className="text-sw-textMuted text-center py-8 font-mono">No competitions run yet</p>
              ) : competitions.map((c: any) => (
                <div key={c.id} className="sw-card p-4 hover:shadow-sw-glow transition-all">
                  <div className="flex items-center gap-3 mb-2">
                    <Trophy className="w-4 h-4 text-sw-gold" />
                    <span className="font-pixel text-xs text-sw-textPrimary">{c.competition_name}</span>
                    <span className="text-xs text-sw-textMuted ml-auto flex items-center gap-1 font-mono">
                      <Calendar className="w-3 h-3" /> {new Date(c.run_at).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex items-center gap-4 text-xs text-sw-textMuted font-mono">
                    <span className="flex items-center gap-1"><Hash className="w-3 h-3" /> {c.total_turns} turns</span>
                    <span>{(c.results || []).length} bots</span>
                    {c.results?.[0] && (
                      <span className="text-sw-gold">Winner: {c.results.find((r: any) => r.placement === 1)?.id || 'N/A'}</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
