import { useState } from 'react';

export default function PlanEditor({
  plan,
  onChange,
  onBack,
  onStartScan,
  onPreviewContracts,
  isSubmitting,
}) {
  const [newQuery, setNewQuery] = useState('');

  function addQuery(e) {
    e.preventDefault();
    const q = newQuery.trim();
    if (!q || plan.competitorQueries.includes(q)) return;
    onChange({ ...plan, competitorQueries: [...plan.competitorQueries, q] });
    setNewQuery('');
  }

  function removeQuery(q) {
    if (plan.competitorQueries.length <= 1) return;
    onChange({
      ...plan,
      competitorQueries: plan.competitorQueries.filter((item) => item !== q),
    });
  }

  function updateAnchor(idx, patch) {
    const next = plan.anchors.map((a, i) => (i === idx ? { ...a, ...patch } : a));
    onChange({ ...plan, anchors: next });
  }

  function addAnchor() {
    onChange({
      ...plan,
      anchors: [
        ...plan.anchors,
        { label: `anchor_${plan.anchors.length + 1}`, query: 'metro station', weight: 0.3 },
      ],
    });
  }

  function removeAnchor(idx) {
    if (plan.anchors.length <= 1) return;
    onChange({ ...plan, anchors: plan.anchors.filter((_, i) => i !== idx) });
  }

  function updateCost(key, val) {
    onChange({
      ...plan,
      costDefaults: { ...plan.costDefaults, [key]: Number(val) || 0 },
    });
  }

  const gridSize = plan.gridSize || 3;

  return (
    <div className="max-w-6xl mx-auto space-y-6 pt-1">
      {/* Top Telemetry Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-gray-400 border border-white/[0.06] bg-[#11131a]/75 backdrop-blur-md rounded-xl px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-[#00f090]" />
          </span>
          <span className="text-gray-200 font-medium">Pipeline Initialized:</span>
          <span className="text-gray-400">Google Maps + Anchor GeoMatrix</span>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <span>
            Target: <strong className="text-gray-100">{plan.city}</strong>
          </span>
          <span className="text-white/20">•</span>
          <span>
            Resolution:{' '}
            <strong className="text-[#00f090]">
              {gridSize}×{gridSize} Grid ({gridSize * gridSize} Zones)
            </strong>
          </span>
        </div>
      </div>

      {/* Main Configuration Card */}
      <section className="bg-[#11131a]/90 border border-white/[0.09] rounded-2xl shadow-2xl relative overflow-hidden backdrop-blur-2xl p-6 sm:p-8 md:p-10 space-y-8">
        <div className="absolute -top-24 -left-24 w-80 h-80 bg-[#00f090]/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute top-1/2 -right-24 w-96 h-96 bg-violet-600/10 rounded-full blur-3xl pointer-events-none" />

        {/* Title Header */}
        <div className="relative z-10 flex flex-col md:flex-row md:items-start justify-between gap-4 pb-6 border-b border-white/[0.08]">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                Search Plan: <span className="capitalize">{plan.businessType}</span> in{' '}
                {plan.city}
              </h2>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-amber-500/15 border border-amber-500/30 text-amber-300">
                {plan.source === 'llm' ? 'LLM suggested (editable)' : 'Default template (editable)'}
              </span>
            </div>
            <p className="text-sm text-gray-400">
              Customize competitor Google Maps queries, demand anchors, and grid size before scanning.
            </p>
          </div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center self-start text-xs font-medium px-3.5 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white transition cursor-pointer"
          >
            ← Change search
          </button>
        </div>

        {/* Two-Column Grid */}
        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Left: Competitor Queries + Grid Resolution */}
          <div className="lg:col-span-6 space-y-7">
            <div className="space-y-3">
              <div>
                <h3 className="text-base font-semibold text-white">
                  Competitor queries (Google Maps)
                </h3>
                <p className="text-xs text-gray-400 mt-0.5">
                  Each phrase scans every zone up to 3 pages (60 places max per query).
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {plan.competitorQueries.map((q) => (
                  <span
                    key={q}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-emerald-950/45 border border-[#00f090]/40 text-[#00f090]"
                  >
                    <span>{q}</span>
                    {plan.competitorQueries.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeQuery(q)}
                        aria-label={`Remove ${q}`}
                        className="text-[#00f090] hover:text-white ml-0.5 cursor-pointer font-bold"
                      >
                        ×
                      </button>
                    )}
                  </span>
                ))}
              </div>
              <form onSubmit={addQuery} className="flex gap-2">
                <input
                  type="text"
                  value={newQuery}
                  onChange={(e) => setNewQuery(e.target.value)}
                  placeholder="Add competitor phrase (e.g. coffee shop)"
                  className="flex-1 bg-[#161a24] text-gray-100 placeholder-gray-500 text-sm rounded-xl border border-white/10 px-3.5 py-2.5 focus:border-[#00f090] focus:ring-1 focus:ring-[#00f090] outline-none transition"
                />
                <button
                  type="submit"
                  className="bg-[#0e1118] hover:bg-[#1a202d] text-white border border-white/20 font-semibold text-xs px-5 py-2.5 rounded-xl transition cursor-pointer"
                >
                  Add
                </button>
              </form>
            </div>

            <div className="space-y-3">
              <label className="block text-base font-semibold text-white">
                Zone grid resolution
              </label>
              <div className="flex flex-wrap gap-2.5">
                {[2, 3, 4].map((size) => {
                  const active = gridSize === size;
                  return (
                    <button
                      key={size}
                      type="button"
                      onClick={() => onChange({ ...plan, gridSize: size })}
                      className={`px-4 py-2 rounded-xl text-xs transition cursor-pointer ${
                        active
                          ? 'font-semibold text-white bg-gradient-to-r from-emerald-950 to-[#063321] border border-[#00f090] shadow-[0_0_12px_rgba(0,240,144,0.22)]'
                          : 'font-medium text-gray-300 bg-white/5 border border-white/10 hover:border-white/25 hover:text-white'
                      }`}
                    >
                      {size}×{size} ({size * size} zones)
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right: Demand Anchors */}
          <div className="lg:col-span-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <h3 className="text-base font-semibold text-white">Demand anchors</h3>
                <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-amber-500/10 border border-amber-500/25 text-amber-300">
                  Footfall proxy
                </span>
              </div>
              <button
                type="button"
                onClick={addAnchor}
                className="text-xs font-semibold text-[#00f090] hover:text-emerald-300 transition cursor-pointer"
              >
                + Add anchor
              </button>
            </div>

            <div className="space-y-3">
              {plan.anchors.map((anchor, idx) => {
                const pct = Math.round((Number(anchor.weight) || 0) * 100);
                return (
                  <div
                    key={`${idx}-${anchor.label}`}
                    className="p-4 rounded-xl bg-[#141720]/85 border border-white/[0.08] space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={anchor.label}
                        onChange={(e) => updateAnchor(idx, { label: e.target.value })}
                        placeholder="Label"
                        className="bg-[#1b1f2b] text-gray-100 text-xs font-medium px-3.5 py-2 rounded-lg border border-white/10 focus:border-[#00f090] outline-none"
                      />
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={anchor.query}
                          onChange={(e) => updateAnchor(idx, { query: e.target.value })}
                          placeholder="Maps search query"
                          className="flex-1 bg-[#1b1f2b] text-gray-100 text-xs px-3.5 py-2 rounded-lg border border-white/10 focus:border-[#00f090] outline-none"
                        />
                        {plan.anchors.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeAnchor(idx)}
                            className="text-xs text-gray-400 hover:text-rose-400 px-2 cursor-pointer"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-gray-300 font-medium">
                          Weight: <strong className="text-white">{pct}%</strong>
                        </span>
                        <span className="text-[11px] text-gray-400">
                          {pct >= 50 ? 'High Influence' : 'Moderate Influence'}
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={anchor.weight}
                        onChange={(e) => updateAnchor(idx, { weight: Number(e.target.value) })}
                        className="w-full neon-slider"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Starting Cost Assumptions */}
        <div className="relative z-10 pt-6 border-t border-white/[0.08] space-y-4">
          <div className="flex items-center gap-2.5">
            <h3 className="text-base font-semibold text-white">Starting Cost Assumptions</h3>
            <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-amber-500/10 border border-amber-500/25 text-amber-300">
              Assumption (editable)
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              ['monthlyRentPerSqft', 'Rent / sq ft (₹/mo)'],
              ['areaSqft', 'Area (sq ft)'],
              ['avgTicket', 'Avg ticket (₹)'],
              ['marginPct', 'Gross margin (%)'],
            ].map(([field, label]) => (
              <label
                key={field}
                className="bg-[#141822] p-3.5 rounded-xl border border-white/10 hover:border-white/20 transition block space-y-1.5"
              >
                <span className="block text-xs font-medium text-gray-400">{label}</span>
                <input
                  type="number"
                  value={plan.costDefaults?.[field] ?? 0}
                  onChange={(e) => updateCost(field, e.target.value)}
                  className="w-full bg-[#1b202e] text-white font-semibold text-sm rounded-lg border border-white/10 px-3 py-2 focus:border-[#00f090] outline-none"
                />
              </label>
            ))}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="relative z-10 pt-6 border-t border-white/[0.08] flex flex-col-reverse sm:flex-row items-center justify-end gap-3.5">
          <button
            type="button"
            onClick={onPreviewContracts}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-white font-medium text-sm transition cursor-pointer"
          >
            Preview Demo Results (0 cr)
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onStartScan}
            className="w-full sm:w-auto px-7 py-2.5 rounded-xl bg-gradient-to-r from-[#00c978] to-[#00f090] text-black font-bold text-sm tracking-tight hover:brightness-110 disabled:opacity-50 transition shadow-[0_0_25px_-4px_rgba(0,240,144,0.4)] inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>{isSubmitting ? 'Starting scan…' : 'Start Zone Scan'}</span>
            <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
          </button>
        </div>
      </section>

      {/* Bottom 3 Info Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-gray-400">
        <div className="p-4 rounded-xl bg-[#0e1017]/80 border border-white/[0.06] flex items-start gap-3">
          <div className="p-2 rounded-lg bg-emerald-500/10 text-[#00f090] shrink-0">
            <span className="material-symbols-outlined text-[18px]">check_circle</span>
          </div>
          <div>
            <strong className="text-gray-200 block text-sm mb-0.5">Zone Aggregation</strong>
            {plan.city} grid is sliced into {gridSize * gridSize} sectors with coordinate-matched
            deduplication.
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#0e1017]/80 border border-white/[0.06] flex items-start gap-3">
          <div className="p-2 rounded-lg bg-violet-500/10 text-violet-400 shrink-0">
            <span className="material-symbols-outlined text-[18px]">bolt</span>
          </div>
          <div>
            <strong className="text-gray-200 block text-sm mb-0.5">Review Gaps</strong>
            Identifies underserved sectors where &lt;4.0★ ratings dominate competitor clusters.
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#0e1017]/80 border border-white/[0.06] flex items-start gap-3">
          <div className="p-2 rounded-lg bg-amber-500/10 text-amber-400 shrink-0">
            <span className="material-symbols-outlined text-[18px]">payments</span>
          </div>
          <div>
            <strong className="text-gray-200 block text-sm mb-0.5">Break-Even Projection</strong>
            Editable operational rent &amp; gross margins compute daily customer payback thresholds.
          </div>
        </div>
      </div>
    </div>
  );
}
