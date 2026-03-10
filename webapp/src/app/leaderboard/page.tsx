'use client';

import { useState, useEffect } from 'react';
import { Trophy, Medal, Swords, Zap, Calendar, Hash } from 'lucide-react';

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
    if (i === 0) return <Trophy className="w-5 h-5 text-sw-gold" />;
    if (i === 1) return <Medal className="w-5 h-5 text-sw-textMuted" />;
    if (i === 2) return <Medal className="w-5 h-5 text-sw-purple" />;
    return <span className="w-5 text-center text-sw-textMuted font-mono text-sm">{i + 1}</span>;
  };

  return (
    <div className="max-w-5xl mx-auto px-4 py-8">
      <div className="flex items-center gap-3 mb-8">
        <Trophy className="w-8 h-8 text-sw-gold" />
        <h1 className="font-pixel text-2xl text-sw-gold sw-title-gold">Hall of Fame</h1>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 mb-6">
        <button onClick={() => setTab('leaderboard')}
          className={`font-pixel text-xs px-4 py-2 border transition-all
            ${tab === 'leaderboard' ? 'bg-sw-navy shadow-sw-glow text-sw-cyan border-sw-cyan/40' : 'text-sw-textMuted hover:bg-sw-navy hover:text-sw-textPrimary border-sw-border'}`}>
          Rankings
        </button>
        <button onClick={() => setTab('history')}
          className={`font-pixel text-xs px-4 py-2 border transition-all
            ${tab === 'history' ? 'bg-sw-navy shadow-sw-glow text-sw-cyan border-sw-cyan/40' : 'text-sw-textMuted hover:bg-sw-navy hover:text-sw-textPrimary border-sw-border'}`}>
          Competition History
        </button>
      </div>

      {loading ? (
        <div className="flex flex-col items-center gap-4 p-8">
          <div className="font-pixel text-sw-cyan text-sm animate-pulse">Loading...</div>
          <div className="w-64 h-4 bg-sw-deep border border-sw-border overflow-hidden">
            <div
              className="h-full bg-sw-cyan"
              style={{ animation: 'swLoad 1.5s steps(8) infinite', width: '60%' }}
            />
          </div>
          <div className="font-mono text-sw-textMuted text-sm">
            Tip: The strongest bots always check their surroundings first.
          </div>
        </div>
      ) : tab === 'leaderboard' ? (
        leaderboard.length === 0 ? (
          <div className="text-center py-16 text-sw-textMuted">
            <Trophy className="w-16 h-16 mx-auto mb-4 opacity-20" />
            <p className="font-mono">No competition data yet. Check back after a competition is run!</p>
          </div>
        ) : (
          <div className="space-y-3">
            {leaderboard.map((entry, i) => (
              <div key={entry.bot_id}
                className={`sw-card p-4 flex items-center gap-4 transition-all
                  ${i === 0 ? 'border-sw-gold/40 shadow-sw-glow-gold' : ''}
                  ${i === 1 ? 'border-sw-textMuted/30' : ''}
                  ${i === 2 ? 'border-sw-purple/30' : ''}
                `}>
                <div className="w-10 flex-shrink-0 text-center">{placementIcon(i)}</div>
                <div className="w-4 h-4 flex-shrink-0"
                  style={{ backgroundColor: `rgb(${(entry.color || [200,200,200]).join(',')})` }} />
                <div className="flex-1 min-w-0">
                  <div className="font-mono text-base text-sw-cyan truncate">{entry.bot_id}</div>
                  {entry.username && <div className="text-xs text-sw-textMuted">by {entry.username}</div>}
                </div>
                <div className="flex items-center gap-6 text-right">
                  <div>
                    <div className="font-pixel text-xs text-sw-textMuted">Wins</div>
                    <div className="font-mono text-lg text-sw-green font-bold">{entry.wins}</div>
                  </div>
                  <div className="hidden sm:block">
                    <div className="font-pixel text-xs text-sw-textMuted">Kills</div>
                    <div className="font-mono text-lg text-sw-red font-bold">{entry.total_kills}</div>
                  </div>
                  <div className="hidden sm:block">
                    <div className="font-pixel text-xs text-sw-textMuted">Damage</div>
                    <div className="font-mono text-lg text-sw-goldDark font-bold">{Math.round(entry.total_damage)}</div>
                  </div>
                  <div>
                    <div className="font-pixel text-xs text-sw-textMuted">XP</div>
                    <div className="font-mono text-lg text-sw-purple font-bold">{entry.avg_placement.toFixed(1)}</div>
                  </div>
                  <div className="hidden md:block">
                    <div className="font-pixel text-xs text-sw-textMuted">Comps</div>
                    <div className="font-mono text-lg text-sw-textMuted font-bold">{entry.competitions}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        history.length === 0 ? (
          <div className="text-center py-16 text-sw-textMuted">
            <Calendar className="w-16 h-16 mx-auto mb-4 opacity-20" />
            <p className="font-mono">No competitions have been run yet.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {history.map((comp) => (
              <div key={comp.id} className="sw-card p-4">
                <div className="flex items-center gap-3 mb-4">
                  <Swords className="w-5 h-5 text-sw-cyan" />
                  <h3 className="font-pixel text-xs text-sw-cyan">{comp.competition_name}</h3>
                  <span className="ml-auto font-mono text-xs text-sw-textMuted flex items-center gap-1">
                    <Calendar className="w-3 h-3" /> {new Date(comp.run_at).toLocaleString()}
                  </span>
                </div>
                <div className="flex gap-4 font-mono text-xs text-sw-textMuted mb-3">
                  <span className="flex items-center gap-1"><Hash className="w-3 h-3" /> {comp.total_turns} turns</span>
                  <span className="flex items-center gap-1"><Zap className="w-3 h-3" /> {(comp.results ?? []).length} bots</span>
                </div>
                {(comp.results ?? []).length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm border border-sw-border">
                      <thead>
                        <tr className="bg-sw-deep font-pixel text-xs text-sw-cyan border-b border-sw-cyan/30">
                          <th className="text-left px-3 py-1">#</th>
                          <th className="text-left px-3 py-1">Bot</th>
                          <th className="text-right px-3 py-1">Kills</th>
                          <th className="text-right px-3 py-1">Damage</th>
                          <th className="text-right px-3 py-1">Survived</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...comp.results].sort((a: any, b: any) => a.placement - b.placement).map((r: any, ri: number) => (
                          <tr key={r.id} className={`font-mono text-sw-textPrimary border-b border-sw-border/50 last:border-0 ${ri % 2 === 0 ? 'bg-sw-panel' : 'bg-sw-navy'}`}>
                            <td className="px-3 py-1.5 font-bold"
                              style={{ color: r.placement === 1 ? '#FFD700' : r.placement === 2 ? '#6677aa' : '#3344665' }}>
                              {r.placement}
                            </td>
                            <td className="px-3 py-1.5 text-sw-textPrimary">{r.id}</td>
                            <td className="text-right px-3 py-1.5 text-sw-red">{r.kills}</td>
                            <td className="text-right px-3 py-1.5 text-sw-goldDark">{r.damage_dealt}</td>
                            <td className="text-right px-3 py-1.5 text-sw-purple">{r.survived_turns}</td>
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
