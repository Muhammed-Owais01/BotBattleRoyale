'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import dynamic from 'next/dynamic';
import {
  Shield, Users, FileCode, Play, Trophy,
  Calendar, Hash, Swords, RefreshCw, Map,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { getBotSpritePath } from '@/lib/botSprite';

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
  const [testingPhaseEnabled, setTestingPhaseEnabled] = useState(false);
  const [savingTestingPhase, setSavingTestingPhase] = useState(false);
  const [competitionDayEnabled, setCompetitionDayEnabled] = useState(false);
  const [savingCompetitionDay, setSavingCompetitionDay] = useState(false);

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

      const testingRes = await fetch('/api/admin/testing-phase', { headers: headers() });
      if (testingRes.ok) {
        const d = await testingRes.json();
        setTestingPhaseEnabled(Boolean(d.testing_phase_enabled));
      }

      const compDayRes = await fetch('/api/admin/competition-day', { headers: headers() });
      if (compDayRes.ok) {
        const d = await compDayRes.json();
        setCompetitionDayEnabled(Boolean(d.competition_day_enabled));
      }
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

  const toggleTestingPhase = async () => {
    if (!token || savingTestingPhase) return;
    const nextEnabled = !testingPhaseEnabled;
    setSavingTestingPhase(true);
    try {
      const res = await fetch('/api/admin/testing-phase', {
        method: 'POST',
        headers: { ...headers(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ testing_phase_enabled: nextEnabled }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update testing phase');
      setTestingPhaseEnabled(Boolean(data.testing_phase_enabled));
      toast.success(nextEnabled
        ? 'Testing phase enabled. Practice Round selector is now available in Playground.'
        : 'Testing phase disabled. Practice Round selector is now hidden.');
      fetchData();
    } catch (err: any) {
      toast.error(err.message || 'Failed to update testing phase');
    } finally {
      setSavingTestingPhase(false);
    }
  };

  const toggleCompetitionDay = async () => {
    if (!token || savingCompetitionDay) return;
    const nextEnabled = !competitionDayEnabled;
    setSavingCompetitionDay(true);
    try {
      const res = await fetch('/api/admin/competition-day', {
        method: 'POST',
        headers: { ...headers(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ competition_day_enabled: nextEnabled }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update competition day');
      setCompetitionDayEnabled(Boolean(data.competition_day_enabled));
      toast.success(nextEnabled
        ? `Competition day enabled. Whitelisted ${data.users_updated ?? 0} users.`
        : `Competition day disabled. Removed whitelist for ${data.users_updated ?? 0} users.`);
      fetchData();
    } catch (err: any) {
      toast.error(err.message || 'Failed to update competition day');
    } finally {
      setSavingCompetitionDay(false);
    }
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

  const tabs = [
    { key: 'submissions' as const, label: 'Submissions', icon: FileCode, count: submissions.length },
    { key: 'users' as const, label: 'Users', icon: Users, count: users.length },
    { key: 'competitions' as const, label: 'Competitions', icon: Trophy, count: competitions.length },
  ];

  return (
    <div className="max-w-[1600px] mx-auto px-4 py-8 font-mono">
      <div className="flex items-center gap-3 mb-8">
        <div className="bg-mc-black mc-block-border p-2">
          <Shield className="w-6 h-6 text-mc-gold" />
        </div>
        <h1 className="font-pixel text-2xl text-mc-gold mc-gold-shadow">Admin Panel</h1>
      </div>

      {/* Tournament Manager Link */}
      <div className="bg-mc-cobble mc-block-border mb-6 flex flex-col sm:flex-row items-start sm:items-center gap-4 p-6">
        <div className="flex-1">
          <h2 className="font-pixel text-sm text-mc-textPrimary mb-1 flex items-center gap-2">
            <Swords className="w-5 h-5 text-mc-gold" /> Tournament Manager
          </h2>
          <p className="text-sm text-mc-textMuted">Create brackets, assign groups of 10, run winners/losers bracket rounds</p>
        </div>
        <button onClick={() => router.push('/admin/tournament')}
          className="mc-btn mc-btn-gold flex items-center gap-2">
          <Trophy className="w-4 h-4" /> Open Tournament
        </button>
      </div>

      {/* Map Editor Link */}
      <div className="bg-mc-cobble mc-block-border mb-6 flex flex-col sm:flex-row items-start sm:items-center gap-4 p-6">
        <div className="flex-1">
          <h2 className="font-pixel text-sm text-mc-textPrimary mb-1 flex items-center gap-2">
            <Map className="w-5 h-5 text-mc-gold" /> Fixed Map Editor
          </h2>
          <p className="text-sm text-mc-textMuted">Design deterministic spawn and battle maps per round for simulation and live tournament runs.</p>
        </div>
        <button onClick={() => router.push('/admin/map-editor')}
          className="mc-btn mc-btn-gold flex items-center gap-2">
          <Map className="w-4 h-4" /> Open Map Editor
        </button>
      </div>

      {/* Run Quick Competition */}
      <div className="bg-mc-cobble mc-block-border mb-6 flex flex-col sm:flex-row items-start sm:items-center gap-4 p-6">
        <div className="flex-1">
          <h2 className="font-pixel text-sm text-mc-textPrimary mb-1">Quick Competition</h2>
          <p className="text-sm text-mc-textMuted">{submissions.length} active bots — runs all in a single match</p>
        </div>
        <button onClick={runCompetition} disabled={runningComp || submissions.length < 2}
          className="mc-btn mc-btn-gold flex items-center gap-2 disabled:opacity-50">
          {runningComp ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
          {runningComp ? 'Running...' : 'Run Now'}
        </button>
      </div>

      {/* Testing Phase Toggle */}
      <div className="bg-mc-cobble mc-block-border mb-6 flex flex-col sm:flex-row items-start sm:items-center gap-4 p-6">
        <div className="flex-1">
          <h2 className="font-pixel text-sm text-mc-textPrimary mb-1">Testing Phase</h2>
          <p className="text-sm text-mc-textMuted">
            Enable only the Practice Round selector on Playground.
          </p>
        </div>
        <label className="flex items-center gap-3 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={testingPhaseEnabled}
            onChange={toggleTestingPhase}
            disabled={savingTestingPhase}
            className="w-4 h-4 accent-mc-grass"
          />
          <span className={`font-pixel text-xs ${testingPhaseEnabled ? 'text-mc-grass' : 'text-mc-textMuted'}`}>
            {savingTestingPhase ? 'UPDATING...' : testingPhaseEnabled ? 'ENABLED' : 'DISABLED'}
          </span>
        </label>
      </div>

      {/* Competition Day Toggle */}
      <div className="bg-mc-cobble mc-block-border mb-6 flex flex-col sm:flex-row items-start sm:items-center gap-4 p-6">
        <div className="flex-1">
          <h2 className="font-pixel text-sm text-mc-textPrimary mb-1">Competition Day</h2>
          <p className="text-sm text-mc-textMuted">
            Bulk-update whitelist for all non-admin users.
          </p>
        </div>
        <label className="flex items-center gap-3 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={competitionDayEnabled}
            onChange={toggleCompetitionDay}
            disabled={savingCompetitionDay}
            className="w-4 h-4 accent-mc-gold"
          />
          <span className={`font-pixel text-xs ${competitionDayEnabled ? 'text-mc-gold' : 'text-mc-textMuted'}`}>
            {savingCompetitionDay ? 'UPDATING...' : competitionDayEnabled ? 'ENABLED' : 'DISABLED'}
          </span>
        </label>
      </div>

      {/* Competition Result Viewer */}
      {compResult && (
        <div className="bg-mc-cobble mc-block-border p-6 mb-6">
          <h3 className="font-pixel text-sm text-mc-grass mb-3">Latest Competition Result</h3>
          <div className="mc-block-border overflow-hidden bg-mc-black mb-4"
            style={{ height: 'calc(100vh - 300px)', minHeight: 500, maxHeight: 750 }}>
            <GameRenderer frames={compResult.frames} results={compResult.results} />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-mc-black font-pixel text-xs text-mc-gold border-b-4 border-mc-grass">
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
                    <tr key={r.id} className={`font-mono text-mc-textPrimary hover:bg-mc-grass hover:bg-opacity-20 transition-colors ${i % 2 === 0 ? 'bg-mc-cobble' : 'bg-mc-stone'}`}>
                      <td className={`px-3 py-2 font-pixel ${
                        i === 0 ? 'text-mc-gold' : i === 1 ? 'text-mc-textMuted' : i === 2 ? 'text-mc-dirt' : 'text-mc-cobbleLight'
                      }`}>{r.placement}</td>
                      <td className="px-3 py-2 font-mono text-mc-textPrimary">
                        <div className="flex items-center gap-2">
                          <img
                            src={getBotSpritePath(r.id ?? 'unknown')}
                            alt={r.id ?? 'unknown'}
                            width={24}
                            height={24}
                            style={{ imageRendering: 'pixelated' }}
                          />
                          {r.id}
                        </div>
                      </td>
                      <td className="text-right px-3 py-2 text-mc-redstone">{r.kills}</td>
                      <td className="text-right px-3 py-2 text-mc-goldDark">{r.damage_dealt}</td>
                      <td className="text-right px-3 py-2 text-mc-sky">{r.survived_turns}</td>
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
            className={`flex items-center gap-2 px-4 py-2.5 mc-block-border font-pixel text-xs transition-all whitespace-nowrap
              ${tab === t.key ? 'text-mc-gold shadow-mc-glow bg-mc-stone' : 'text-mc-textMuted hover:text-mc-textPrimary hover:bg-mc-stone bg-mc-cobble'}`}>
            <t.icon className="w-4 h-4" /> {t.label}
            <span className="bg-mc-black mc-block-border px-1.5 py-0.5 text-xs font-mono">{t.count}</span>
          </button>
        ))}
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
      ) : (
        <>
          {tab === 'submissions' && (
            <div className="space-y-3">
              {submissions.length === 0 ? (
                <p className="text-mc-textMuted text-center py-8 font-mono">No active submissions</p>
              ) : submissions.map((s: any) => (
                <div key={s.id} className="bg-mc-stone mc-block-border p-4 flex items-center gap-4 hover:shadow-mc-glow transition-all">
                  <img
                    src={getBotSpritePath(s.bot_name ?? 'unknown')}
                    alt={s.bot_name ?? 'unknown'}
                    width={28}
                    height={28}
                    style={{ imageRendering: 'pixelated' }}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="font-mono text-sm text-mc-textPrimary">{s.bot_name}</div>
                    <div className="text-xs text-mc-textMuted">by {s.username} • {new Date(s.submitted_at).toLocaleDateString()}</div>
                  </div>
                  {s.is_active && <span className="font-pixel text-xs px-2 py-0.5 bg-mc-black mc-block-border text-mc-grass">ACTIVE</span>}
                </div>
              ))}
            </div>
          )}

          {tab === 'users' && (
            <div className="overflow-x-auto bg-mc-cobble mc-block-border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-mc-black font-pixel text-xs text-mc-gold border-b-4 border-mc-grass">
                    <th className="text-left px-4 py-2">Username</th>
                    <th className="text-left px-4 py-2">Email</th>
                    <th className="text-right px-4 py-2">Role</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u: any, i: number) => (
                    <tr key={u.id} className={`font-mono hover:bg-mc-grass hover:bg-opacity-20 transition-colors ${i % 2 === 0 ? 'bg-mc-cobble' : 'bg-mc-stone'}`}>
                      <td className="px-4 py-3 font-mono text-mc-grass">{u.username}</td>
                      <td className="px-4 py-3 text-mc-textMuted">{u.email}</td>
                      <td className="text-right px-4 py-3">
                        {u.is_admin
                          ? <span className="font-pixel text-xs bg-mc-black mc-block-border text-mc-gold px-2 py-0.5">Admin</span>
                          : <span className="text-xs text-mc-textMuted">User</span>}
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
                <p className="text-mc-textMuted text-center py-8 font-mono">No competitions run yet</p>
              ) : competitions.map((c: any) => (
                <div key={c.id} className="bg-mc-stone mc-block-border p-4 hover:shadow-mc-glow transition-all">
                  <div className="flex items-center gap-3 mb-2">
                    <Trophy className="w-4 h-4 text-mc-gold" />
                    <span className="font-pixel text-xs text-mc-textPrimary">{c.competition_name}</span>
                    <span className="text-xs text-mc-textMuted ml-auto flex items-center gap-1 font-mono">
                      <Calendar className="w-3 h-3" /> {new Date(c.run_at).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex items-center gap-4 text-xs text-mc-textMuted font-mono">
                    <span className="flex items-center gap-1"><Hash className="w-3 h-3" /> {c.total_turns} turns</span>
                    <span>{(c.results || []).length} bots</span>
                    {c.results?.[0] && (
                      <span className="text-mc-gold flex items-center gap-1">
                        Winner:
                        <img
                          src={getBotSpritePath(c.results.find((r: any) => r.placement === 1)?.id ?? 'unknown')}
                          alt={c.results.find((r: any) => r.placement === 1)?.id ?? 'unknown'}
                          width={20}
                          height={20}
                          style={{ imageRendering: 'pixelated' }}
                        />
                        {c.results.find((r: any) => r.placement === 1)?.id || 'N/A'}
                      </span>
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
