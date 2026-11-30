import { useState } from 'react';

const TOPICS = [
  {
    id: 'workflow',
    label: 'Workflow',
    lines: [
      ['1. Business & city', 'Enter any storefront, clinic, or hybrid model.'],
      ['2. Editable plan', 'Adjust customer anchors and rent limits first.'],
      ['3. Multi-zone scan', 'Rank neighborhoods by demand and competition.'],
      ['4. Costs & PDF', 'Check leases, daily break-even, and export PDF.'],
    ],
  },
  {
    id: 'scoring',
    label: 'Scoring',
    lines: [
      ['Customer sources', 'Nearby offices, campuses, homes, and transit.'],
      ['Competitor density', 'Maps local rivals and sub-4.0★ service gaps.'],
      ['Google Maps links', 'Jump directly to any listed shop in one click.'],
      ['2×2 subdivision', 'Splits dense corridors when queries hit limits.'],
    ],
  },
  {
    id: 'costs',
    label: 'Rents & Costs',
    lines: [
      ['Lease or buy', 'Compare monthly leases and commercial purchase asks.'],
      ['Area basis', 'Keeps carpet and super built-up rates separate.'],
      ['Owner quotes', 'Override assumptions with your own broker quote.'],
      ['Break-even parity', 'Synced live across calculator, Q&A, and PDF.'],
    ],
  },
  {
    id: 'evidence',
    label: 'Evidence',
    lines: [
      ['Coverage labels', 'Flags low-data or capped areas as Limited evidence.'],
      ['Review themes', 'Quotes backed by real ratings and shop names.'],
      ['Visit checklist', 'Practical lease, power, and parking checks.'],
      ['Jaipur demo', 'Try the complete scan flow with zero credits.'],
    ],
  },
];

export default function LandingProductPages({
  theme = 'dark',
  onToggleTheme,
  onStartScanner,
  onExploreJaipurDemo,
  onNavigate,
  onScrollToHero,
}) {
  const [activeId, setActiveId] = useState('workflow');
  const active = TOPICS.find((t) => t.id === activeId) || TOPICS[0];

  return (
    <section className="bg-facet-ambient text-white border-t border-white/[0.08] px-4 sm:px-6 py-10">
      <div className="max-w-[1120px] mx-auto glass-slab rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {TOPICS.map((topic) => (
              <button
                key={topic.id}
                type="button"
                onClick={() => setActiveId(topic.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition cursor-pointer ${
                  activeId === topic.id
                    ? 'bg-[#e6e6eb] text-[#050507]'
                    : 'bg-white/[0.04] hover:bg-white/[0.09] text-[#a9aeb5] hover:text-white border border-white/[0.08]'
                }`}
              >
                {topic.label}
              </button>
            ))}
          </div>

          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              aria-pressed={theme === 'light'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.09] text-xs text-white/80 hover:text-white transition cursor-pointer"
            >
              <span className="material-symbols-outlined text-[14px]">
                {theme === 'light' ? 'dark_mode' : 'light_mode'}
              </span>
              <span>{theme === 'light' ? 'Dark' : 'Light'}</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {active.lines.map(([title, desc]) => (
            <div
              key={title}
              className="glass-subslab rounded-xl px-4 py-3 flex items-baseline justify-between gap-3"
            >
              <span className="text-xs font-semibold text-white shrink-0">{title}</span>
              <span className="text-xs text-[#a9aeb5] text-right">{desc}</span>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-4 text-xs">
          <button
            type="button"
            onClick={onScrollToHero}
            className="text-[#a9aeb5] hover:text-white cursor-pointer transition"
          >
            ↑ Back to top
          </button>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate?.('login')}
              className="px-3.5 py-1.5 rounded-full border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.09] text-white cursor-pointer transition"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={onExploreJaipurDemo}
              className="px-3.5 py-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/15 hover:bg-emerald-500/25 text-[#36d67e] font-medium cursor-pointer transition"
            >
              Jaipur Demo
            </button>
            <button
              type="button"
              onClick={onStartScanner}
              className="studio-pill px-4 py-1.5 text-xs font-medium cursor-pointer"
            >
              Open scanner
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
