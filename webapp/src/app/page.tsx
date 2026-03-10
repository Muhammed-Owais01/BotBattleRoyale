'use client';

import Link from 'next/link';
import { useAuth } from '@/components/AuthProvider';
import { Swords, Code2, Monitor, Trophy, Layers, Grid3x3 } from 'lucide-react';

const features = [
  {
    icon: Code2,
    title: 'Code Your Bot',
    desc: 'Write JavaScript bots with full access to the game state. Your strategy, your rules.',
    iconColor: 'text-sw-cyan',
  },
  {
    icon: Swords,
    title: 'Battle Arena',
    desc: 'Bots fight in a shrinking arena with obstacles, items, and pulse waves.',
    iconColor: 'text-sw-gold',
  },
  {
    icon: Monitor,
    title: 'Real-time Rendering',
    desc: 'Watch battles with smooth WebGL rendering, particle effects, and pixel art.',
    iconColor: 'text-sw-purple',
  },
  {
    icon: Trophy,
    title: 'Compete & Climb',
    desc: 'Submit your bot and climb the leaderboard in automated competitions.',
    iconColor: 'text-sw-gold',
  },
  {
    icon: Layers,
    title: 'Rich Mechanics',
    desc: 'Push enemies into pits, ride ramps, collect power-ups, survive the pulse.',
    iconColor: 'text-sw-pink',
  },
  {
    icon: Grid3x3,
    title: 'Pixel Art Style',
    desc: 'Each bot gets a unique pixel art character generated from its identity.',
    iconColor: 'text-sw-green',
  },
];

export default function LandingPage() {
  const { user } = useAuth();

  return (
    <div className="relative min-h-[calc(100vh-64px)] overflow-hidden">
      {/* Hero */}
      <section className="relative flex flex-col items-center justify-center text-center px-4 pt-32 pb-24 z-10">
        <div className="animate-slide-up">
          <div className="flex items-center justify-center gap-4 mb-8">
            <Swords className="w-10 h-10 text-sw-cyan animate-float" />
          </div>

          <h1 className="font-pixel text-5xl text-sw-cyan sw-title-cyan leading-loose tracking-wide mb-6">
            BOT BATTLE<br />ROYALE
          </h1>

          <p className="font-mono text-sw-textPrimary text-lg max-w-3xl mx-auto mb-12 leading-relaxed">
            Architect the ultimate survival strategy. Code your JavaScript bot,
            deploy it into a deadly arena, and dominate the digital battlefield.
          </p>

          <div className="flex flex-wrap justify-center gap-6">
            {user ? (
              <Link href="/playground" className="sw-btn sw-btn-gold text-base px-10 py-5">
                Enter Arena
              </Link>
            ) : (
              <>
                <Link href="/register" className="sw-btn sw-btn-gold text-base px-10 py-5">
                  Start Coding
                </Link>
                <Link href="/login" className="sw-btn text-base px-10 py-5">
                  Login
                </Link>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Stats/Social Proof */}
      <section className="max-w-4xl mx-auto px-4 py-12 relative z-10 mb-20">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-8 text-center">
          {[
            ['10k+', 'Battles Fought'],
            ['500+', 'Bot Strategies'],
            ['24/7', 'Arena Uptime'],
            ['Free', 'To Play'],
          ].map(([val, label]) => (
            <div key={label} className="sw-card px-4 py-2 shadow-sw-raised">
              <span className="block font-pixel text-xs text-sw-cyan mb-1">{val}</span>
              <span className="font-pixel text-xs text-sw-textMuted">{label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Features Grid */}
      <section className="max-w-7xl mx-auto px-4 pb-32 relative z-10">
        <div className="text-center mb-20">
          <h2 className="font-pixel text-2xl text-sw-purple sw-title-purple">
            Forge Your Legacy
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {features.map((f, i) => (
            <div
              key={f.title}
              className="sw-card p-5 hover:shadow-sw-glow hover:-translate-y-1 transition-all duration-150 animate-slide-up"
              style={{ animationDelay: `${i * 100}ms` }}
            >
              <div className={`bg-sw-deep border border-sw-border p-2 w-fit mb-6 ${f.iconColor}`}>
                <f.icon className="w-8 h-8" />
              </div>
              <h3 className="font-pixel text-xs text-sw-cyan mb-3">
                {f.title}
              </h3>
              <p className="font-mono text-sw-textMuted text-base">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Final CTA */}
      <section className="relative py-32 px-4 overflow-hidden border-t border-b border-sw-border bg-sw-base/80"
        style={{
          backgroundImage:
            'linear-gradient(rgba(0,229,255,0.03) 1px, transparent 1px), linear-gradient(90deg, rgba(0,229,255,0.03) 1px, transparent 1px)',
          backgroundSize: '32px 32px',
        }}
      >
        <div className="max-w-4xl mx-auto text-center relative z-10">
          <h2 className="font-pixel text-3xl text-sw-red sw-title-red mb-8">
            THE ARENA AWAITS
          </h2>
          <p className="font-mono text-sw-textMuted mb-12 text-xl max-w-2xl mx-auto">
            Will your code stand the test of time? Join the competition today and prove your strategy.
          </p>
          <Link
            href={user ? '/playground' : '/register'}
            className="sw-btn sw-btn-gold text-base px-12 py-5"
          >
            {user ? 'Go to Playground' : 'Forge Your Destiny'}
          </Link>
        </div>
      </section>
    </div>
  );
}
