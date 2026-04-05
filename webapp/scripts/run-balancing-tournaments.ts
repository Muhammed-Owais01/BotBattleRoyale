/**
 * Balancing Tournament Runner Script
 * 
 * This script runs multiple tournaments with all test bots to generate
 * comprehensive balancing data.
 * 
 * Usage: npm run balancing
 *        or: npx tsx scripts/run-balancing-tournaments.ts
 * 
 * Options via environment variables:
 *   TOURNAMENTS=5          Number of tournaments to run
 *   BOTS_PER_MATCH=10     Bots per match
 *   MAX_TURNS=600         Maximum turns per match
 *   ROUNDS=1,2,3          Comma-separated round numbers
 */

import * as fs from 'fs';
import * as path from 'path';

// Set up paths
const projectRoot = path.resolve(__dirname, '..');
const testBotsDir = path.join(projectRoot, 'test codes');
const outputDir = path.join(projectRoot, 'balancing-logs');

// Load environment from .env.local
const envPath = path.join(projectRoot, '.env.local');
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf-8');
  for (const line of envContent.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex > 0) {
      const key = trimmed.slice(0, eqIndex);
      const value = trimmed.slice(eqIndex + 1);
      process.env[key] = value;
    }
  }
}

// Import game engine modules using path aliases
import { TournamentGame } from '../src/lib/game-engine';
import { buildRoundGameConfig } from '../src/lib/round-rules';
import { analyzeMatch, aggregateTournamentStats, saveBalancingLog, type MatchStats } from '../src/lib/balancing-logger';

// ── Configuration ──────────────────────────────────────────────────────────

const CONFIG = {
  tournamentsToRun: parseInt(process.env.TOURNAMENTS || '5', 10),
  botsPerMatch: parseInt(process.env.BOTS_PER_MATCH || '10', 10),
  maxTurnsPerMatch: parseInt(process.env.MAX_TURNS || '1200', 10),
  minTotalBots: parseInt(process.env.MIN_TOTAL_BOTS || '50', 10),
  // Winners per match in Round 1 and 2 (top N advance to winners bracket)
  winnersPerMatch: parseInt(process.env.WINNERS_PER_MATCH || '5', 10),
  // Losers per match in Round 1 (next N go to losers bracket, rest eliminated)
  losersPerMatch: parseInt(process.env.LOSERS_PER_MATCH || '5', 10),
  // Final round size (how many bots in the grand final)
  finalRoundSize: parseInt(process.env.FINAL_ROUND_SIZE || '10', 10),
};

// ── Types ──────────────────────────────────────────────────────────────────

interface BotEntry {
  code: string;
  botId: string;
  botName: string;
  filename: string;
  bracket: 'pending' | 'winners' | 'losers' | 'eliminated';
}

interface MatchRunResult {
  matchStats: MatchStats;
  advancedWinners: string[];  // botIds that go to/stay in winners bracket
  advancedLosers: string[];   // botIds that go to losers bracket
  eliminated: string[];       // botIds that are out
}

// ── Utility Functions ──────────────────────────────────────────────────────

function loadTestBots(): BotEntry[] {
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
      bracket: 'pending',
    });
  }
  
  console.log(`Loaded ${bots.length} unique test bots from ${testBotsDir}`);
  
  // Duplicate bots to reach minimum count if needed
  if (bots.length > 0 && bots.length < CONFIG.minTotalBots) {
    const originalCount = bots.length;
    let variantNum = 2;
    
    while (bots.length < CONFIG.minTotalBots) {
      for (const origBot of bots.slice(0, originalCount)) {
        if (bots.length >= CONFIG.minTotalBots) break;
        
        bots.push({
          code: origBot.code,
          botId: `${origBot.botId}_v${variantNum}`,
          botName: `${origBot.botName}_v${variantNum}`,
          filename: origBot.filename,
          bracket: 'pending',
        });
      }
      variantNum++;
    }
    
    console.log(`Expanded to ${bots.length} bots (with variants) to meet minimum of ${CONFIG.minTotalBots}`);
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

// ── Match Runner ──────────────────────────────────────────────────────────

function runMatch(
  bots: BotEntry[],
  roundNumber: 1 | 2 | 3,
  matchId: string,
  tournamentId: string,
  advanceCount: number,
  losersCount: number = 0,
): MatchRunResult {
  // Build config with vision limit DISABLED (Infinity)
  const spawnConfig = {
    ...buildRoundGameConfig(roundNumber, { includeLiveEvents: false }),
    visionRadius: Infinity,
  };
  
  const mainConfig = {
    ...buildRoundGameConfig(roundNumber, { includeLiveEvents: true }),
    visionRadius: Infinity,
  };
  
  // Run spawn phase
  const botEntries = bots.map(b => ({ code: b.code, botId: b.botId }));
  const spawnResult = TournamentGame.runSpawnPhase(botEntries, undefined, spawnConfig);
  
  // Run main battle
  const mainBattle = TournamentGame.runMainBattle(
    botEntries,
    spawnResult.spawnStates,
    CONFIG.maxTurnsPerMatch,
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
  
  // Sort results by placement to determine who advances
  const sortedResults = [...mainBattle.results].sort((a, b) => a.placement - b.placement);
  
  const advancedWinners: string[] = [];
  const advancedLosers: string[] = [];
  const eliminated: string[] = [];
  
  for (let i = 0; i < sortedResults.length; i++) {
    const botId = sortedResults[i].id;
    if (i < advanceCount) {
      advancedWinners.push(botId);
    } else if (i < advanceCount + losersCount) {
      advancedLosers.push(botId);
    } else {
      eliminated.push(botId);
    }
  }
  
  return {
    matchStats,
    advancedWinners,
    advancedLosers,
    eliminated,
  };
}

// ── Smart Match Distribution ──────────────────────────────────────────────

function distributeBotsToMatches(bots: BotEntry[], botsPerMatch: number): BotEntry[][] {
  const shuffled = shuffleArray(bots);
  const numBots = shuffled.length;
  
  // Try to make matches as even as possible
  const numMatches = Math.ceil(numBots / botsPerMatch);
  const baseSize = Math.floor(numBots / numMatches);
  const remainder = numBots % numMatches;
  
  const matches: BotEntry[][] = [];
  let idx = 0;
  
  for (let i = 0; i < numMatches; i++) {
    // First 'remainder' matches get one extra bot
    const size = baseSize + (i < remainder ? 1 : 0);
    matches.push(shuffled.slice(idx, idx + size));
    idx += size;
  }
  
  return matches;
}

// ── Main Function ──────────────────────────────────────────────────────────

function main() {
  console.log('═══════════════════════════════════════════════════════════════');
  console.log('  BALANCING TOURNAMENT RUNNER (Bracket System)');
  console.log('═══════════════════════════════════════════════════════════════');
  console.log(`  Tournaments to run: ${CONFIG.tournamentsToRun}`);
  console.log(`  Bots per match: ${CONFIG.botsPerMatch}`);
  console.log(`  Max turns: ${CONFIG.maxTurnsPerMatch}`);
  console.log(`  Winners per match (R1/R2): ${CONFIG.winnersPerMatch}`);
  console.log(`  Losers per match (R1): ${CONFIG.losersPerMatch}`);
  console.log(`  Final round size: ${CONFIG.finalRoundSize}`);
  console.log(`  Vision limit: DISABLED (Infinity)`);
  console.log('');
  
  // Load test bots
  const templateBots = loadTestBots();
  
  if (templateBots.length < CONFIG.botsPerMatch) {
    console.error(`Not enough bots! Need at least ${CONFIG.botsPerMatch}, found ${templateBots.length}`);
    process.exit(1);
  }
  
  // Create output directory
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }
  
  // Run tournaments
  for (let tournamentNum = 1; tournamentNum <= CONFIG.tournamentsToRun; tournamentNum++) {
    console.log('');
    console.log(`───────────────────────────────────────────────────────────────`);
    console.log(`  TOURNAMENT ${tournamentNum} of ${CONFIG.tournamentsToRun}`);
    console.log(`───────────────────────────────────────────────────────────────`);
    
    const tournamentId = `balancing_${Date.now()}_${tournamentNum}`;
    const tournamentName = `Balancing Tournament ${tournamentNum}`;
    
    // Create fresh bot instances for this tournament
    const allBots: BotEntry[] = templateBots.map(b => ({
      ...b,
      bracket: 'pending' as const,
    }));
    
    // Bot lookup by ID
    const botById = new Map<string, BotEntry>();
    for (const bot of allBots) {
      botById.set(bot.botId, bot);
    }
    
    const allMatchStats: MatchStats[] = [];
    
    // ═══════════════════════════════════════════════════════════════════
    // ROUND 1: All bots compete, split into winners and losers brackets
    // ═══════════════════════════════════════════════════════════════════
    console.log(`\n  ▶ ROUND 1 (Initial - ${allBots.length} bots)`);
    
    const pendingBots = allBots.filter(b => b.bracket === 'pending');
    const round1Matches = distributeBotsToMatches(pendingBots, CONFIG.botsPerMatch);
    
    console.log(`    ${round1Matches.length} matches of ~${CONFIG.botsPerMatch} bots each`);
    console.log(`    Top ${CONFIG.winnersPerMatch} -> Winners, Next ${CONFIG.losersPerMatch} -> Losers, Rest -> Eliminated`);
    
    for (let i = 0; i < round1Matches.length; i++) {
      const matchBots = round1Matches[i];
      const matchId = `r1_m${i + 1}`;
      
      process.stdout.write(`    Match ${i + 1}/${round1Matches.length} (${matchBots.length} bots)...`);
      
      try {
        const result = runMatch(
          matchBots,
          1,
          matchId,
          tournamentId,
          CONFIG.winnersPerMatch,
          CONFIG.losersPerMatch,
        );
        
        allMatchStats.push(result.matchStats);
        
        // Update bracket status
        for (const botId of result.advancedWinners) {
          const bot = botById.get(botId);
          if (bot) bot.bracket = 'winners';
        }
        for (const botId of result.advancedLosers) {
          const bot = botById.get(botId);
          if (bot) bot.bracket = 'losers';
        }
        for (const botId of result.eliminated) {
          const bot = botById.get(botId);
          if (bot) bot.bracket = 'eliminated';
        }
        
        const winner = result.matchStats.bot_stats.find(b => b.placement === 1);
        console.log(` Winner: ${winner?.bot_name || 'N/A'}, Turns: ${result.matchStats.total_turns}`);
      } catch (err) {
        console.log(` ERROR: ${err}`);
      }
    }
    
    const winnersAfterR1 = allBots.filter(b => b.bracket === 'winners');
    const losersAfterR1 = allBots.filter(b => b.bracket === 'losers');
    const eliminatedAfterR1 = allBots.filter(b => b.bracket === 'eliminated');
    
    console.log(`    ▸ After R1: ${winnersAfterR1.length} winners, ${losersAfterR1.length} losers, ${eliminatedAfterR1.length} eliminated`);
    
    // ═══════════════════════════════════════════════════════════════════
    // ROUND 2: Winners vs Winners, Losers vs Losers
    // Need to end up with exactly finalRoundSize bots for R3
    // ═══════════════════════════════════════════════════════════════════
    console.log(`\n  ▶ ROUND 2 (Bracket matches)`);
    
    // Calculate how many from each bracket should advance to R3
    // We want finalRoundSize total (e.g., 10)
    // Split proportionally based on bracket sizes, but at least some from each
    const totalForR3 = CONFIG.finalRoundSize;
    const winnersForR3 = Math.ceil(totalForR3 * (winnersAfterR1.length / (winnersAfterR1.length + losersAfterR1.length)));
    const losersForR3 = totalForR3 - winnersForR3;
    
    console.log(`    Target for R3: ${winnersForR3} from winners, ${losersForR3} from losers`);
    
    // ROUND 2 - Winners Bracket
    if (winnersAfterR1.length >= 2) {
      console.log(`\n    ◆ Winners Bracket (${winnersAfterR1.length} bots)`);
      
      const winnerMatches = distributeBotsToMatches(winnersAfterR1, CONFIG.botsPerMatch);
      const advancePerWinnerMatch = Math.ceil(winnersForR3 / winnerMatches.length);
      
      console.log(`      ${winnerMatches.length} matches, ~${advancePerWinnerMatch} advance per match`);
      
      for (let i = 0; i < winnerMatches.length; i++) {
        const matchBots = winnerMatches[i];
        const matchId = `r2_winners_m${i + 1}`;
        
        process.stdout.write(`      W-Match ${i + 1}/${winnerMatches.length} (${matchBots.length} bots)...`);
        
        try {
          // In R2 winners, survivors stay as winners, losers are eliminated
          const advanceCount = Math.min(advancePerWinnerMatch, matchBots.length);
          
          const result = runMatch(matchBots, 2, matchId, tournamentId, advanceCount, 0);
          allMatchStats.push(result.matchStats);
          
          // Keep winners as 'winners', eliminate the rest
          for (const botId of result.advancedWinners) {
            const bot = botById.get(botId);
            if (bot) bot.bracket = 'winners';
          }
          for (const botId of [...result.advancedLosers, ...result.eliminated]) {
            const bot = botById.get(botId);
            if (bot) bot.bracket = 'eliminated';
          }
          
          const winner = result.matchStats.bot_stats.find(b => b.placement === 1);
          console.log(` Winner: ${winner?.bot_name || 'N/A'}, Turns: ${result.matchStats.total_turns}`);
        } catch (err) {
          console.log(` ERROR: ${err}`);
        }
      }
    }
    
    // ROUND 2 - Losers Bracket
    if (losersAfterR1.length >= 2) {
      console.log(`\n    ◆ Losers Bracket (${losersAfterR1.length} bots)`);
      
      const loserMatches = distributeBotsToMatches(losersAfterR1, CONFIG.botsPerMatch);
      const advancePerLoserMatch = Math.ceil(losersForR3 / loserMatches.length);
      
      console.log(`      ${loserMatches.length} matches, ~${advancePerLoserMatch} advance per match`);
      
      for (let i = 0; i < loserMatches.length; i++) {
        const matchBots = loserMatches[i];
        const matchId = `r2_losers_m${i + 1}`;
        
        process.stdout.write(`      L-Match ${i + 1}/${loserMatches.length} (${matchBots.length} bots)...`);
        
        try {
          // In R2 losers, top performers advance to R3, rest eliminated
          const advanceCount = Math.min(advancePerLoserMatch, matchBots.length);
          
          const result = runMatch(matchBots, 2, matchId, tournamentId, advanceCount, 0);
          allMatchStats.push(result.matchStats);
          
          // Winners from losers bracket stay as 'losers' (for R3), rest eliminated
          for (const botId of result.advancedWinners) {
            const bot = botById.get(botId);
            if (bot) bot.bracket = 'losers';
          }
          for (const botId of [...result.advancedLosers, ...result.eliminated]) {
            const bot = botById.get(botId);
            if (bot) bot.bracket = 'eliminated';
          }
          
          const winner = result.matchStats.bot_stats.find(b => b.placement === 1);
          console.log(` Winner: ${winner?.bot_name || 'N/A'}, Turns: ${result.matchStats.total_turns}`);
        } catch (err) {
          console.log(` ERROR: ${err}`);
        }
      }
    }
    
    const winnersForFinal = allBots.filter(b => b.bracket === 'winners');
    const losersForFinal = allBots.filter(b => b.bracket === 'losers');
    const finalParticipants = [...winnersForFinal, ...losersForFinal];
    
    console.log(`\n    ▸ After R2: ${finalParticipants.length} bots for final (${winnersForFinal.length} from winners, ${losersForFinal.length} from losers)`);
    
    // ═══════════════════════════════════════════════════════════════════
    // ROUND 3: Grand Final - Single match to determine the champion
    // ═══════════════════════════════════════════════════════════════════
    if (finalParticipants.length >= 2) {
      console.log(`\n  ▶ ROUND 3 (Grand Final - ${finalParticipants.length} bots)`);
      
      const matchId = `r3_final`;
      
      process.stdout.write(`    Final Match (${finalParticipants.length} bots)...`);
      
      try {
        // In final, just rank everyone - no elimination needed
        const result = runMatch(finalParticipants, 3, matchId, tournamentId, finalParticipants.length, 0);
        allMatchStats.push(result.matchStats);
        
        const placements = result.matchStats.bot_stats.sort((a, b) => a.placement - b.placement);
        const champion = placements[0];
        console.log(` CHAMPION: ${champion?.bot_name || 'N/A'}, Turns: ${result.matchStats.total_turns}`);
        
        console.log(`\n    Final Standings:`);
        for (let i = 0; i < Math.min(10, placements.length); i++) {
          const bot = placements[i];
          const bracket = botById.get(bot.bot_id)?.bracket || 'unknown';
          console.log(`      ${i + 1}. ${bot.bot_name} (from ${bracket})`);
        }
      } catch (err) {
        console.log(` ERROR: ${err}`);
      }
    } else {
      console.log(`\n  ⚠ Not enough bots for final (${finalParticipants.length})`);
    }
    
    // Aggregate and save tournament stats
    console.log(`\n  Saving tournament stats...`);
    const tournamentStats = aggregateTournamentStats(tournamentId, tournamentName, allMatchStats);
    const logPath = saveBalancingLog(tournamentStats, outputDir);
    console.log(`  Saved to: ${logPath}`);
    
    // Print summary
    console.log(`\n  Tournament Summary:`);
    console.log(`    Total matches: ${allMatchStats.length}`);
    console.log(`    Round 1 matches: ${round1Matches.length}`);
    console.log(`    Round 2 matches: ${allMatchStats.filter(m => m.match_id.startsWith('r2_')).length}`);
    console.log(`    Round 3 matches: ${allMatchStats.filter(m => m.match_id.startsWith('r3_')).length}`);
  }
  
  console.log('\n═══════════════════════════════════════════════════════════════');
  console.log('  ALL TOURNAMENTS COMPLETE');
  console.log(`  Logs saved to: ${outputDir}`);
  console.log('═══════════════════════════════════════════════════════════════');
}

// Run
try {
  main();
} catch (err) {
  console.error('Fatal error:', err);
  process.exit(1);
}
