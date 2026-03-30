'use client';

import { useState, useEffect } from 'react';
import { Trophy, Medal, Swords, Zap, Calendar, Hash } from 'lucide-react';
import { getBotSpritePath } from '@/lib/botSprite';
import { updateBotSpriteRegistry } from '@/lib/botSprite';

interface LeaderEntry {
  bot_id: string;
  wins: number;
  total_kills: number;
  total_damage: number;
  avg_placement: number;
  competitions: number;
  color: number[];
  username: string | null;
  selected_sprite?: string | null;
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
      const entries: LeaderEntry[] = lb.leaderboard ?? [];
      const historyComps: CompHistory[] = hist.competitions ?? [];
      setLeaderboard(entries);
      setHistory(historyComps);

      // Seed registry with custom sprites for all bots found
      const map: Record<string, string> = {};
      entries.forEach(e => { if (e.selected_sprite) map[e.bot_id] = e.selected_sprite; });
      historyComps.forEach(c => {
         (c.results || []).forEach((r: any) => { if (r.selected_sprite) map[r.id] = r.selected_sprite; });
      });
      updateBotSpriteRegistry(map);
    }).catch(() => {}).finally(() => setLoading(false));
  }, []);

  const placementIcon = (i: number) => {
    if (i === 0) return <Trophy className="w-5 h-5 text-mc-gold" />;
    if (i === 1) return <Medal className="w-5 h-5 text-mc-textMuted" />;
    if (i === 2) return <Medal className="w-5 h-5 text-mc-dirt" />;
    return <span className="w-5 text-center text-mc-textMuted font-mono text-sm">{i + 1}</span>;
  };

  return (
    <div className="max-w-5xl mx-auto px-4 py-8">
      <div className="flex items-center gap-3 mb-8">
        <Trophy className="w-8 h-8 text-mc-gold" />
        <h1 className="font-pixel text-2xl text-mc-gold mc-gold-shadow">🏆 Hall of Fame</h1>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 mb-6">
        <button onClick={() => setTab('leaderboard')}
          className={`font-pixel text-xs px-4 py-2 mc-block-border transition-all
            ${tab === 'leaderboard' ? 'bg-mc-stone shadow-mc-glow text-mc-gold' : 'text-mc-textMuted hover:bg-mc-stone hover:text-mc-textPrimary'}`}>
          Rankings
        </button>
        <button onClick={() => setTab('history')}
          className={`font-pixel text-xs px-4 py-2 mc-block-border transition-all
            ${tab === 'history' ? 'bg-mc-stone shadow-mc-glow text-mc-gold' : 'text-mc-textMuted hover:bg-mc-stone hover:text-mc-textPrimary'}`}>
          Competition History
        </button>
      </div>

      {loading ? (
        <div className="flex flex-col items-center gap-4 p-8">
          <div className="font-pixel text-mc-grass text-sm animate-pulse">Loading...</div>
          <div className="w-64 h-4 bg-mc-black mc-block-border overflow-hidden">
            <div
              className="h-full bg-mc-grass"
              style={{ animation: 'mcLoad 1.5s steps(8) infinite', width: '60%' }}
            />
          </div>
          <div className="font-mono text-mc-textMuted text-sm">
            💡 Tip: The strongest bots always check their surroundings first.
          </div>
        </div>
      ) : tab === 'leaderboard' ? (
        leaderboard.length === 0 ? (
          <div className="text-center py-16 text-mc-textMuted">
            <Trophy className="w-16 h-16 mx-auto mb-4 opacity-20" />
            <p className="font-mono">No competition data yet. Check back after a competition is run!</p>
          </div>
        ) : (
          <div className="bg-mc-cobble mc-block-border overflow-hidden">
            <table className="w-full">
              <thead>
                <tr className="bg-mc-black border-b-4 border-mc-grass">
                  <th className="font-pixel text-xs text-mc-gold px-4 py-3 text-left">#</th>
                  <th className="font-pixel text-xs text-mc-gold px-4 py-3 text-left">Bot</th>
                  <th className="font-pixel text-xs text-mc-gold px-4 py-3 text-right">☠ Survived</th>
                  <th className="font-pixel text-xs text-mc-gold px-4 py-3 text-right hidden sm:table-cell">Kills</th>
                  <th className="font-pixel text-xs text-mc-gold px-4 py-3 text-right hidden sm:table-cell">Damage</th>
                  <th className="font-pixel text-xs text-mc-gold px-4 py-3 text-right">⚡ XP</th>
                  <th className="font-pixel text-xs text-mc-gold px-4 py-3 text-right hidden md:table-cell">Comps</th>
                </tr>
              </thead>
              <tbody>
                {leaderboard.map((entry, i) => (
                  (() => {
                    const safeName = entry.bot_id ?? 'unknown';
                    return (
                  <tr key={entry.bot_id}
                    className={`font-mono text-base text-mc-textPrimary hover:bg-mc-grass hover:bg-opacity-20 transition-colors
                      ${i % 2 === 0 ? 'bg-mc-cobble' : 'bg-mc-stone'}
                      ${i === 0 ? 'border-l-4 border-mc-gold font-pixel text-mc-gold' : ''}
                      ${i === 1 ? 'border-l-4 border-mc-textMuted' : ''}
                      ${i === 2 ? 'border-l-4 border-mc-dirt' : ''}
                    `}>
                    <td className="px-4 py-3">{placementIcon(i)}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div
                          style={{
                            width: '32px',
                            height: '32px',
                            border: '2px solid rgba(0, 229, 255, 0.6)',
                            backgroundColor: '#0d0d2b',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            overflow: 'hidden',
                            flexShrink: 0,
                          }}
                        >
                          <img
                            src={getBotSpritePath(safeName, entry.selected_sprite || undefined)}
                            alt={safeName}
                            width={32}
                            height={32}
                            style={{ imageRendering: 'pixelated' }}
                            onError={(e) => {
                              (e.target as HTMLImageElement).src = getBotSpritePath('unknown');
                            }}
                          />
                        </div>
                        <div>
                          <div className="truncate">{safeName}</div>
                          {entry.username && <div className="text-xs text-mc-textMuted">by {entry.username}</div>}
                        </div>
                      </div>
                    </td>
                    <td className="text-right px-4 py-3 text-mc-gold font-bold text-lg">{entry.wins}</td>
                    <td className="text-right px-4 py-3 text-mc-redstone font-bold text-lg hidden sm:table-cell">{entry.total_kills}</td>
                    <td className="text-right px-4 py-3 text-mc-goldDark font-bold text-lg hidden sm:table-cell">{Math.round(entry.total_damage)}</td>
                    <td className="text-right px-4 py-3 text-mc-sky font-bold text-lg">{entry.avg_placement.toFixed(1)}</td>
                    <td className="text-right px-4 py-3 text-mc-textMuted font-bold text-lg hidden md:table-cell">{entry.competitions}</td>
                  </tr>
                    );
                  })()
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : (
        history.length === 0 ? (
          <div className="text-center py-16 text-mc-textMuted">
            <Calendar className="w-16 h-16 mx-auto mb-4 opacity-20" />
            <p className="font-mono">No competitions have been run yet.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {history.map((comp) => (
              <div key={comp.id} className="bg-mc-cobble mc-block-border p-4">
                <div className="flex items-center gap-3 mb-4">
                  <Swords className="w-5 h-5 text-mc-grass" />
                  <h3 className="font-pixel text-xs text-mc-grassLight">{comp.competition_name}</h3>
                  <span className="ml-auto font-mono text-xs text-mc-textMuted flex items-center gap-1">
                    <Calendar className="w-3 h-3" /> {new Date(comp.run_at).toLocaleString()}
                  </span>
                </div>
                <div className="flex gap-4 font-mono text-xs text-mc-textMuted mb-3">
                  <span className="flex items-center gap-1"><Hash className="w-3 h-3" /> {comp.total_turns} turns</span>
                  <span className="flex items-center gap-1"><Zap className="w-3 h-3" /> {(comp.results ?? []).length} bots</span>
                </div>
                {(comp.results ?? []).length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm bg-mc-stone mc-block-border">
                      <thead>
                        <tr className="bg-mc-black font-pixel text-xs text-mc-gold border-b-2 border-mc-grass">
                          <th className="text-left px-3 py-1">#</th>
                          <th className="text-left px-3 py-1">Bot</th>
                          <th className="text-right px-3 py-1">Kills</th>
                          <th className="text-right px-3 py-1">Damage</th>
                          <th className="text-right px-3 py-1">Survived</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...comp.results].sort((a: any, b: any) => a.placement - b.placement).map((r: any, ri: number) => (
                          (() => {
                            const safeName = r.id ?? 'unknown';
                            return (
                          <tr key={r.id} className={`font-mono text-mc-textPrimary border-b border-mc-border last:border-0 ${ri % 2 === 0 ? 'bg-mc-cobble' : 'bg-mc-stone'}`}>
                            <td className="px-3 py-1.5 font-bold"
                              style={{ color: r.placement === 1 ? '#FFD700' : r.placement === 2 ? '#aaaaaa' : '#555555' }}>
                              {r.placement}
                            </td>
                            <td className="px-3 py-1.5 text-mc-textPrimary">
                              <div className="flex items-center gap-2">
                                <img
                                  src={getBotSpritePath(safeName, r.selected_sprite || undefined)}
                                  alt={safeName}
                                  width={24}
                                  height={24}
                                  style={{ imageRendering: 'pixelated' }}
                                />
                                {safeName}
                              </div>
                            </td>
                            <td className="text-right px-3 py-1.5 text-mc-redstone">{r.kills}</td>
                            <td className="text-right px-3 py-1.5 text-mc-goldDark">{r.damage_dealt}</td>
                            <td className="text-right px-3 py-1.5 text-mc-sky">{r.survived_turns}</td>
                          </tr>
                            );
                          })()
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
