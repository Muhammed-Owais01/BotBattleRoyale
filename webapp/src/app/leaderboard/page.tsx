'use client';

import { useState, useEffect } from 'react';
import { Trophy, Medal, Swords, Zap, Calendar, Hash, Loader2 } from 'lucide-react';

interface LeaderEntry {
  bot_id: string;
  wins: number;
  total_kills: number;
  total_damage: number;
  avg_placement: number;
  competitions: number;
  color: number[];
  username: string | null;
}

interface CompHistory {
  id: string;
  competition_name: string;
  run_at: string;
  total_turns: number;
  results: any[];
}

export default function LeaderboardPage() {
  const [leaderboard, setLeaderboard] = useState<LeaderEntry[]>([]);
  const [history, setHistory] = useState<CompHistory[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'leaderboard' | 'history'>('leaderboard');

  useEffect(() => {
    Promise.all([
      fetch('/api/leaderboard').then(r => r.json()),
      fetch('/api/leaderboard/history').then(r => r.json()),
    ]).then(([lb, hist]) => {
      setLeaderboard(lb.leaderboard ?? []);
      setHistory(hist.competitions ?? []);
    }).catch(() => {}).finally(() => setLoading(false));
  }, []);

  const placementIcon = (i: number) => {
    if (i === 0) return <Trophy className="w-5 h-5 text-yellow-400" />;
    if (i === 1) return <Medal className="w-5 h-5 text-slate-300" />;
    if (i === 2) return <Medal className="w-5 h-5 text-orange-400" />;
    return <span className="w-5 text-center text-slate-500 font-mono text-sm">{i + 1}</span>;
  };

  return (
    <div className="max-w-5xl mx-auto px-4 py-8">
      <div className="flex items-center gap-3 mb-8">
        <Trophy className="w-8 h-8 text-yellow-400" />
        <h1 className="font-[var(--font-orbitron)] text-3xl font-bold gradient-text">Leaderboard</h1>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 mb-6">
        <button onClick={() => setTab('leaderboard')}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-all
            ${tab === 'leaderboard' ? 'text-purple-300 bg-purple-500/10 border border-purple-500/30' : 'text-slate-400 hover:text-white border border-transparent'}`}>
          Rankings
        </button>
        <button onClick={() => setTab('history')}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-all
            ${tab === 'history' ? 'text-purple-300 bg-purple-500/10 border border-purple-500/30' : 'text-slate-400 hover:text-white border border-transparent'}`}>
          Competition History
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="w-8 h-8 animate-spin text-purple-400" /></div>
      ) : tab === 'leaderboard' ? (
        leaderboard.length === 0 ? (
          <div className="text-center py-16 text-slate-500">
            <Trophy className="w-16 h-16 mx-auto mb-4 opacity-20" />
            <p>No competition data yet. Check back after a competition is run!</p>
          </div>
        ) : (
          <div className="space-y-3">
            {leaderboard.map((entry, i) => (
              <div key={entry.bot_id}
                className={`card !p-4 flex items-center gap-4 ${i === 0 ? 'glow-purple border-yellow-500/30' : ''}`}>
                <div className="flex-shrink-0 w-8 flex justify-center">{placementIcon(i)}</div>
                <div className="w-4 h-4 rounded-sm flex-shrink-0"
                  style={{ backgroundColor: `rgb(${(entry.color || [200,200,200]).join(',')})` }} />
                <div className="flex-1 min-w-0">
                  <div className="font-mono text-sm text-white truncate">{entry.bot_id}</div>
                  {entry.username && <div className="text-xs text-slate-500">by {entry.username}</div>}
                </div>
                <div className="flex gap-6 text-xs flex-shrink-0">
                  <div className="text-center">
                    <div className="text-yellow-400 font-bold text-lg">{entry.wins}</div>
                    <div className="text-slate-500">Wins</div>
                  </div>
                  <div className="text-center hidden sm:block">
                    <div className="text-red-400 font-bold text-lg">{entry.total_kills}</div>
                    <div className="text-slate-500">Kills</div>
                  </div>
                  <div className="text-center hidden sm:block">
                    <div className="text-orange-400 font-bold text-lg">{Math.round(entry.total_damage)}</div>
                    <div className="text-slate-500">Damage</div>
                  </div>
                  <div className="text-center">
                    <div className="text-cyan-400 font-bold text-lg">{entry.avg_placement.toFixed(1)}</div>
                    <div className="text-slate-500">Avg Place</div>
                  </div>
                  <div className="text-center hidden md:block">
                    <div className="text-slate-300 font-bold text-lg">{entry.competitions}</div>
                    <div className="text-slate-500">Comps</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        history.length === 0 ? (
          <div className="text-center py-16 text-slate-500">
            <Calendar className="w-16 h-16 mx-auto mb-4 opacity-20" />
            <p>No competitions have been run yet.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {history.map((comp) => (
              <div key={comp.id} className="card">
                <div className="flex items-center gap-3 mb-4">
                  <Swords className="w-5 h-5 text-purple-400" />
                  <h3 className="font-semibold text-white">{comp.competition_name}</h3>
                  <span className="ml-auto text-xs text-slate-500 flex items-center gap-1">
                    <Calendar className="w-3 h-3" /> {new Date(comp.run_at).toLocaleString()}
                  </span>
                </div>
                <div className="flex gap-4 text-xs text-slate-500 mb-3">
                  <span className="flex items-center gap-1"><Hash className="w-3 h-3" /> {comp.total_turns} turns</span>
                  <span className="flex items-center gap-1"><Zap className="w-3 h-3" /> {(comp.results ?? []).length} bots</span>
                </div>
                {(comp.results ?? []).length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-xs text-slate-500 border-b border-[var(--border-color)]">
                          <th className="text-left px-3 py-1">#</th>
                          <th className="text-left px-3 py-1">Bot</th>
                          <th className="text-right px-3 py-1">Kills</th>
                          <th className="text-right px-3 py-1">Damage</th>
                          <th className="text-right px-3 py-1">Survived</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...comp.results].sort((a: any, b: any) => a.placement - b.placement).map((r: any) => (
                          <tr key={r.id} className="border-b border-[var(--border-color)] last:border-0">
                            <td className="px-3 py-1.5 font-bold"
                              style={{ color: r.placement === 1 ? '#facc15' : r.placement === 2 ? '#cbd5e1' : '#64748b' }}>
                              {r.placement}
                            </td>
                            <td className="px-3 py-1.5 font-mono text-slate-300">{r.id}</td>
                            <td className="text-right px-3 py-1.5 text-red-400">{r.kills}</td>
                            <td className="text-right px-3 py-1.5 text-orange-400">{r.damage_dealt}</td>
                            <td className="text-right px-3 py-1.5 text-cyan-400">{r.survived_turns}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ))}
          </div>
        )
      )}
    </div>
  );
}
