'use client';

import Link from 'next/link';
import { ArrowLeft, BookOpen } from 'lucide-react';
import { ROUND_DOCS } from '@/lib/round-docs';
import { useCompetitionStatus } from '@/components/CompetitionStatusProvider';

export default function RulesPage() {
  const { status } = useCompetitionStatus();
  const activeRound = status?.round_number ?? 0;
  const roundDoc = activeRound >= 1 && activeRound <= 3 ? ROUND_DOCS[activeRound] : null;

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-10 font-mono">
      <div className="bg-mc-cobble mc-block-border overflow-hidden">
        <div className="bg-mc-black px-5 py-4 border-b-2 border-mc-gold flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="flex items-center gap-2 font-pixel text-xs text-mc-gold">
              <BookOpen className="w-4 h-4" />
              RULEBOOK
            </div>
            <h1 className="font-pixel text-xl md:text-2xl text-mc-textPrimary mt-2">
              {roundDoc ? `${roundDoc.title} Guide` : 'No Active Round Guide'}
            </h1>
          </div>
          <Link href="/playground" className="mc-btn mc-btn-gold !text-xs inline-flex items-center self-start md:self-auto">
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back to Playground
          </Link>
        </div>

        {!roundDoc ? (
          <div className="px-5 py-6 bg-mc-stone/90">
            <p className="text-base md:text-lg leading-8 text-mc-textPrimary max-w-4xl">
              There is no active tournament round right now, so a specific round guide is not available.
            </p>
            <p className="text-sm md:text-base leading-7 text-mc-textMuted mt-3 max-w-4xl">
              Once a round starts, this page will automatically show only that active round guide.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-[1.25fr_0.75fr] gap-0">
            <div className="p-5 bg-mc-stone/90 space-y-6">
              <div>
                <h2 className="font-pixel text-sm text-mc-gold mb-2">Overview</h2>
                <p className="text-base md:text-lg leading-8 text-mc-textPrimary max-w-4xl">
                  {roundDoc.description}
                </p>
              </div>

              <div>
                <h2 className="font-pixel text-sm text-mc-gold mb-3">Key Features</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {roundDoc.keyFeatures.map((feature) => (
                    <div key={feature} className="bg-mc-black/40 mc-block-border-inset px-4 py-3">
                      <p className="text-sm md:text-base leading-7 text-mc-textPrimary">{feature}</p>
                    </div>
                  ))}
                </div>
              </div>

              {roundDoc.mechanics && (
                <div>
                  <h2 className="font-pixel text-sm text-mc-gold mb-3">Engine Mechanics</h2>
                  <div className="space-y-3">
                    {roundDoc.mechanics.map((mechanic) => (
                      <p key={mechanic} className="bg-mc-black/40 mc-block-border-inset px-4 py-3 text-sm md:text-base leading-7 text-mc-textMuted">
                        {mechanic}
                      </p>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="p-5 bg-mc-black/90 space-y-4 border-t-2 xl:border-t-0 xl:border-l-2 border-mc-border">
              <div className="font-pixel text-[10px] text-mc-grass bg-mc-stone mc-block-border px-2 py-1 inline-block">
                ROUND {roundDoc.round}
              </div>
              <div>
                <h2 className="font-pixel text-sm text-mc-gold mb-2">Live Event</h2>
                <p className="text-base md:text-lg leading-8 text-mc-textPrimary">
                  {roundDoc.liveEvent.description}
                </p>
              </div>
              <div className="bg-mc-stone mc-block-border px-4 py-4">
                <div className="font-pixel text-[10px] text-mc-textMuted mb-2">Strategy</div>
                <p className="text-sm md:text-base leading-7 text-mc-textPrimary">{roundDoc.liveEvent.strategy}</p>
              </div>
              <div>
                <h2 className="font-pixel text-sm text-mc-gold mb-3">Enemies</h2>
                <div className="space-y-3">
                  {roundDoc.enemies.map((enemy) => (
                    <div key={enemy.type} className="bg-mc-black/40 mc-block-border-inset px-4 py-3">
                      <div className="font-pixel text-[10px] text-mc-grass mb-2">{enemy.type}</div>
                      <p className="text-sm md:text-base leading-7 text-mc-textPrimary">{enemy.description}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
