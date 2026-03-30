import { NextResponse } from 'next/server';
import { getAllCompetitions, getAllUsers, getActiveSubmissions } from '@/lib/models';

export async function GET() {
  const [competitions, allUsers, allSubs] = await Promise.all([
    getAllCompetitions(10),
    getAllUsers(),
    getActiveSubmissions()
  ]);

  // 1. Map usernames to sprites
  const userSpriteMap: Record<string, string> = {};
  for (const u of allUsers) {
    if (u.selected_sprite) userSpriteMap[u.username] = u.selected_sprite;
  }

  // 2. Map bot names to usernames
  const botToUserMap: Record<string, string> = {};
  for (const s of allSubs) {
    if (s.username) botToUserMap[s.bot_name] = s.username;
  }

  // 3. Enrich competition results
  const enrichedCompetitions = competitions.map(comp => {
    const results = (comp.results || []).map((r: any) => {
        const owner = botToUserMap[r.id];
        return {
            ...r,
            username: owner || null,
            selected_sprite: owner ? userSpriteMap[owner] : null
        };
    });

    return {
        id: comp._id?.toHexString() || comp.id,
        competition_name: comp.competition_name,
        run_at: comp.run_at,
        total_turns: comp.total_turns,
        results
    };
  });

  return NextResponse.json({ competitions: enrichedCompetitions });
}
