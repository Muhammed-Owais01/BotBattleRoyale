import { NextResponse } from 'next/server';
import { getAllCompetitions, getActiveSubmissions, getAllUsers } from '@/lib/models';

export async function GET() {
  const [competitions, subs, allUsers] = await Promise.all([
    getAllCompetitions(),
    getActiveSubmissions(),
    getAllUsers()
  ]);

  if (competitions.length === 0) {
    return NextResponse.json({ leaderboard: [], competition: null });
  }

  // 1. Map usernames to sprites
  const userSpriteMap: Record<string, string> = {};
  for (const u of allUsers) {
    if (u.selected_sprite) userSpriteMap[u.username] = u.selected_sprite;
  }

  // Aggregate stats across all competitions
  const botStats: Record<string, any> = {};
  for (const comp of competitions) {
    for (const r of comp.results ?? []) {
      const id = r.id;
      if (!botStats[id]) {
        botStats[id] = {
          bot_id: id, wins: 0, total_kills: 0, total_damage: 0,
          placements: [], competitions: 0,
          color: r.color ?? [200, 200, 200], username: null,
          selected_sprite: null
        };
      }
      const s = botStats[id];
      s.competitions++;
      s.total_kills += r.kills ?? 0;
      s.total_damage += r.damage_dealt ?? 0;
      s.placements.push(r.placement ?? 99);
      if (r.placement === 1) s.wins++;
    }
  }

  // Map bot names to usernames and sprites
  const botToUserMap: Record<string, string> = {};
  for (const s of subs) if (s.username) botToUserMap[s.bot_name] = s.username;
  
  for (const stats of Object.values(botStats)) {
    const owner = botToUserMap[stats.bot_id];
    stats.username = owner ?? null;
    stats.selected_sprite = owner ? userSpriteMap[owner] : null;
  }

  const leaderboard = Object.values(botStats).map((s: any) => {
    s.avg_placement = s.placements.length ? s.placements.reduce((a: number, b: number) => a + b, 0) / s.placements.length : 99;
    delete s.placements;
    return s;
  });
  leaderboard.sort((a: any, b: any) => b.wins - a.wins || a.avg_placement - b.avg_placement);

  const latest = competitions[0];
  return NextResponse.json({
    leaderboard,
    competition: {
      id: latest.id,
      name: latest.competition_name,
      run_at: latest.run_at instanceof Date ? latest.run_at.toISOString() : String(latest.run_at),
      total_turns: latest.total_turns,
    },
  });
}
