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

  return (
    <div className="max-w-5xl mx-auto bg-white rounded-2xl border border-slate-200/80 shadow-sm p-7 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-xl font-bold text-slate-900">
              Search Plan: <span className="capitalize">{plan.businessType}</span> in{' '}
              {plan.city}
            </h2>
            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
              {plan.source === 'llm' ? 'LLM suggested (editable)' : 'Default template (editable)'}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Customize competitor Google Maps queries, demand anchors, and grid size before scanning.
          </p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="text-xs font-medium text-slate-600 hover:text-slate-900 px-3 py-1.5 rounded-lg border border-slate-200 cursor-pointer"
        >
          ← Change search
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-800">
              Competitor queries (Google Maps)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Each phrase scans every zone up to 3 pages (60 places max per query).
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {plan.competitorQueries.map((q) => (
              <span
                key={q}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-teal-50 border border-teal-200 text-teal-900 text-sm font-medium"
              >
                {q}
                {plan.competitorQueries.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeQuery(q)}
                    aria-label={`Remove ${q}`}
                    className="text-teal-500 hover:text-rose-600 font-bold cursor-pointer"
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
              className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 cursor-pointer"
            >
              Add
            </button>
          </form>

          <div className="pt-2 space-y-2">
            <label className="block text-sm font-semibold text-slate-800">
              Zone grid resolution
            </label>
            <div className="flex gap-2">
              {[2, 3, 4].map((size) => (
                <button
                  key={size}
                  type="button"
                  onClick={() => onChange({ ...plan, gridSize: size })}
                  className={`px-3.5 py-2 rounded-xl text-xs border font-semibold transition cursor-pointer ${
                    plan.gridSize === size
                      ? 'bg-teal-700 border-teal-700 text-white shadow-xs'
                      : 'bg-white border-slate-200 text-slate-700 hover:border-teal-300'
                  }`}
                >
                  {size}×{size} ({size * size} zones)
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-800">Demand anchors</h3>
              <span className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                Footfall proxy
              </span>
            </div>
            <button
              type="button"
              onClick={addAnchor}
              className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
            >
              + Add anchor
            </button>
          </div>
          <div className="space-y-3">
            {plan.anchors.map((anchor, idx) => (
              <div
                key={`${idx}-${anchor.label}`}
                className="rounded-xl border border-slate-200 p-3.5 space-y-2.5 bg-slate-50/70"
              >
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={anchor.label}
                    onChange={(e) => updateAnchor(idx, { label: e.target.value })}
                    placeholder="Label"
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                  />
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={anchor.query}
                      onChange={(e) => updateAnchor(idx, { query: e.target.value })}
                      placeholder="Maps search query"
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                    />
                    {plan.anchors.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeAnchor(idx)}
                        className="text-xs text-slate-400 hover:text-rose-600 px-1.5 cursor-pointer"
                      >
                        ×
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs font-medium text-slate-600 w-24">
                    Weight: {Math.round((Number(anchor.weight) || 0) * 100)}%
                  </span>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={anchor.weight}
                    onChange={(e) => updateAnchor(idx, { weight: Number(e.target.value) })}
                    className="flex-1 accent-teal-700"
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="border-t border-slate-100 pt-4 space-y-2.5">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-slate-800">Starting Cost Assumptions</h3>
          <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
            Assumption (editable)
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            ['monthlyRentPerSqft', 'Rent / sq ft (₹/mo)'],
            ['areaSqft', 'Area (sq ft)'],
            ['avgTicket', 'Avg ticket (₹)'],
            ['marginPct', 'Gross margin (%)'],
          ].map(([field, label]) => (
            <label key={field} className="block text-xs text-slate-600 space-y-1">
              <span>{label}</span>
              <input
                type="number"
                value={plan.costDefaults?.[field] ?? 0}
                onChange={(e) => updateCost(field, e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
              />
            </label>
          ))}
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-end gap-3 pt-4 border-t border-slate-100">
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={onPreviewContracts}
            className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-sm font-medium hover:bg-slate-50 cursor-pointer"
          >
            Preview Demo Results (0 cr)
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onStartScan}
            className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold shadow-sm cursor-pointer"
          >
            {isSubmitting ? 'Starting scan…' : 'Start Zone Scan →'}
          </button>
        </div>
      </div>
    </div>
  );
}
