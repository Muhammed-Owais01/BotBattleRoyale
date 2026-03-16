'use client';

import { useState, useRef, useEffect, useCallback } from 'react';

/* ─── Skill tree data (duplicated lightly to avoid importing server-side module) ─── */

type SkillBranch = 'inferno' | 'storm' | 'fortify' | 'shadow';
type SkillTier = 1 | 2 | 3;

interface SkillDef {
    id: string;
    name: string;
    branch: SkillBranch;
    tier: SkillTier;
    cost: number;
    cooldown: number;
    parentId: string | null;
    actions: string[];
    description: string;
}

const SKILLS: SkillDef[] = [
    { id: 'ember_toss', name: 'Ember Toss', branch: 'inferno', tier: 1, cost: 1, cooldown: 5, parentId: null, actions: ['EMBER_UP', 'EMBER_DOWN', 'EMBER_LEFT', 'EMBER_RIGHT'], description: 'Lob ember 3 cells in a direction. 12 dmg to first bot/creeper hit.' },
    { id: 'fireball', name: 'Fireball', branch: 'inferno', tier: 2, cost: 1, cooldown: 8, parentId: 'ember_toss', actions: ['FIREBALL_UP', 'FIREBALL_DOWN', 'FIREBALL_LEFT', 'FIREBALL_RIGHT'], description: 'Launch fireball 5 cells. 18 direct + 8 splash (1-cell radius). Breaks rocks.' },
    { id: 'inferno_wave', name: 'Inferno Wave', branch: 'inferno', tier: 3, cost: 2, cooldown: 14, parentId: 'fireball', actions: ['INFERNO_UP', 'INFERNO_DOWN', 'INFERNO_LEFT', 'INFERNO_RIGHT'], description: '3-wide, 4-deep fire cone. 22 dmg + stun. Leaves burning ground (5 dmg/turn, 3 turns).' },

    { id: 'shock_bolt', name: 'Shock Bolt', branch: 'storm', tier: 1, cost: 1, cooldown: 6, parentId: null, actions: ['SHOCK_UP', 'SHOCK_DOWN', 'SHOCK_LEFT', 'SHOCK_RIGHT'], description: 'Bolt 4 cells. 8 dmg + stun (1 turn) to first hit.' },
    { id: 'lightning_strike', name: 'Lightning Strike', branch: 'storm', tier: 2, cost: 1, cooldown: 10, parentId: 'shock_bolt', actions: ['LIGHTNING'], description: 'Auto-targets nearest enemy within 6 Manhattan. 15 dmg + stun.' },
    { id: 'tempest', name: 'Tempest', branch: 'storm', tier: 3, cost: 2, cooldown: 16, parentId: 'lightning_strike', actions: ['TEMPEST'], description: 'Storm zone (3-cell radius) for 4 turns. 6 dmg/turn. Disables speed buff.' },

    { id: 'stone_skin', name: 'Stone Skin', branch: 'fortify', tier: 1, cost: 1, cooldown: 8, parentId: null, actions: ['STONE_SKIN'], description: '40% damage reduction for 4 turns. Uses the turn (no move).' },
    { id: 'barrier_wall', name: 'Barrier Wall', branch: 'fortify', tier: 2, cost: 1, cooldown: 12, parentId: 'stone_skin', actions: ['BARRIER_UP', 'BARRIER_DOWN', 'BARRIER_LEFT', 'BARRIER_RIGHT'], description: 'Summon 3-cell-wide temp wall 2 cells ahead. Blocks movement/projectiles 5 turns.' },
    { id: 'iron_golem', name: 'Iron Golem', branch: 'fortify', tier: 3, cost: 2, cooldown: 18, parentId: 'barrier_wall', actions: ['IRON_GOLEM'], description: 'Transform 5 turns: +50 shield, x2 push dmg, stun immune. Speed halved.' },

    { id: 'dash', name: 'Dash', branch: 'shadow', tier: 1, cost: 1, cooldown: 4, parentId: null, actions: ['DASH_UP', 'DASH_DOWN', 'DASH_LEFT', 'DASH_RIGHT'], description: 'Move 3 cells instantly, pass through bots (not walls). Collects items.' },
    { id: 'phase_shift', name: 'Phase Shift', branch: 'shadow', tier: 2, cost: 1, cooldown: 12, parentId: 'dash', actions: ['PHASE_SHIFT'], description: "Invulnerable 2 turns. Can't attack. Can still move/collect." },
    { id: 'shadow_strike', name: 'Shadow Strike', branch: 'shadow', tier: 3, cost: 2, cooldown: 14, parentId: 'phase_shift', actions: ['SHADOW_STRIKE'], description: 'Teleport to nearest enemy (5 Manhattan). 20 dmg + push away.' },
];

const BRANCHES: { key: SkillBranch; label: string; color: string; bgClass: string; borderClass: string; textClass: string; icon: string }[] = [
    { key: 'inferno', label: 'INFERNO', color: '#FF6B35', bgClass: 'bg-orange-500/10', borderClass: 'border-orange-500/40', textClass: 'text-orange-400', icon: '🔥' },
    { key: 'storm', label: 'STORM', color: '#4FC3F7', bgClass: 'bg-cyan-500/10', borderClass: 'border-cyan-500/40', textClass: 'text-cyan-400', icon: '⚡' },
    { key: 'fortify', label: 'FORTIFY', color: '#9E9E9E', bgClass: 'bg-gray-400/10', borderClass: 'border-gray-400/40', textClass: 'text-gray-300', icon: '🛡' },
    { key: 'shadow', label: 'SHADOW', color: '#AB47BC', bgClass: 'bg-purple-500/10', borderClass: 'border-purple-500/40', textClass: 'text-purple-400', icon: '👤' },
];

const TIER_ICONS: Record<string, string> = {
    ember_toss: '🔸', fireball: '🔥', inferno_wave: '🌊',
    shock_bolt: '⚡', lightning_strike: '🌩', tempest: '🌀',
    stone_skin: '🪨', barrier_wall: '🧱', iron_golem: '🤖',
    dash: '💨', phase_shift: '👻', shadow_strike: '🗡',
};

/* ─── Types for frame data ─── */

interface BotFrame {
    id: string;
    alive: boolean;
    skillPoints?: number;
    unlockedSkills?: string[];
    skillCooldowns?: Record<string, number>;
    phaseShift?: boolean;
    ironGolem?: boolean;
    stoneSkin?: boolean;
}

interface GameFrame {
    turn: number;
    bots: BotFrame[];
    events?: any[];
}

/* ─── Props ─── */

interface SkillTreeTrayProps {
    gameResult: { frames: GameFrame[] } | null;
    currentFrameIndex: number;
    userBotId?: string;
}

/* ═══════════════════════════════════════════════════════ */
/*  SKILL TREE TRAY COMPONENT                             */
/* ═══════════════════════════════════════════════════════ */

export default function SkillTreeTray({ gameResult, currentFrameIndex, userBotId }: SkillTreeTrayProps) {
    const [expanded, setExpanded] = useState(false);
    const [hoveredSkill, setHoveredSkill] = useState<string | null>(null);
    const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 });
    const trayRef = useRef<HTMLDivElement>(null);
    const [flashingSkills, setFlashingSkills] = useState<Set<string>>(new Set());

    // Get live bot frame data
    const currentFrame = gameResult
        ? gameResult.frames[Math.min(currentFrameIndex, gameResult.frames.length - 1)]
        : null;

    const userBot = currentFrame?.bots.find(b => b.id === userBotId);
    const isLiveMatch = gameResult !== null && gameResult.frames.length > 0;

    // Build unlocked set and cooldowns from live data
    const unlockedSkills = new Set<string>(userBot?.unlockedSkills ?? []);
    const skillCooldowns: Record<string, number> = userBot?.skillCooldowns ?? {};
    const skillPoints = userBot?.skillPoints ?? 0;

    // Flash skills when they're used (scan events)
    useEffect(() => {
        if (!currentFrame?.events) return;
        const newFlash = new Set<string>();
        for (const evt of currentFrame.events) {
            if (
                evt.bot === userBotId &&
                (evt.type === 'skill_projectile' || evt.type === 'skill_bolt' || evt.type === 'skill_explosion' ||
                    evt.type === 'skill_lightning' || evt.type === 'skill_zone' || evt.type === 'skill_buff' ||
                    evt.type === 'skill_barrier' || evt.type === 'skill_transform' || evt.type === 'skill_dash' ||
                    evt.type === 'skill_teleport' || evt.type === 'skill_cone')
            ) {
                if (evt.skillId) newFlash.add(evt.skillId);
            }
        }
        if (newFlash.size > 0) {
            setFlashingSkills(newFlash);
            const timer = setTimeout(() => setFlashingSkills(new Set()), 400);
            return () => clearTimeout(timer);
        }
    }, [currentFrameIndex, currentFrame?.events, userBotId]);

    const getSkillState = useCallback((skill: SkillDef): 'locked' | 'unlockable' | 'unlocked' | 'on_cooldown' | 'ready' => {
        if (!isLiveMatch || !userBot) {
            return 'locked'; // Pre-match reference mode
        }
        if (!unlockedSkills.has(skill.id)) {
            // Check if could be unlocked
            const parentOk = skill.parentId === null || unlockedSkills.has(skill.parentId);
            const pointsOk = skillPoints >= skill.cost;
            return parentOk && pointsOk ? 'unlockable' : 'locked';
        }
        // Unlocked — check cooldown
        const cd = skillCooldowns[skill.id] ?? 0;
        if (cd > 0) return 'on_cooldown';
        return 'ready';
    }, [isLiveMatch, userBot, unlockedSkills, skillCooldowns, skillPoints]);

    const handleMouseEnter = (skillId: string, e: React.MouseEvent) => {
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const trayRect = trayRef.current?.getBoundingClientRect();
        setTooltipPos({
            x: rect.left - (trayRect?.left ?? 0) - 200,
            y: rect.top - (trayRect?.top ?? 0),
        });
        setHoveredSkill(skillId);
    };

    const branchSkills = (branch: SkillBranch) =>
        SKILLS.filter(s => s.branch === branch).sort((a, b) => a.tier - b.tier);

    const hoveredDef = hoveredSkill ? SKILLS.find(s => s.id === hoveredSkill) : null;

    return (
        <div
            ref={trayRef}
            className="absolute right-0 top-0 h-full z-20 flex"
            style={{ pointerEvents: 'none' }}
        >
            {/* Tooltip (floats to the left of the tray) */}
            {hoveredDef && expanded && (
                <div
                    className="absolute z-30 w-52 p-3 bg-[#0a0a1a]/95 border border-gray-700/60 rounded-lg shadow-xl backdrop-blur-sm"
                    style={{
                        left: Math.max(8, tooltipPos.x),
                        top: Math.min(tooltipPos.y, 320),
                        pointerEvents: 'none',
                    }}
                >
                    <div className="flex items-center gap-1.5 mb-1.5">
                        <span className="text-base">{TIER_ICONS[hoveredDef.id] ?? '⬡'}</span>
                        <span className="font-pixel text-sm text-white">{hoveredDef.name}</span>
                    </div>
                    <div className="flex items-center gap-2 text-[10px] text-gray-400 mb-2">
                        <span className={BRANCHES.find(b => b.key === hoveredDef.branch)?.textClass}>
                            {hoveredDef.branch.toUpperCase()}
                        </span>
                        <span>•</span>
                        <span>Tier {hoveredDef.tier}</span>
                        <span>•</span>
                        <span>Cost: {hoveredDef.cost}pt</span>
                    </div>
                    <p className="text-xs text-gray-300 leading-relaxed mb-2">{hoveredDef.description}</p>
                    <div className="text-[10px] space-y-1">
                        <div className="text-gray-500">
                            Cooldown: <span className="text-gray-300">{hoveredDef.cooldown} turns</span>
                        </div>
                        <div className="text-gray-500">
                            Actions: <span className="text-cyan-400 font-mono">{hoveredDef.actions.join(', ')}</span>
                        </div>
                        {hoveredDef.parentId && (
                            <div className="text-gray-500">
                                Requires: <span className="text-amber-400">{SKILLS.find(s => s.id === hoveredDef.parentId)?.name}</span>
                            </div>
                        )}
                    </div>
                    {/* Live state if available */}
                    {isLiveMatch && userBot && (
                        <div className="mt-2 pt-2 border-t border-gray-700/40">
                            {(() => {
                                const state = getSkillState(hoveredDef);
                                const stateColors: Record<string, string> = {
                                    locked: 'text-gray-600',
                                    unlockable: 'text-emerald-400',
                                    unlocked: 'text-white',
                                    on_cooldown: 'text-amber-400',
                                    ready: 'text-emerald-400',
                                };
                                const stateLabels: Record<string, string> = {
                                    locked: '🔒 Locked',
                                    unlockable: '✦ Can Unlock',
                                    unlocked: '✓ Unlocked',
                                    on_cooldown: `⏳ CD: ${skillCooldowns[hoveredDef.id]} turns`,
                                    ready: '✓ Ready!',
                                };
                                return (
                                    <span className={`text-[10px] font-bold ${stateColors[state]}`}>
                                        {stateLabels[state]}
                                    </span>
                                );
                            })()}
                        </div>
                    )}
                </div>
            )}

            {/* Collapsed tab handle */}
            <button
                onClick={() => setExpanded(!expanded)}
                className="self-center h-28 w-9 flex items-center justify-center
          bg-[#0d0d1f]/90 border border-r-0 border-gray-700/50 rounded-l-lg
          hover:bg-[#151530] transition-all cursor-pointer backdrop-blur-sm"
                style={{ pointerEvents: 'auto', writingMode: 'vertical-rl', textOrientation: 'mixed' }}
                title={expanded ? 'Close skill tree' : 'Open skill tree'}
            >
                <span className="font-pixel text-[10px] text-amber-400 tracking-[3px]">
                    {expanded ? '▶' : '◀'} SKILLS
                </span>
            </button>

            {/* Expanded panel */}
            <div
                className={`transition-all duration-300 ease-in-out overflow-hidden
          bg-[#0a0a1a]/95 border-l border-gray-700/50 backdrop-blur-sm
          ${expanded ? 'w-[310px] opacity-100' : 'w-0 opacity-0'}`}
                style={{ pointerEvents: expanded ? 'auto' : 'none' }}
            >
                <div className="w-[310px] h-full flex flex-col p-3 overflow-y-auto">

                    {/* Header */}
                    <div className="text-center mb-3">
                        <div className="font-pixel text-xs text-amber-400 tracking-widest mb-1">
                            ═══ SKILL TREE ═══
                        </div>
                        {isLiveMatch && userBot ? (
                            <div className="flex items-center justify-center gap-3 text-[11px]">
                                <span className="text-gray-400">
                                    Points: <span className="text-amber-300 font-bold">{skillPoints}</span>
                                </span>
                                <span className="text-gray-600">|</span>
                                <span className="text-gray-400">
                                    Unlocked: <span className="text-emerald-400 font-bold">{unlockedSkills.size}</span>
                                    <span className="text-gray-600">/12</span>
                                </span>
                            </div>
                        ) : (
                            <div className="text-[10px] text-gray-500 leading-relaxed">
                                Plan your build! Unlock skills in your bot code.<br />
                                <span className="font-mono text-cyan-500 text-[9px]">gameState.unlockSkill("ember_toss")</span>
                            </div>
                        )}
                    </div>

                    {/* Skill Tree Grid — 4 columns */}
                    <div className="grid grid-cols-4 gap-1.5 flex-1">
                        {BRANCHES.map(branch => {
                            const skills = branchSkills(branch.key);
                            return (
                                <div key={branch.key} className="flex flex-col items-center gap-0">
                                    {/* Branch header */}
                                    <div className={`w-full text-center py-1 rounded-t border-b-2 ${branch.bgClass}`}
                                        style={{ borderBottomColor: branch.color }}
                                    >
                                        <div className="text-xs">{branch.icon}</div>
                                        <div className={`font-pixel text-[7px] tracking-wider ${branch.textClass}`}>
                                            {branch.label}
                                        </div>
                                    </div>

                                    {/* Tier nodes */}
                                    {skills.map((skill, idx) => {
                                        const state = getSkillState(skill);
                                        const isFlashing = flashingSkills.has(skill.id);
                                        const cd = skillCooldowns[skill.id] ?? 0;

                                        // Style based on state
                                        let nodeClasses = 'border-2 rounded-lg cursor-pointer transition-all duration-200 ';
                                        let innerClasses = '';

                                        switch (state) {
                                            case 'locked':
                                                nodeClasses += 'border-gray-800/60 bg-gray-900/40 opacity-40';
                                                innerClasses = 'grayscale';
                                                break;
                                            case 'unlockable':
                                                nodeClasses += `border-dashed bg-gray-900/60 animate-pulse`;
                                                nodeClasses += ` border-[${branch.color}]`;
                                                innerClasses = '';
                                                break;
                                            case 'unlocked':
                                            case 'ready':
                                                nodeClasses += `bg-gray-900/80`;
                                                innerClasses = '';
                                                break;
                                            case 'on_cooldown':
                                                nodeClasses += `bg-gray-900/80 opacity-70`;
                                                innerClasses = '';
                                                break;
                                        }

                                        if (isFlashing) {
                                            nodeClasses += ' ring-2 ring-white/60 scale-110';
                                        }

                                        return (
                                            <div key={skill.id} className="flex flex-col items-center w-full">
                                                {/* Connector line */}
                                                {idx > 0 && (
                                                    <div
                                                        className="w-0.5 h-2"
                                                        style={{
                                                            backgroundColor: unlockedSkills.has(skills[idx - 1].id)
                                                                ? branch.color
                                                                : '#333',
                                                        }}
                                                    />
                                                )}

                                                {/* Skill node */}
                                                <div
                                                    className={`relative p-1.5 w-full ${nodeClasses}`}
                                                    style={{
                                                        borderColor: state === 'unlockable'
                                                            ? branch.color
                                                            : state === 'ready' || state === 'unlocked'
                                                                ? branch.color + '80'
                                                                : state === 'on_cooldown'
                                                                    ? branch.color + '40'
                                                                    : undefined,
                                                    }}
                                                    onMouseEnter={(e) => handleMouseEnter(skill.id, e)}
                                                    onMouseLeave={() => setHoveredSkill(null)}
                                                >
                                                    <div className={`flex flex-col items-center gap-0.5 ${innerClasses}`}>
                                                        <span className={`text-sm leading-none ${state === 'locked' ? 'opacity-50' : ''}`}>
                                                            {state === 'locked' ? '🔒' : TIER_ICONS[skill.id] ?? '⬡'}
                                                        </span>
                                                        <span className={`text-[8px] font-pixel text-center leading-tight ${state === 'locked' ? 'text-gray-600' : 'text-gray-200'
                                                            }`}>
                                                            {skill.name}
                                                        </span>
                                                        {/* Cost badge */}
                                                        <span className={`text-[7px] ${state === 'locked' ? 'text-gray-700' :
                                                                state === 'unlockable' ? 'text-amber-400' :
                                                                    'text-gray-500'
                                                            }`}>
                                                            {state === 'ready' ? '✓' :
                                                                state === 'on_cooldown' ? `CD:${cd}` :
                                                                    state === 'unlocked' ? '✓' :
                                                                        `${skill.cost}pt`}
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            );
                        })}
                    </div>

                    {/* Footer — quick reference */}
                    <div className="mt-3 pt-2 border-t border-gray-800/60">
                        <div className="text-[9px] text-gray-600 text-center">
                            Tier 1-2: <span className="text-gray-400">1 pt</span> • Tier 3: <span className="text-gray-400">2 pt</span> • Max: <span className="text-gray-400">9 pt</span> (at Lv10)
                        </div>
                        {isLiveMatch && userBot && (
                            <div className="mt-1 flex flex-wrap justify-center gap-1">
                                {Array.from(unlockedSkills).map(id => {
                                    const sk = SKILLS.find(s => s.id === id);
                                    if (!sk) return null;
                                    const cd = skillCooldowns[id] ?? 0;
                                    const br = BRANCHES.find(b => b.key === sk.branch);
                                    return (
                                        <span
                                            key={id}
                                            className={`text-[8px] px-1 py-0.5 rounded border ${cd > 0
                                                    ? 'border-gray-700 text-gray-500 bg-gray-900/50'
                                                    : `border-opacity-40 bg-opacity-10`
                                                }`}
                                            style={{
                                                borderColor: cd > 0 ? undefined : br?.color,
                                                backgroundColor: cd > 0 ? undefined : br?.color + '15',
                                                color: cd > 0 ? undefined : br?.color,
                                            }}
                                        >
                                            {TIER_ICONS[id]} {cd > 0 ? `CD:${cd}` : '✓'}
                                        </span>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
