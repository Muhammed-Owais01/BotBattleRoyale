'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import dynamic from 'next/dynamic';
import {
  Shield, Users, FileCode, Play, Loader2, Trophy,
  Calendar, Hash, ChevronDown, ChevronUp, Swords,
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
        <Loader2 className="w-8 h-8 animate-spin text-purple-400" />
      </div>
    );
  }

  const tabs = [
    { key: 'submissions' as const, label: 'Submissions', icon: FileCode, count: submissions.length },
    { key: 'users' as const, label: 'Users', icon: Users, count: users.length },
    { key: 'competitions' as const, label: 'Competitions', icon: Trophy, count: competitions.length },
  ];

  return (
    <div className="max-w-[1600px] mx-auto px-4 py-8">
      <div className="flex items-center gap-3 mb-8">
        <Shield className="w-8 h-8 text-purple-400" />
        <h1 className="text-3xl font-bold gradient-text" style={{ fontFamily: 'var(--font-orbitron)' }}>Admin Panel</h1>
      </div>

      {/* Tournament Manager Link */}
      <div className="card mb-6 flex flex-col sm:flex-row items-start sm:items-center gap-4 border-yellow-500/20 bg-gradient-to-r from-yellow-500/5 to-transparent">
        <div className="flex-1">
          <h2 className="font-semibold text-white mb-1 flex items-center gap-2">
            <Swords className="w-5 h-5 text-yellow-400" /> Tournament Manager
          </h2>
          <p className="text-sm text-slate-500">Create brackets, assign groups of 10, run winners/losers bracket rounds</p>
        </div>
        <button onClick={() => router.push('/admin/tournament')}
          className="btn-primary flex items-center gap-2 !bg-gradient-to-r !from-yellow-600 !to-amber-600 hover:!from-yellow-500 hover:!to-amber-500">
          <Trophy className="w-4 h-4" /> Open Tournament
        </button>
      </div>

      {/* Run Quick Competition */}
      <div className="card mb-6 flex flex-col sm:flex-row items-start sm:items-center gap-4">
        <div className="flex-1">
          <h2 className="font-semibold text-white mb-1">Quick Competition</h2>
          <p className="text-sm text-slate-500">{submissions.length} active bots — runs all in a single match</p>
        </div>
        <button onClick={runCompetition} disabled={runningComp || submissions.length < 2}
          className="btn-primary flex items-center gap-2 disabled:opacity-50">
          {runningComp ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
          {runningComp ? 'Running...' : 'Run Now'}
        </button>
      </div>

      {/* Competition Result Viewer */}
      {compResult && (
        <div className="card mb-6">
          <h3 className="font-semibold text-white mb-3">Latest Competition Result</h3>
          <div className="rounded-xl overflow-hidden border border-[var(--border-color)] bg-[#050510] mb-4"
            style={{ height: 'calc(100vh - 300px)', minHeight: 500, maxHeight: 750 }}>
            <GameRenderer frames={compResult.frames} results={compResult.results} />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-slate-500 border-b border-[var(--border-color)]">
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
                    <tr key={r.id} className="border-b border-[var(--border-color)] last:border-0">
                      <td className="px-3 py-2 font-bold" style={{
                        color: i === 0 ? '#facc15' : i === 1 ? '#cbd5e1' : i === 2 ? '#fb923c' : '#64748b'
                      }}>{r.placement}</td>
                      <td className="px-3 py-2 font-mono text-slate-300">{r.id}</td>
                      <td className="text-right px-3 py-2 text-red-400">{r.kills}</td>
                      <td className="text-right px-3 py-2 text-orange-400">{r.damage_dealt}</td>
                      <td className="text-right px-3 py-2 text-cyan-400">{r.survived_turns}</td>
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
            className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-all whitespace-nowrap
              ${tab === t.key ? 'text-purple-300 bg-purple-500/10 border border-purple-500/30' : 'text-slate-400 hover:text-white hover:bg-white/5 border border-transparent'}`}>
            <t.icon className="w-4 h-4" /> {t.label}
            <span className="bg-white/10 px-1.5 py-0.5 rounded text-xs">{t.count}</span>
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin text-purple-400" />
        </div>
      ) : (
        <>
          {tab === 'submissions' && (
            <div className="space-y-3">
              {submissions.length === 0 ? (
                <p className="text-slate-500 text-center py-8">No active submissions</p>
              ) : submissions.map((s: any) => (
                <div key={s.id} className="card !p-4 flex items-center gap-4">
                  <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: `rgb(${(s.color || [200,200,200]).join(',')})` }} />
                  <div className="flex-1 min-w-0">
                    <div className="font-mono text-sm text-white">{s.bot_name}</div>
                    <div className="text-xs text-slate-500">by {s.username} • {new Date(s.submitted_at).toLocaleDateString()}</div>
                  </div>
                  {s.is_active && <span className="text-[10px] px-1.5 py-0.5 rounded bg-green-500/20 text-green-400">ACTIVE</span>}
                </div>
              ))}
            </div>
          )}

          {tab === 'users' && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-slate-500 border-b border-[var(--border-color)]">
                    <th className="text-left px-4 py-2">Username</th>
                    <th className="text-left px-4 py-2">Email</th>
                    <th className="text-right px-4 py-2">Role</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u: any) => (
                    <tr key={u.id} className="border-b border-[var(--border-color)] last:border-0 hover:bg-white/5">
                      <td className="px-4 py-3 font-mono text-cyan-400">{u.username}</td>
                      <td className="px-4 py-3 text-slate-400">{u.email}</td>
                      <td className="text-right px-4 py-3">
                        {u.is_admin
                          ? <span className="text-xs bg-purple-500/20 text-purple-300 px-2 py-0.5 rounded">Admin</span>
                          : <span className="text-xs text-slate-500">User</span>}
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
                <p className="text-slate-500 text-center py-8">No competitions run yet</p>
              ) : competitions.map((c: any) => (
                <div key={c.id} className="card !p-4">
                  <div className="flex items-center gap-3 mb-2">
                    <Trophy className="w-4 h-4 text-yellow-400" />
                    <span className="font-semibold text-white text-sm">{c.competition_name}</span>
                    <span className="text-xs text-slate-500 ml-auto flex items-center gap-1">
                      <Calendar className="w-3 h-3" /> {new Date(c.run_at).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex items-center gap-4 text-xs text-slate-500">
                    <span className="flex items-center gap-1"><Hash className="w-3 h-3" /> {c.total_turns} turns</span>
                    <span>{(c.results || []).length} bots</span>
                    {c.results?.[0] && (
                      <span className="text-yellow-400">Winner: {c.results.find((r: any) => r.placement === 1)?.id || 'N/A'}</span>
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
