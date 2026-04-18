/**
 * Balancing Tournament API Route
 * 
 * POST /api/admin/balancing-tournaments
 * 
 * Runs multiple tournaments with test bots to gather balancing data.
 * Results are saved to the balancing-logs directory.
 */

import { NextResponse } from 'next/server';
import * as fs from 'fs';
import * as path from 'path';
import { TournamentGame } from '@/lib/game-engine';
import { buildRoundGameConfig } from '@/lib/round-rules';
import { analyzeMatch, aggregateTournamentStats, saveBalancingLog, type MatchStats } from '@/lib/balancing-logger';
import { getFixedMapsConfig, getLayoutForRound } from '@/lib/fixed-maps';

// ── Configuration ──────────────────────────────────────────────────────────

interface BotEntry {
  code: string;
  botId: string;
  botName: string;
  filename: string;
}

// ── Utility Functions ──────────────────────────────────────────────────────

function loadTestBots(): BotEntry[] {
  const testBotsDir = path.join(process.cwd(), 'test codes');
  const bots: BotEntry[] = [];
  
  if (!fs.existsSync(testBotsDir)) {
    console.error(`Test bots directory not found: ${testBotsDir}`);
    return bots;
  }
  
  const files = fs.readdirSync(testBotsDir);
  
  for (const file of files) {
    if (!file.endsWith('.js')) continue;
    
    const filepath = path.join(testBotsDir, file);
    const code = fs.readFileSync(filepath, 'utf-8');
    
    // Generate a unique bot ID from the filename
    const botName = file.replace('.js', '').replace(/[^a-zA-Z0-9_]/g, '_');
    const botId = `test_${botName}`;
    
    bots.push({
      code,
      botId,
      botName,
      filename: file,
    });
  }
  
  return bots;
}

function shuffleArray<T>(array: T[]): T[] {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function chunkArray<T>(array: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < array.length; i += size) {
    chunks.push(array.slice(i, i + size));
  }
  return chunks;
}

// ── Match Runner ───────────────────────────────────────────────────────────

function runSingleMatch(
  matchId: string,
  tournamentId: string,
  roundNumber: 1 | 2 | 3,
  botEntries: { code: string; botId: string }[],
  maxTurns: number,
  fixedMaps: Awaited<ReturnType<typeof getFixedMapsConfig>>,
): MatchStats {
  const spawnLayout = getLayoutForRound(fixedMaps, roundNumber, 'spawn');
  const battleLayout = getLayoutForRound(fixedMaps, roundNumber, 'battle');

  // Build config with vision limit DISABLED (Infinity)
  const spawnConfig = {
    ...buildRoundGameConfig(roundNumber, { includeLiveEvents: false }),
    visionRadius: Infinity, // DISABLE vision limit for testing
    fixedLayout: spawnLayout,
    ...(spawnLayout.tunnelPos ? { tunnelPos: spawnLayout.tunnelPos } : {}),
  };
  
  const mainConfig = {
    ...buildRoundGameConfig(roundNumber, { includeLiveEvents: true }),
    visionRadius: Infinity, // DISABLE vision limit for testing
    fixedLayout: battleLayout,
  };
  
  // Run spawn phase
  const spawnResult = TournamentGame.runSpawnPhase(botEntries, undefined, spawnConfig);
  
  // Run main battle
  const mainBattle = TournamentGame.runMainBattle(
    botEntries,
    spawnResult.spawnStates,
    maxTurns,
    mainConfig,
  );
  
  // Analyze the match
  const matchStats = analyzeMatch(
    matchId,
    tournamentId,
    roundNumber,
    mainBattle.mainFrames,
    mainBattle.results,
    mainBattle.total_turns,
    mainBattle.eliminations,
    mainBattle.liveEventDebug,
  );
  
  return matchStats;
}

// ── API Handler ────────────────────────────────────────────────────────────

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const fixedMaps = await getFixedMapsConfig();
    
    // Configuration from request body or defaults
    const tournamentsToRun = body.tournaments ?? 5;
    const botsPerMatch = body.botsPerMatch ?? 10;
    const maxTurnsPerMatch = body.maxTurns ?? 2400;
    const rounds = body.rounds ?? [1, 2, 3];
    
    console.log('═══════════════════════════════════════════════════════════════');
    console.log('  BALANCING TOURNAMENT RUNNER');
    console.log('═══════════════════════════════════════════════════════════════');
    console.log(`  Tournaments to run: ${tournamentsToRun}`);
    console.log(`  Bots per match: ${botsPerMatch}`);
    console.log(`  Max turns: ${maxTurnsPerMatch}`);
    console.log(`  Rounds: ${rounds.join(', ')}`);
    
    // Load test bots
    const allBots = loadTestBots();
    
    if (allBots.length === 0) {
      return NextResponse.json({ 
        success: false, 
        error: 'No test bots found in "test codes" directory' 
      }, { status: 400 });
    }
    
    console.log(`  Loaded ${allBots.length} test bots`);
    
    if (allBots.length < botsPerMatch) {
      return NextResponse.json({ 
        success: false, 
        error: `Not enough bots! Need at least ${botsPerMatch}, found ${allBots.length}` 
      }, { status: 400 });
    }
    
    // Create output directory
    const outputDir = path.join(process.cwd(), 'balancing-logs');
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }
    
    const tournamentResults: any[] = [];
    
    // Run multiple tournaments
    for (let tournamentNum = 1; tournamentNum <= tournamentsToRun; tournamentNum++) {
      console.log(`\n───────────────────────────────────────────────────────────────`);
      console.log(`  TOURNAMENT ${tournamentNum} of ${tournamentsToRun}`);
      console.log(`───────────────────────────────────────────────────────────────`);
      
      const tournamentId = `balancing_${Date.now()}_${tournamentNum}`;
      const tournamentName = `Balancing Tournament ${tournamentNum}`;
      
      const allMatchStats: MatchStats[] = [];
      
      for (const roundNumber of rounds as (1 | 2 | 3)[]) {
        console.log(`\n  Round ${roundNumber}:`);
        
        // Shuffle bots for this round
        const shuffledBots = shuffleArray(allBots);
        
        // Split into matches
        const matches = chunkArray(shuffledBots, botsPerMatch);
        
        for (let matchIdx = 0; matchIdx < matches.length; matchIdx++) {
          const matchBots = matches[matchIdx];
          const matchId = `match_r${roundNumber}_m${matchIdx + 1}`;
          
          console.log(`    Match ${matchIdx + 1}/${matches.length} (${matchBots.length} bots)...`);
          
          try {
            const matchStats = runSingleMatch(
              matchId,
              tournamentId,
              roundNumber,
              matchBots.map(b => ({ code: b.code, botId: b.botId })),
              maxTurnsPerMatch,
              fixedMaps,
            );
            
            allMatchStats.push(matchStats);
            
            // Log quick summary
            const winner = matchStats.bot_stats.find((b) => b.placement === 1);
            console.log(`      Winner: ${winner?.bot_name || 'N/A'}, Turns: ${matchStats.total_turns}`);
          } catch (err) {
            console.error(`      ERROR in match: ${err}`);
          }
        }
      }
      
      // Aggregate and save tournament stats
      console.log(`\n  Aggregating tournament stats...`);
      const tournamentStats = aggregateTournamentStats(tournamentId, tournamentName, allMatchStats);
      const logPath = saveBalancingLog(tournamentStats, outputDir);
      console.log(`  Saved to: ${logPath}`);
      
      tournamentResults.push({
        tournament_id: tournamentId,
        tournament_name: tournamentName,
        matches_played: allMatchStats.length,
        log_path: logPath,
        top_5: tournamentStats.bot_performance.slice(0, 5).map(b => ({
          name: b.bot_name,
          win_rate: b.win_rate,
          avg_placement: b.avg_placement,
        })),
      });
    }
    
    console.log('\n═══════════════════════════════════════════════════════════════');
    console.log('  ALL TOURNAMENTS COMPLETE');
    console.log(`  Logs saved to: ${outputDir}`);
    console.log('═══════════════════════════════════════════════════════════════');
    
    return NextResponse.json({
      success: true,
      tournaments_run: tournamentsToRun,
      bots_tested: allBots.length,
      output_directory: outputDir,
      results: tournamentResults,
    });
    
  } catch (error) {
    console.error('Tournament runner error:', error);
    return NextResponse.json({ 
      success: false, 
      error: String(error) 
    }, { status: 500 });
  }
}

export async function GET() {
  // Return information about the endpoint
  const testBotsDir = path.join(process.cwd(), 'test codes');
  let botCount = 0;
  
  if (fs.existsSync(testBotsDir)) {
    const files = fs.readdirSync(testBotsDir);
    botCount = files.filter(f => f.endsWith('.js')).length;
  }
  
  return NextResponse.json({
    endpoint: '/api/admin/balancing-tournaments',
    description: 'Run balancing tournaments with test bots',
    test_bots_available: botCount,
    parameters: {
      tournaments: 'Number of tournaments to run (default: 5)',
      botsPerMatch: 'Bots per match (default: 10)',
      maxTurns: 'Maximum turns per match (default: 2400)',
      rounds: 'Array of round numbers to test (default: [1, 2, 3])',
    },
    example_request: {
      tournaments: 5,
      botsPerMatch: 10,
      maxTurns: 2400,
      rounds: [1, 2, 3],
    },
  });
}
