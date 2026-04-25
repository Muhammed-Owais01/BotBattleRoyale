'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { Play, Zap, Swords, Wand2, RefreshCw, ArrowLeft, Joystick, Cpu, Sparkles, Package } from 'lucide-react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { HeadlessGame } from '@/lib/game-engine';
import { SKILL_TREE, BRANCH_COLORS } from '@/lib/skill-tree';

// Rename to avoid any potential name collision with existing exports or Next.js internals
const DynamicArenaRenderer = dynamic(() => import('@/components/GameRenderer'), { ssr: false });

const DEFAULT_TEMPLATE = `class Bot {
  constructor(botId) {
    this.botId = botId;
  }
  
  takeTurn(gameState) {
    const me = gameState.myBot;
    
    // 1. AUTO-UNLOCK SKILLS
    // You have skillPoints based on your level.
    // Level 10 gives 9 points (can unlock Tier 3 in two branches)
    for (const skill of gameState.skillTree) {
      if (me.skillPoints >= skill.cost && !me.skills[skill.id]) {
        gameState.unlockSkill(skill.id);
      }
    }

    // 2. TARGETING
    const enemies = gameState.otherBots.filter(b => b.health > 0);
    if (enemies.length === 0) return "STAY";

    const target = enemies[0];
    const dx = target.position[0] - me.position[0];
    const dy = target.position[1] - me.position[1];
    let dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "RIGHT" : "LEFT") : (dy > 0 ? "DOWN" : "UP");

    // 3. COMBAT LOGIC
    // Test your abilities here!
    if (me.skills.fireball?.ready) return "FIREBALL_" + dir;
    if (me.skills.lightning_strike?.ready) return "LIGHTNING";
    
    // Movement
    return "MOVE_" + dir;
  }
}`;

export default function SkillTestPage() {
    const router = useRouter();
    
    // Mode State
    const [mode, setMode] = useState<'simulation' | 'manual'>('simulation');
    
    // Simulation State
    const [simResult, setSimResult] = useState<any>(null);
    const [loading, setLoading] = useState(false);
    const [initialLevel, setInitialLevel] = useState(10);
    const [botCode, setBotCode] = useState(DEFAULT_TEMPLATE);

    // Manual State
    const [manualGame, setManualGame] = useState<HeadlessGame | null>(null);
    const [manualFrames, setManualFrames] = useState<any[]>([]);
    const [manualTick, setManualTick] = useState(0);
    const [includeAggressiveBot, setIncludeAggressiveBot] = useState(true);
    const heldMoveRef = useRef<string | null>(null);
    const queuedSkillRef = useRef<string | null>(null);
    const lastDirRef = useRef<'UP' | 'DOWN' | 'LEFT' | 'RIGHT'>('RIGHT');
    const tickIntervalRef = useRef<NodeJS.Timeout | null>(null);

    // Live Event State
    const [lavaEventActive, setLavaEventActive] = useState(false);
    const [tntEventActive, setTntEventActive] = useState(false);

    // ── Simulation Logic ──
    const runSim = () => {
        setLoading(true);
        setSimResult(null);
        setTimeout(() => {
            try {
                const game = new HeadlessGame({
                    lavaEventActive,
                    bombEventActive: tntEventActive,  // Pass TNT event config
                    liveEventStartDelayTurns: 0,      // Start immediately for testing
                    roundNumber: 2,                   // Match Round 2 TNT rain behavior
                });
                game.addBotFromCode(botCode, 'tester');
                game.addDefaultBots(4);

                const tester = game.getBots().find((b: any) => b.id === 'tester');
                if (tester) {
                    for (let i = 1; i < initialLevel; i++) {
                        tester.xp += 1100; // Guarantee level up
                        // HeadlessGame handles level up internally in processTurn or checkLevelUp
                        // but since we want it immediately for state capture in runFull:
                        (tester as any).checkLevelUp();
                    }
                }

                const result = game.runFull(1);
                setSimResult(result);
            } catch (e: any) {
                alert("Bot Error: " + (e.message || e));
            }
            setLoading(false);
        }, 100);
    };

    // ── Manual Logic ──
    const initManualControl = useCallback((opts?: { includeAggressive?: boolean }) => {
        const includeAggressive = opts?.includeAggressive ?? includeAggressiveBot;
        const game = new HeadlessGame({ 
            maxTurns: 5000,
            lavaEventActive,
            bombEventActive: tntEventActive,  // Pass TNT event config
            liveEventStartDelayTurns: 0,      // Start immediately for testing
            roundNumber: 2,                   // Match Round 2 TNT rain behavior
        });
        
        // Manual character "Brain" that reads from our Refs
        const manualBrain = {
            takeTurn: () => {
                if (queuedSkillRef.current) {
                    const action = queuedSkillRef.current;
                    queuedSkillRef.current = null;
                    return action;
                }
                return heldMoveRef.current || 'STAY';
            }
        };

        // Add tester bot with manual brain
        game.addBotFromCode(`class Bot { constructor(id){}; takeTurn(gs){ return "STAY"; } }`, 'PLAYER');
        const playerBot = game.getBots().find((b: any) => b.id === 'PLAYER');
        if (playerBot) {
            playerBot.brain = manualBrain;
            playerBot.level = 10;
            playerBot.xp = 2000;
            // Unlock ALL skills for testing
            SKILL_TREE.forEach(s => playerBot.unlockedSkills.add(s.id));
        }

        game.addDefaultBots(3, { includeAggressive }); // Some dummies to test on

        setManualGame(game);
        setManualFrames([game.captureFrame()]);
        setManualTick(0);
    }, [includeAggressiveBot, lavaEventActive, tntEventActive]);

    // Manual Loop
    useEffect(() => {
        if (mode === 'manual' && !manualGame) {
            initManualControl();
        }
        
        if (mode === 'manual' && manualGame) {
            tickIntervalRef.current = setInterval(() => {
                const newFrame = manualGame.tick();
                setManualFrames(prev => [...prev].concat(newFrame));
                setManualTick(t => t + 1);
            }, 120); // Fast but playable turn rate
        }

        return () => {
            if (tickIntervalRef.current) clearInterval(tickIntervalRef.current);
        };
    }, [mode, manualGame, initManualControl]);

    // Keyboard Listeners for Manual Mode
    useEffect(() => {
        if (mode !== 'manual') return;

        const keysHeld = new Set<string>();

        const updateAction = () => {
            let dir: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | null = null;
            if (keysHeld.has('w') || keysHeld.has('arrowup')) dir = 'UP';
            else if (keysHeld.has('s') || keysHeld.has('arrowdown')) dir = 'DOWN';
            else if (keysHeld.has('a') || keysHeld.has('arrowleft')) dir = 'LEFT';
            else if (keysHeld.has('d') || keysHeld.has('arrowright')) dir = 'RIGHT';

            if (dir) {
                heldMoveRef.current = `MOVE_${dir}`;
                lastDirRef.current = dir;
            } else {
                heldMoveRef.current = null;
            }
        };

        const handleKeyDown = (e: KeyboardEvent) => {
            const k = e.key.toLowerCase();
            if (['w','s','a','d','arrowup','arrowdown','arrowleft','arrowright'].includes(k)) {
                keysHeld.add(k);
                updateAction();
            }
        };

        const handleKeyUp = (e: KeyboardEvent) => {
            const k = e.key.toLowerCase();
            keysHeld.delete(k);
            updateAction();
        };

        window.addEventListener('keydown', handleKeyDown);
        window.addEventListener('keyup', handleKeyUp);
        return () => {
            window.removeEventListener('keydown', handleKeyDown);
            window.removeEventListener('keyup', handleKeyUp);
        };
    }, [mode]);

    const triggerSkill = (skillId: string) => {
        if (mode !== 'manual') return;
        const skill = SKILL_TREE.find(s => s.id === skillId);
        if (!skill) return;

        const isDirectional = skill.actions.some(a => a.includes('_UP'));
        if (isDirectional) {
            queuedSkillRef.current = `${skill.actions[0].split('_')[0]}_${lastDirRef.current}`;
        } else {
            queuedSkillRef.current = skill.actions[0];
        }
    };

    const triggerAetherBolt = () => {
        if (mode !== 'manual') return;
        queuedSkillRef.current = `AETHER_BOLT_${lastDirRef.current}`;
    };

    const grantAetherRelicForTest = () => {
        if (!manualGame) return;
        const player = manualGame.getBots().find((b: any) => b.id === 'PLAYER');
        if (!player) return;
        player.hasAetherRelic = true;
        player.aetherBoltCooldown = 0;
    };

    const playerHasRelic =
        mode === 'manual' &&
        !!manualFrames[manualFrames.length - 1]?.bots?.find((b: any) => b.id === 'PLAYER')?.hasAetherRelic;

    const fullscreenAbilityControls = (
        <div className="space-y-1">
            <button
                onClick={() => {
                    const next = !includeAggressiveBot;
                    setIncludeAggressiveBot(next);
                    setManualGame(null);
                    initManualControl({ includeAggressive: next });
                }}
                className={`w-full flex items-center justify-between px-2 py-1 mc-block-border transition-all ${includeAggressiveBot ? 'bg-mc-gold/20 border-mc-gold' : 'bg-mc-black/50 border-[#444]'}`}
            >
                <span className="font-pixel text-[7px] text-mc-textPrimary">Aggressive Bot</span>
                <span className="font-pixel text-[7px] text-white">{includeAggressiveBot ? 'ON' : 'OFF'}</span>
            </button>
            <div className="font-pixel text-[8px] uppercase text-mc-gold text-center">Ability Cast Panel</div>
            <div className="grid grid-cols-3 gap-1 mb-1">
                <button
                    onClick={grantAetherRelicForTest}
                    className={`group flex flex-col items-center justify-center mc-block-border p-2 transition-all ${playerHasRelic ? 'bg-cyan-900/70 border-cyan-400' : 'bg-cyan-950/70 border-cyan-700 hover:border-cyan-500'}`}
                    title="Grant relic instantly for Aether Bolt testing"
                >
                    <Sparkles className="w-4 h-4 text-cyan-200 mx-auto" />
                    <span className="font-pixel text-[6px] mt-1 text-center leading-tight text-cyan-100">Relic</span>
                    <span className="font-pixel text-[6px] text-cyan-200 mt-1">{playerHasRelic ? 'READY' : 'GRANT'}</span>
                </button>
                <button
                    onClick={triggerAetherBolt}
                    className="group flex flex-col items-center justify-center mc-block-border p-2 transition-all bg-cyan-900/50 border-cyan-500 hover:bg-cyan-800/60"
                    title="Fire Aether Bolt in your last movement direction"
                >
                    <Zap className="w-4 h-4 text-cyan-200 mx-auto" />
                    <span className="font-pixel text-[6px] mt-1 text-center leading-tight text-cyan-100">Aether Bolt</span>
                    <span className="font-pixel text-[6px] text-white mt-1">CAST</span>
                </button>
                <button
                    onClick={() => {
                        if (manualGame) (manualGame as any).triggerSpiritBombForBot('PLAYER');
                    }}
                    className="group flex flex-col items-center justify-center mc-block-border p-2 transition-all bg-violet-900/50 border-violet-500 hover:bg-violet-800/60"
                    title="Trigger Spirit Bomb charging at map center"
                >
                    <Sparkles className="w-4 h-4 text-violet-200 mx-auto" />
                    <span className="font-pixel text-[6px] mt-1 text-center leading-tight text-violet-100">S-Bomb</span>
                    <span className="font-pixel text-[6px] text-white mt-1">TEST</span>
                </button>
            </div>
            <div className="grid grid-cols-3 gap-1">
                {SKILL_TREE.map((skill) => (
                    <button
                        key={`fs-${skill.id}`}
                        onClick={() => triggerSkill(skill.id)}
                        className="group flex flex-col items-center justify-center bg-mc-black/90 mc-block-border p-1.5 hover:border-mc-gold transition-all"
                        title={skill.name}
                    >
                        <div className="relative h-8 w-8 mc-block-border border-[#444] group-hover:border-mc-gold overflow-hidden">
                            <img
                                src={`/skill-icons/${skill.id}.webp`}
                                alt={skill.name}
                                className="w-full h-full object-cover"
                            />
                        </div>
                        <span className="font-pixel text-[6px] text-white mt-1 text-center leading-tight line-clamp-1 w-full">{skill.name}</span>
                    </button>
                ))}
            </div>
            
            <div className="font-pixel text-[8px] uppercase text-mc-gold text-center mt-4">Live Events</div>
            <div className="grid grid-cols-3 gap-1 mt-1">
                <button
                    onClick={() => {
                        const next = !lavaEventActive;
                        setLavaEventActive(next);
                        if (manualGame) manualGame.lavaEventActive = next;
                    }}
                    className={`group flex flex-col items-center justify-center mc-block-border p-2 transition-all ${lavaEventActive ? 'bg-mc-gold/20 border-mc-gold' : 'bg-mc-black/90 border-[#444]'}`}
                    title="Floor is Lava"
                >
                    <span className={`font-pixel text-[6px] mt-1 text-center leading-tight ${lavaEventActive ? 'text-mc-gold' : 'text-white'}`}>Floor is Lava</span>
                    <span className="font-pixel text-[6px] text-white mt-1">{lavaEventActive ? 'ON' : 'OFF'}</span>
                </button>
                <button
                    onClick={() => {
                        const next = !tntEventActive;
                        setTntEventActive(next);
                        if (manualGame) {
                            manualGame.tntEventActive = next;
                            (manualGame as any).scheduledLiveEventStartTurn = (manualGame as any).turn;
                            // Reset bomb spawning to start immediately
                            if (next) {
                                (manualGame as any).nextBombSpawnTurn = (manualGame as any).turn;
                            }
                        }
                    }}
                    className={`group flex flex-col items-center justify-center mc-block-border p-2 transition-all ${tntEventActive ? 'bg-mc-gold/20 border-mc-gold' : 'bg-mc-black/90 border-[#444]'}`}
                    title="TNT Rain"
                >
                    <span className={`font-pixel text-[6px] mt-1 text-center leading-tight ${tntEventActive ? 'text-mc-gold' : 'text-white'}`}>TNT Rain</span>
                    <span className="font-pixel text-[6px] text-white mt-1">{tntEventActive ? 'ON' : 'OFF'}</span>
                </button>
                <button
                    type="button"
                    onClick={() => {
                        if (manualGame) {
                            (manualGame as any).spawnTestChestsNearBot('PLAYER', 6);
                        }
                    }}
                    className="group flex flex-col items-center justify-center mc-block-border p-2 transition-all bg-amber-950/80 border-amber-700/70 hover:bg-amber-900/90 hover:border-amber-500"
                    title="Spawn 6 chests near you — only one holds the relic"
                >
                    <Package className="w-4 h-4 text-amber-200 mx-auto" />
                    <span className="font-pixel text-[6px] mt-1 text-center leading-tight text-amber-100">Chests</span>
                    <span className="font-pixel text-[6px] text-amber-200/90 mt-1">SPAWN</span>
                </button>
            </div>
            <div className="grid grid-cols-2 gap-1 mt-1">
                {/* Test TNT buttons for debugging */}
                <button
                    type="button"
                    onClick={() => {
                        if (manualGame) {
                            (manualGame as any).spawnBombNearBot('PLAYER', false);
                        }
                    }}
                    className="group flex flex-col items-center justify-center mc-block-border p-2 transition-all bg-red-900/50 border-red-500 hover:bg-red-800/50"
                    title="Spawn Regular TNT near Player"
                >
                    <span className="font-pixel text-[6px] mt-1 text-center leading-tight text-red-300">Red TNT</span>
                    <span className="font-pixel text-[6px] text-white mt-1">TEST</span>
                </button>
                <button
                    type="button"
                    onClick={() => {
                        if (manualGame) {
                            (manualGame as any).spawnBombNearBot('PLAYER', true);
                        }
                    }}
                    className="group flex flex-col items-center justify-center mc-block-border p-2 transition-all bg-blue-900/50 border-blue-500 hover:bg-blue-800/50"
                    title="Spawn Blessed TNT near Player"
                >
                    <span className="font-pixel text-[6px] mt-1 text-center leading-tight text-blue-300">Blue TNT</span>
                    <span className="font-pixel text-[6px] text-white mt-1">TEST</span>
                </button>
            </div>
        </div>
    );

    return (
        <div className="min-h-screen bg-mc-stone p-6 lg:p-8 font-mono">
            <div className="max-w-[1600px] mx-auto">
                <header className="flex flex-col md:flex-row md:items-center gap-6 mb-8 text-white">
                    <div className="flex items-center gap-4">
                        <button onClick={() => router.push('/playground')} className="mc-btn !p-3 hover:shadow-mc-glow transition-all">
                            <ArrowLeft className="w-5 h-5" />
                        </button>
                        <div className="bg-mc-black mc-block-border p-3 shadow-mc-raised">
                            <Zap className="text-mc-gold w-8 h-8" />
                        </div>
                        <div>
                            <h1 className="font-pixel text-2xl text-mc-textPrimary tracking-tight">Ability Developer Sandbox</h1>
                            <p className="text-mc-textMuted uppercase text-[10px] tracking-[0.2em]">Prototype your bot and test abilities instantly</p>
                        </div>
                    </div>
                    
                    <div className="flex-1" />

                    {/* Mode Toggle */}
                    <div className="flex bg-mc-black mc-block-border p-1">
                        <button 
                            onClick={() => setMode('simulation')}
                            className={`flex items-center gap-2 px-4 py-2 font-pixel text-[10px] transition-all ${mode === 'simulation' ? 'bg-mc-gold text-mc-black' : 'text-mc-textMuted hover:text-white'}`}
                        >
                            <Cpu className="w-3 h-3" /> Bot Sim
                        </button>
                        <button 
                            onClick={() => setMode('manual')}
                            className={`flex items-center gap-2 px-4 py-2 font-pixel text-[10px] transition-all ${mode === 'manual' ? 'bg-mc-gold text-mc-black' : 'text-mc-textMuted hover:text-white'}`}
                        >
                            <Joystick className="w-3 h-3" /> Live Play
                        </button>
                    </div>

                    <div className="flex items-center gap-4">
                        {mode === 'simulation' ? (
                            <button
                                onClick={runSim}
                                disabled={loading}
                                className="mc-btn mc-btn-gold flex items-center justify-center gap-4 px-8 py-4 group shadow-mc-raised hover:scale-[1.02] active:scale-[0.98] transition-all"
                            >
                                {loading ? <RefreshCw className="animate-spin w-5 h-5 text-mc-black" /> : <Play className="w-5 h-5 text-mc-black" />}
                                <span className="font-pixel text-sm text-mc-black">Deploy Simulation</span>
                            </button>
                        ) : (
                            <div className="flex items-center gap-3">
                                <button
                                    onClick={() => {
                                        const next = !includeAggressiveBot;
                                        setIncludeAggressiveBot(next);
                                        setManualGame(null);
                                        initManualControl({ includeAggressive: next });
                                    }}
                                    className={`mc-btn flex items-center justify-center gap-2 px-4 py-3 font-pixel text-[10px] ${includeAggressiveBot ? 'mc-btn-gold' : ''}`}
                                >
                                    <Cpu className={`w-4 h-4 ${includeAggressiveBot ? 'text-mc-black' : 'text-mc-textPrimary'}`} />
                                    <span className={`${includeAggressiveBot ? 'text-mc-black' : 'text-mc-textPrimary'}`}>Aggressive {includeAggressiveBot ? 'ON' : 'OFF'}</span>
                                </button>
                                <button
                                    onClick={() => { setManualGame(null); initManualControl(); }}
                                    className="mc-btn mc-btn-gold flex items-center justify-center gap-4 px-8 py-4 group shadow-mc-raised hover:scale-[1.02] active:scale-[0.98] transition-all"
                                >
                                    <RefreshCw className="w-5 h-5 text-mc-black" />
                                    <span className="font-pixel text-sm text-mc-black">Reset Arena</span>
                                </button>
                            </div>
                        )}
                    </div>
                </header>

                <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 h-[calc(100vh-200px)] min-h-[600px]">
                    
                    {/* LEFT COLUMN: Editor (Simulation) or Skill Palette (Manual) */}
                    <div className="xl:col-span-4 flex flex-col h-full space-y-4">
                        {mode === 'simulation' ? (
                            <>
                                <section className="bg-mc-cobble mc-block-border p-4 flex-1 flex flex-col overflow-hidden shadow-mc-raised">
                                    <div className="flex items-center justify-between mb-3 text-[10px] font-pixel text-mc-grass uppercase">
                                        <div className="flex items-center gap-2"><Wand2 className="w-4 h-4" /> Bot Code Editor</div>
                                    </div>
                                    <div className="relative flex-1 bg-mc-black mc-block-border-inset group">
                                        <textarea
                                            value={botCode}
                                            onChange={(e) => setBotCode(e.target.value)}
                                            className="w-full h-full bg-transparent text-mc-gold font-mono text-xs focus:outline-none resize-none custom-scrollbar p-4"
                                            spellCheck={false}
                                        />
                                    </div>
                                </section>

                                <section className="bg-mc-cobble mc-block-border p-5 h-32 shadow-mc-raised">
                                    <div className="flex justify-between items-center mb-3">
                                        <label className="text-[10px] text-mc-textMuted uppercase font-pixel">Simulation Power Level</label>
                                        <span className="font-pixel text-mc-gold">LVL {initialLevel}</span>
                                    </div>
                                    <input
                                        type="range" min="1" max="10"
                                        value={initialLevel}
                                        onChange={(e) => setInitialLevel(parseInt(e.target.value))}
                                        className="w-full h-2 bg-mc-black rounded-none appearance-none cursor-pointer accent-mc-grass mb-2"
                                    />
                                </section>
                            </>
                        ) : (
                            <section className="bg-mc-cobble mc-block-border p-6 flex-1 flex flex-col overflow-y-auto custom-scrollbar shadow-mc-raised">
                                <div className="flex items-center gap-2 mb-6 font-pixel text-mc-gold text-xs border-b border-mc-gold/20 pb-2">
                                    <Sparkles className="w-4 h-4" /> 
                                    ABILITY PALETTE
                                </div>
                                
                                <div className="grid grid-cols-2 gap-4">
                                    {SKILL_TREE.map(skill => (
                                        <button 
                                            key={skill.id}
                                            onClick={() => triggerSkill(skill.id)}
                                            className="group flex flex-col items-center bg-mc-black mc-block-border p-3 hover:border-mc-gold transition-all hover:-translate-y-1 active:translate-y-0 shadow-mc-raised"
                                        >
                                            <div className="relative h-12 w-12 mb-2 mc-block-border border-[#444] group-hover:border-mc-gold">
                                                <img 
                                                    src={`/skill-icons/${skill.id}.webp`}
                                                    alt={skill.name}
                                                    className="w-full h-full object-cover"
                                                />
                                                <div className="absolute -bottom-1 -right-1 bg-mc-gold text-mc-black font-pixel text-[6px] px-1">
                                                    T{skill.tier}
                                                </div>
                                            </div>
                                            <span className="font-pixel text-[8px] text-white text-center line-clamp-1">{skill.name}</span>
                                            <span className="text-[6px] text-mc-textMuted uppercase mt-1">Ready</span>
                                        </button>
                                    ))}
                                </div>

                                <div className="mt-8 bg-black/40 p-4 mc-block-border border-[#444] text-[10px] text-mc-textMuted space-y-2">
                                    <p className="text-mc-gold font-pixel text-[8px] uppercase mb-2 text-center">Controls</p>
                                    <div className="grid grid-cols-3 gap-1">
                                        <button
                                            onClick={grantAetherRelicForTest}
                                            className={`group flex flex-col items-center justify-center mc-block-border p-2 transition-all ${playerHasRelic ? 'bg-cyan-900/70 border-cyan-400' : 'bg-cyan-950/70 border-cyan-700 hover:border-cyan-500'}`}
                                            title="Grant relic instantly for Aether Bolt testing"
                                        >
                                            <span className="font-pixel text-[7px] mt-1 text-center leading-tight text-cyan-100">Relic</span>
                                            <span className="font-pixel text-[7px] text-cyan-200 mt-1">{playerHasRelic ? 'READY' : 'GRANT'}</span>
                                        </button>
                                        <button
                                            onClick={triggerAetherBolt}
                                            className="group flex flex-col items-center justify-center mc-block-border p-2 transition-all bg-cyan-900/50 border-cyan-500 hover:bg-cyan-800/60"
                                            title="Fire Aether Bolt in your last movement direction"
                                        >
                                            <span className="font-pixel text-[7px] mt-1 text-center leading-tight text-cyan-100">Bolt</span>
                                            <span className="font-pixel text-[7px] text-white mt-1">CAST</span>
                                        </button>
                                        <button
                                            onClick={() => {
                                                if (manualGame) (manualGame as any).triggerSpiritBombForBot('PLAYER');
                                            }}
                                            className="group flex flex-col items-center justify-center mc-block-border p-2 transition-all bg-violet-900/50 border-violet-500 hover:bg-violet-800/60"
                                            title="Trigger Spirit Bomb"
                                        >
                                            <span className="font-pixel text-[7px] mt-1 text-center leading-tight text-violet-100">S-Bomb</span>
                                            <span className="font-pixel text-[7px] text-white mt-1">TEST</span>
                                        </button>
                                    </div>
                                    <button
                                        onClick={() => {
                                            const next = !includeAggressiveBot;
                                            setIncludeAggressiveBot(next);
                                            setManualGame(null);
                                            initManualControl({ includeAggressive: next });
                                        }}
                                        className={`w-full flex items-center justify-between px-2 py-1 mc-block-border transition-all ${includeAggressiveBot ? 'bg-mc-gold/20 border-mc-gold' : 'bg-mc-black/50 border-[#444]'}`}
                                    >
                                        <span>Aggressive Bot</span>
                                        <span className="text-white">{includeAggressiveBot ? 'ON' : 'OFF'}</span>
                                    </button>
                                    <div className="flex justify-between">
                                        <span>Movement</span>
                                        <span className="text-white">WASD</span>
                                    </div>
                                    <div className="flex justify-between">
                                        <span>Skills</span>
                                        <span className="text-white">Click Icons</span>
                                    </div>
                                    <div className="flex justify-between">
                                        <span>Direction</span>
                                        <span className="text-white">Last Move</span>
                                    </div>
                                    <p className="pt-2 text-center text-[8px] italic opacity-60">Skills fire in the direction of your last movement.</p>
                                </div>
                            </section>
                        )}
                    </div>

                    {/* RIGHT COLUMN: Renderer */}
                    <div className="xl:col-span-8 flex flex-col h-full">
                        <div className="bg-mc-black mc-block-border relative overflow-hidden shadow-mc-raised flex-1">
                            {mode === 'simulation' ? (
                                simResult ? (
                                    <DynamicArenaRenderer
                                        frames={simResult.frames}
                                        results={simResult.results}
                                        theme="end_stone"
                                        lavaEventActive={lavaEventActive}
                                        tntEventActive={tntEventActive}
                                    />
                                ) : (
                                    <div className="absolute inset-0 flex flex-col items-center justify-center text-mc-textMuted gap-4 bg-mc-stoneLight/5">
                                        <Swords className="w-20 h-20 opacity-10 animate-pulse" />
                                        <p className="font-pixel text-xs tracking-wider">Awaiting Simulation Deployment...</p>
                                    </div>
                                )
                            ) : (
                                <DynamicArenaRenderer
                                    frames={manualFrames}
                                    results={[]}
                                    theme="moss_block"
                                    live={true}
                                    fullscreenLiveControls={fullscreenAbilityControls}
                                    enableManualCamera={true}
                                    lavaEventActive={lavaEventActive}
                                    tntEventActive={tntEventActive}
                                />
                            )}

                            {/* HUD Overlays */}
                            <div className="absolute top-4 left-4 pointer-events-none space-y-2">
                                <div className="px-3 py-1 bg-mc-black/80 mc-block-border font-pixel text-[8px] text-mc-grass flex items-center gap-2">
                                    <span className="w-1.5 h-1.5 bg-mc-grass rounded-full shadow-[0_0_5px_#4ade80]" />
                                    {mode === 'simulation' ? 'SYSTEM_READY: LAB_01' : 'MANUAL_OVERRIDE: ACTIVE'}
                                </div>
                                {((mode === 'simulation' && simResult) || mode === 'manual') && (
                                    <div className="px-3 py-1 bg-mc-black/80 mc-block-border font-pixel text-[8px] text-mc-gold flex items-center gap-2">
                                        <span className="w-1.5 h-1.5 bg-mc-gold rounded-full animate-ping" />
                                        READING_BATTLE_STREAMS
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* DESCRIPTIONS GRID */}
                        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 overflow-y-auto max-h-[300px] pr-2 custom-scrollbar">
                            {['inferno', 'storm', 'fortify', 'shadow'].map(branch => {
                                const color = '#' + BRANCH_COLORS[branch as keyof typeof BRANCH_COLORS].toString(16).padStart(6, '0');
                                const branchSkills = SKILL_TREE.filter(s => s.branch === branch).sort((a, b) => a.tier - b.tier);
                                return (
                                    <div key={branch} className="bg-mc-stone mc-block-border flex flex-col shadow-mc-raised">
                                        <div className="p-2 border-b mc-block-border font-pixel text-[10px] uppercase text-center" style={{ color }}>
                                            {branch} Codex
                                        </div>
                                        <div className="p-3 space-y-4">
                                            {branchSkills.map(skill => (
                                                <div key={skill.id} className="relative pl-3">
                                                    <div className="absolute left-0 top-0 bottom-0 w-1" style={{ backgroundColor: color }} />
                                                    <div className="font-pixel text-[9px] text-white leading-none mb-1">{skill.name}</div>
                                                    <div className="text-[7px] text-mc-textMuted font-mono">ID: <span className="text-mc-gold">{skill.id}</span></div>
                                                    <div className="text-[7px] text-mc-textMuted uppercase opacity-70">Tier {skill.tier}</div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </div>

            <style jsx global>{`
                .custom-scrollbar::-webkit-scrollbar { width: 6px; }
                .custom-scrollbar::-webkit-scrollbar-track { background: #000; }
                .custom-scrollbar::-webkit-scrollbar-thumb { background: #333; border: 1px solid #444; }
                .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #444; }
            `}</style>
        </div>
    );
}
