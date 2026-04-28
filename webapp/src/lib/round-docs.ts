import { SKILL_TREE_CLIENT } from './skill-tree';

export interface RoundDocumentation {
  title: string;
  round: number;
  description: string;
  keyFeatures: string[];
  enemies: { type: string; description: string }[];
  liveEvent: { name: string; description: string; strategy: string };
  mechanics?: string[];
  skillNameToIdMap?: Record<string, string>;
}

const SKILL_NAME_TO_ID_MAP: Record<string, string> = Object.fromEntries(
  SKILL_TREE_CLIENT.map((skill) => [skill.name, skill.id]),
);

export const ROUND_DOCS: Record<number, RoundDocumentation> = {
  1: {
    title: "Round 1: The Pulse",
    round: 1,
    description: "The initial battle. Focus on survival and basic movement. No skills are available yet. WARNING: Not everything is documented — observe and experiment!",
    keyFeatures: [
      "No skills enabled",
      "XP collection is vital for health restoration during level-ups",
      "Arena shrinks over time",
      "Hidden elements exist throughout the map — discover them through simulation!",
    ],
    enemies: [
      { type: "Creeper", description: "Standard explosive enemy. Push them once to kill and get +15 XP! If fuse starts (2-3 turns), RUN!" },
      { type: "Spider", description: "Fast-moving enemy that chases you. High HP but low damage." },
    ],
    liveEvent: {
      name: "The Pulse",
      description: "A periodic energy wave originating from the center of the map.",
      strategy: "Hide behind walls or obstacles to avoid damage. The pulse deals high damage if you're caught in the open."
    },
    mechanics: [
      "PUSH: Push adjacent bots or creepers into walls for bonus damage or into pits for an instant kill. You can also attack rocks to break them!",
      "ZONE: Outside the safe zone (arenaBounds), you take 2 damage per turn.",
      // "FOG OF WAR: otherBots array only contains enemies within your vision radius!",
      "SPAWN PHASE: You start in a private map to farm items and XP before the main battle.",
      "MYSTERY: There's a variable called 'marker' in gameState — figure out what it does!",
      "HIDDEN MECHANICS: The arena contains undocumented patterns. Test strategies and observe carefully!",
    ]
  },
  2: {
    title: "Round 2: TNT Rainfall",
    round: 2,
    description: "The stakes are higher. New threats emerge from the sky and the ground. No skills available. Keep observing — new patterns will emerge.",
    keyFeatures: [
      "Still no skills — focus on environmental mastery",
      "Introduces TNT Rainfall events",
      "Flying enemies appear",
      "FOG OF WAR: Vision radius 12 — tighter visibility in the chaos!",
      "Hidden elements become more critical — run simulations to discover them!",
    ],
    enemies: [
      { type: "Creeper", description: "Same as Round 1. XP source, but explosive risk." },
      { type: "Ghast", description: "Flying enemy that fires fireballs from a distance. Harder to reach!" },
    ],
    liveEvent: {
      name: "TNT Rainfall",
      description: "Bombs fall from the sky onto random locations in the arena.",
      strategy: "Look out for landing indicators and move away. TNT breaks walls and deals massive splash damage."
    },
     mechanics: [
      "PUSH: Still your primary defense and offense tool. Break rocks to clear paths!",
      "SPAWN PHASE: You start in a private map to farm items and XP before the main battle.",
      "FOG OF WAR: Enemies can surprise you — be cautious when moving blind!",
      "MYSTERY: There's a variable called 'marker' in gameState — figure out what it does!",
      "HIDDEN MECHANICS: The arena contains undocumented patterns. Test strategies and observe carefully!",
    ]
  },
  3: {
    title: "Round 3: Talents & The Floor is Lava",
    round: 3,
    description: "The ultimate showdown. Full arsenal unlocked. The environment itself turns against you. Master the hidden mechanics to dominate!",
    keyFeatures: [
      "SKILL TREE FULLY ENABLED",
      "Unlock abilities with gameState.unlockSkill(skillIdOrName) using gameState.myBot.skillPoints",
      "Use gameState.skillNameToId to map player-facing names to canonical ids",
      "Lava events turn the floor into a hazard",
      "FOG OF WAR: Vision radius 10 — the tightest visibility of all rounds!",
      "Hidden elements provide the greatest strategic advantage here — observation is key!",
    ],
    enemies: [
      { type: "Creeper, Spider, Ghast", description: "The full roster of enemies is present." },
    ],
    liveEvent: {
      name: "The Floor is Lava",
      description: "Large areas of the arena floor turn into lava for a duration.",
      strategy: "Stay on safe ground or use mobility skills like DASH or PHASE_SHIFT to survive."
    },
    mechanics: [
      "SKILLS: 4 branches (Offense, Control, Defense, Mobility). 12 total skills across 3 tiers.",
      "UNLOCK RULES: Hard limit of ONE skill per tier. Tier 1 costs 1 point, Tier 2 costs 1 point, Tier 3 costs 2 points (4 total for the full path).",
      "UNLOCK FEEDBACK: unlockSkill(skill) returns false when denied; gameState.myBot.lastUnlockError explains why.",
      "POINT ECONOMY: Real matches start at level 1 with 0 unspent points; you gain 1 point per level-up.",
      "LEVEL-UP BONUS: If at full health when leveling, you get extra shields and buffs instead of healing.",
      "FOG OF WAR: Limited vision + lava = high-stakes positioning decisions!",
      "MYSTERY: There's a variable called 'marker' in gameState — figure out what it does!",
      "HIDDEN MECHANICS: The arena contains undocumented patterns. Test strategies and observe carefully!",
    ],
    skillNameToIdMap: SKILL_NAME_TO_ID_MAP,
  }
};
