import { useEffect, useState } from 'react';
import { estimateCost } from '@where-to-open/shared/estimate.js';
import { buildZoneFitSummary } from '@where-to-open/shared/qa.js';

const VERDICT_PILL = {
  go: {
    bg: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    label: '✓ GO',
  },
  maybe: {
    bg: 'bg-amber-50 text-amber-700 border-amber-200',
    label: '• MAYBE',
  },
  avoid: {
    bg: 'bg-rose-50 text-rose-700 border-rose-200',
    label: '✕ AVOID',
  },
};

const CONFIDENCE_BADGE = {
  high: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  medium: 'bg-amber-50 text-amber-800 border-amber-200',
  low: 'bg-orange-50 text-orange-800 border-orange-200',
  none: 'bg-slate-100 text-slate-600 border-slate-200',
};

function themeKeywords(theme) {
  return new Set(
    String(theme || '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4),
  );
}

function collectThemeEvidence(mergedTheme, insight, fieldName, reviewLookup) {
  const targetTokens = themeKeywords(mergedTheme);
  const evidence = [];
  const seen = new Set();

  for (const p of insight?.places || []) {
    for (const item of p[fieldName] || []) {
      const exact = item.theme.toLowerCase() === mergedTheme.toLowerCase();
      let overlap = false;
      if (!exact) {
        const itemTokens = themeKeywords(item.theme);
        for (const t of targetTokens) {
          if (itemTokens.has(t)) {
            overlap = true;
            break;
          }
        }
      }
      if (!exact && !overlap) continue;

      for (const rid of item.reviewIds || []) {
        const key = `${p.placeId}:${rid}`;
        if (seen.has(key)) continue;
        const rev = reviewLookup.get(key) || reviewLookup.get(rid);
        if (rev) {
          seen.add(key);
          evidence.push({ ...rev, placeName: p.name || '' });
        }
      }
    }
  }
  return evidence;
}

export default function ZoneDetailPanel({
  zone,
  plan,
  places,
  insight,
  cost,
  costDefaults,
  canDeepCheck,
  canSubdivide,
  isDeepChecking,
  isCostLoading,
  isSubdividing,
  onRunDeepCheck,
  onRunCosts,
  onSubdivideZone,
}) {
  const [expandedTheme, setExpandedTheme] = useState(null);
  const [showPlaces, setShowPlaces] = useState(false);
  const [showAllCostFields, setShowAllCostFields] = useState(false);
  const [showSources, setShowSources] = useState(false);
  const [showChecklist, setShowChecklist] = useState(false);
  const [checkedQuestions, setCheckedQuestions] = useState({});
  const [ownerRentByZone, setOwnerRentByZone] = useState({});

  const [costInputs, setCostInputs] = useState({
    monthlyRentPerSqft: costDefaults?.monthlyRentPerSqft ?? 110,
    areaSqft: costDefaults?.areaSqft ?? 600,
    depositMonths: costDefaults?.depositMonths ?? 3,
    fitout: costDefaults?.fitout ?? 500000,
    equipment: costDefaults?.equipment ?? 350000,
    openingStock: costDefaults?.openingStock ?? 80000,
    licences: costDefaults?.licences ?? 35000,
    workingCapitalMonths: costDefaults?.workingCapitalMonths ?? 3,
    staffMonthly: costDefaults?.staffMonthly ?? 75000,
    utilitiesMonthly: costDefaults?.utilitiesMonthly ?? 22000,
    avgTicket: costDefaults?.avgTicket ?? 320,
    marginPct: costDefaults?.marginPct ?? 65,
  });

  useEffect(() => {
    setExpandedTheme(null);
    setShowPlaces(false);
    setShowSources(false);
  }, [zone?.id]);

  useEffect(() => {
    if (!costDefaults) return;
    setCostInputs((prev) => ({
      ...prev,
      monthlyRentPerSqft: costDefaults.monthlyRentPerSqft ?? prev.monthlyRentPerSqft,
      areaSqft: costDefaults.areaSqft ?? prev.areaSqft,
      depositMonths: costDefaults.depositMonths ?? prev.depositMonths,
      fitout: costDefaults.fitout ?? prev.fitout,
      equipment: costDefaults.equipment ?? prev.equipment,
      openingStock: costDefaults.openingStock ?? prev.openingStock,
      licences: costDefaults.licences ?? prev.licences,
      workingCapitalMonths: costDefaults.workingCapitalMonths ?? prev.workingCapitalMonths,
      staffMonthly: costDefaults.staffMonthly ?? prev.staffMonthly,
      utilitiesMonthly: costDefaults.utilitiesMonthly ?? prev.utilitiesMonthly,
      avgTicket: costDefaults.avgTicket ?? prev.avgTicket,
      marginPct: costDefaults.marginPct ?? prev.marginPct,
    }));
  }, [costDefaults]);

  if (!zone) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 text-center text-xs text-slate-500">
        Click any zone circle on the map to inspect details.
      </div>
    );
  }

  const style = VERDICT_PILL[zone.verdict] || VERDICT_PILL.maybe;
  const zonePlaces = places
    .filter((p) => p.zoneId === zone.id)
    .sort((a, b) => (b.reviewCount || 0) - (a.reviewCount || 0));

  const reviewLookup = new Map();
  const priceMentions = [];
  for (const p of insight?.places || []) {
    for (const r of p.reviews || []) {
      reviewLookup.set(`${p.placeId}:${r.id}`, r);
      if (!reviewLookup.has(r.id)) reviewLookup.set(r.id, r);
    }
    for (const pm of p.priceMentions || []) {
      priceMentions.push({ ...pm, placeName: p.name || p.placeId });
    }
  }

  const complaintEntries = (insight?.topComplaints || [])
    .map((c) => ({
      ...c,
      evidence: collectThemeEvidence(c.theme, insight, 'complaints', reviewLookup),
    }))
    .filter((c) => c.evidence.length > 0);

  const strengthEntries = (insight?.topStrengths || [])
    .map((s) => ({
      ...s,
      evidence: collectThemeEvidence(s.theme, insight, 'strengths', reviewLookup),
    }))
    .filter((s) => s.evidence.length > 0);

  const lowRatedCount = Math.round((zone.lowRatedShare || 0) * (zone.competitorCount || 0));
  const totalAnchors = Object.values(zone.anchorCounts || {}).reduce(
    (sum, n) => sum + (Number(n) || 0),
    0,
  );
  const anchorNames = Object.keys(zone.anchorCounts || {})
    .map((k) => k.replace(/_/g, ' '))
    .join(' & ');

  const lookedUpRent = cost?.rent?.valuePerSqft ?? null;
  const activeOwnerRent = zone ? (ownerRentByZone[zone.id] ?? '') : '';
  const est = estimateCost({ ...costInputs, ownerRentPerSqft: activeOwnerRent }, lookedUpRent);
  const rentConfidence = cost?.rent?.confidence || 'none';
  const rentSources = cost?.rent?.sources || [];
  const fitSummary = buildZoneFitSummary(zone, places, insight);

  function setCostField(field, value) {
    if (field === 'ownerRentPerSqft') {
      setOwnerRentByZone((prev) => ({
        ...prev,
        [zone.id]: value === '' ? '' : Number(value),
      }));
      return;
    }
    setCostInputs((prev) => ({
      ...prev,
      [field]: value === '' ? '' : Number(value),
    }));
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 space-y-4">
      <div className="space-y-3 border-b border-slate-100 pb-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-lg font-bold text-slate-900 leading-tight">{zone.name}</h3>
          <span className="text-[11px] font-mono text-slate-400">{zone.id}</span>
        </div>

        <div className="flex items-center justify-between gap-3">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-sm font-bold ${style.bg}`}
          >
            {style.label}
          </span>
          <div className="text-right">
            <div className="text-[11px] text-slate-400 font-medium">Score</div>
            <div className="text-2xl font-extrabold text-slate-900 leading-none">
              {Math.round(zone.score)}
            </div>
          </div>
        </div>
      </div>

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-900">Why this zone ranks here</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
            Anchors = footfall proxy
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
            <div className="text-[10px] text-slate-500">Nearby Anchors</div>
            <div className="text-sm font-bold text-slate-900">{totalAnchors}</div>
            <div className="text-[10px] text-slate-500 truncate">{anchorNames || 'none'}</div>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
            <div className="text-[10px] text-slate-500">Competitors &amp; Gap</div>
            <div className="text-sm font-bold text-slate-900">
              {zone.competitorCount}{' '}
              <span className="text-xs font-normal text-slate-500">
                ({zone.avgRating || '—'}★)
              </span>
            </div>
            <div className="text-[10px] text-slate-500">{lowRatedCount} rated &lt;4.0★</div>
          </div>
        </div>

        <ul className="space-y-1.5 text-[11px] text-slate-600 pt-1">
          {(zone.reasons || []).map((reason, idx) => (
            <li key={idx} className="flex items-start gap-1.5">
              <span className="text-teal-700 mt-0.5">•</span>
              <span>{reason}</span>
            </li>
          ))}
        </ul>

        <div className="text-[11px] text-slate-500 pt-1 flex flex-wrap items-center gap-2">
          <span>
            Confidence: <strong className="text-slate-800 capitalize">{zone.confidence}</strong>
            {zone.capped ? ' (capped at 60/query)' : ''}
          </span>
          {zone.openLateGap && (
            <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200 font-medium">
              🌙 Late-night gap ({zone.openLateCount}/{zone.knownHoursCount} open ≥10:30 PM)
            </span>
          )}
        </div>

        {zone.capped && canSubdivide && (
          <button
            type="button"
            disabled={isSubdividing}
            onClick={() => onSubdivideZone(zone.id)}
            className="w-full mt-1 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-[11px] font-semibold py-1.5 px-3 transition cursor-pointer disabled:opacity-60"
          >
            {isSubdividing
              ? 'Subdividing into 4 sub-zones…'
              : 'Subdivide Capped Zone (2×2 Sub-Zones)'}
          </button>
        )}
      </section>

      {(fitSummary.topCategories.length > 0 || fitSummary.angles.length > 0) && (
        <section className="space-y-2 border-t border-slate-100 pt-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900">Best-Fit Format &amp; Mix</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200">
              Instant zone data
            </span>
          </div>
          {fitSummary.topCategories.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {fitSummary.topCategories.slice(0, 5).map((cat) => (
                <span
                  key={cat.category}
                  className="px-2 py-0.5 rounded-full text-[10.5px] bg-slate-100 text-slate-700 border border-slate-200"
                >
                  {cat.category} ({cat.count}
                  {cat.avgRating ? ` · ${cat.avgRating}★` : ''})
                </span>
              ))}
            </div>
          )}
          {fitSummary.angles.length > 0 && (
            <ul className="space-y-1 text-[11px] text-slate-600">
              {fitSummary.angles.map((angle, idx) => (
                <li key={idx} className="flex items-start gap-1.5">
                  <span className="text-teal-700 mt-0.5">→</span>
                  <span>{angle}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="space-y-2 border-t border-slate-100 pt-3">
        <div className="text-xs font-semibold text-slate-900">What competitors get wrong</div>
        {isDeepChecking ? (
          <div className="space-y-2 animate-pulse">
            <div className="h-6 bg-slate-100 rounded-lg" />
            <div className="h-14 bg-slate-100 rounded-lg" />
          </div>
        ) : insight ? (
          <div className="space-y-2.5">
            {complaintEntries.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {complaintEntries.map((c) => {
                  const active = expandedTheme === c.theme;
                  return (
                    <button
                      key={c.theme}
                      type="button"
                      onClick={() => setExpandedTheme(active ? null : c.theme)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition cursor-pointer ${
                        active
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'
                      }`}
                    >
                      {c.theme} ({c.evidence.length})
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">
                No evidence-backed complaint themes found among &lt;4.3★ competitors here.
              </p>
            )}

            {expandedTheme && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 space-y-1.5 text-[11px] text-slate-700">
                {(
                  complaintEntries.find((c) => c.theme === expandedTheme) ||
                  strengthEntries.find((s) => s.theme === expandedTheme)
                )?.evidence.map((ev, idx) => (
                  <div key={`${ev.id}-${idx}`}>
                    <span className="font-mono text-slate-400">
                      [{ev.placeName ? `${ev.placeName} · ` : ''}
                      {ev.id} · {ev.rating}★]
                    </span>{' '}
                    &ldquo;{ev.text}&rdquo;
                  </div>
                ))}
              </div>
            )}

            {strengthEntries.length > 0 && (
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-slate-600">What customers praise</div>
                <div className="flex flex-wrap gap-1.5">
                  {strengthEntries.map((s) => {
                    const active = expandedTheme === s.theme;
                    return (
                      <button
                        key={s.theme}
                        type="button"
                        onClick={() => setExpandedTheme(active ? null : s.theme)}
                        className={`px-2 py-0.5 rounded-full text-[11px] border cursor-pointer ${
                          active
                            ? 'bg-teal-700 text-white border-teal-700'
                            : 'bg-teal-50 text-teal-800 border-teal-200'
                        }`}
                      >
                        {s.theme} ({s.evidence.length})
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {priceMentions.length > 0 && (
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-slate-600">
                  Price mentions in reviews (indicative)
                </div>
                <ul className="text-[11px] text-slate-600 space-y-0.5">
                  {priceMentions.slice(0, 4).map((pm, idx) => (
                    <li key={idx}>
                      • &ldquo;{pm.text}&rdquo;{' '}
                      <span className="text-slate-400">({pm.placeName})</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {insight.positioning && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900">
                <span className="font-semibold">💡 Opportunity: </span>
                {insight.positioning}
              </div>
            )}
          </div>
        ) : canDeepCheck ? (
          <button
            type="button"
            onClick={onRunDeepCheck}
            className="w-full rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold py-2 px-3 transition cursor-pointer"
          >
            Analyze Competitor Reviews (Top 3 Zones)
          </button>
        ) : (
          <p className="text-[11px] text-slate-500 leading-relaxed">
            Deep check runs on the top 3 zones only.
          </p>
        )}
      </section>

      <section className="border-t border-slate-100 pt-3 space-y-2">
        <button
          type="button"
          onClick={() => setShowPlaces((s) => !s)}
          className="w-full flex items-center justify-between text-xs font-semibold text-slate-800 hover:text-teal-700 cursor-pointer"
        >
          <span>Competitors in zone ({zonePlaces.length})</span>
          <span className="text-teal-700">{showPlaces ? 'Hide' : 'Show list'}</span>
        </button>
        {showPlaces && (
          <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
            {zonePlaces.length === 0 ? (
              <p className="text-[11px] text-slate-400 italic">
                No individual place records loaded for this zone.
              </p>
            ) : (
              zonePlaces.map((p) => (
                <div
                  key={p.dataId || p.placeId || p.name}
                  className="rounded-lg border border-slate-200 p-2 text-[11px]"
                >
                  <div className="flex justify-between font-semibold text-slate-900 gap-1">
                    <span className="truncate">{p.name}</span>
                    <span className="shrink-0">
                      {p.rating ? `${p.rating}★` : '—'} ({p.reviewCount})
                    </span>
                  </div>
                  <div className="text-slate-500 truncate">{p.address}</div>
                </div>
              ))
            )}
          </div>
        )}
      </section>

      {/* Phase 6: Cost & Break-even Estimator */}
      <section className="border-t border-slate-100 pt-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-900">Cost Estimator</span>
          <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
            Assumptions (editable)
          </span>
        </div>

        {isCostLoading ? (
          <div className="space-y-2 animate-pulse">
            <div className="h-8 bg-slate-100 rounded-lg" />
            <div className="h-16 bg-slate-100 rounded-lg" />
          </div>
        ) : (
          <>
            {canDeepCheck && !cost && (
              <button
                type="button"
                onClick={onRunCosts}
                className="w-full rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold py-2 px-3 transition cursor-pointer"
              >
                Lookup Local Commercial Rent (Top 3)
              </button>
            )}

            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <label className="space-y-1">
                <span className="text-slate-600">
                  Rent ₹/sqft {lookedUpRent ? `(found ${lookedUpRent})` : '(override)'}
                </span>
                <input
                  type="number"
                  min="0"
                  placeholder={lookedUpRent ?? costInputs.monthlyRentPerSqft}
                  value={activeOwnerRent}
                  onChange={(e) => setCostField('ownerRentPerSqft', e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold text-slate-900"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">Area (sq ft)</span>
                <input
                  type="number"
                  min="0"
                  value={costInputs.areaSqft}
                  onChange={(e) => setCostField('areaSqft', e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold text-slate-900"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">Avg ticket (₹)</span>
                <input
                  type="number"
                  min="1"
                  value={costInputs.avgTicket}
                  onChange={(e) => setCostField('avgTicket', e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold text-slate-900"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">Margin (%)</span>
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={costInputs.marginPct}
                  onChange={(e) => setCostField('marginPct', e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold text-slate-900"
                />
              </label>
            </div>

            <button
              type="button"
              onClick={() => setShowAllCostFields((s) => !s)}
              className="text-[11px] font-medium text-teal-700 hover:underline cursor-pointer"
            >
              {showAllCostFields ? 'Hide setup & staff fields' : 'Edit setup, staff & deposit'}
            </button>

            {showAllCostFields && (
              <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-50 rounded-xl p-2.5 border border-slate-200">
                {[
                  ['staffMonthly', 'Staff / mo (₹)'],
                  ['utilitiesMonthly', 'Utilities / mo (₹)'],
                  ['depositMonths', 'Deposit (months)'],
                  ['workingCapitalMonths', 'Working cap (mo)'],
                  ['fitout', 'Fitout (₹)'],
                  ['equipment', 'Equipment (₹)'],
                  ['openingStock', 'Opening stock (₹)'],
                  ['licences', 'Licences (₹)'],
                ].map(([field, label]) => (
                  <label key={field} className="space-y-0.5">
                    <span className="text-slate-500">{label}</span>
                    <input
                      type="number"
                      min="0"
                      value={costInputs[field]}
                      onChange={(e) => setCostField(field, e.target.value)}
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                    />
                  </label>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                <div className="text-[10px] text-slate-500">Monthly fixed</div>
                <div className="text-sm font-bold text-slate-900">
                  ₹{est.monthlyFixed.toLocaleString('en-IN')}
                </div>
                <div className="text-[10px] text-slate-400">
                  Rent ₹{est.monthlyRent.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                <div className="text-[10px] text-slate-500">Upfront capital</div>
                <div className="text-sm font-bold text-slate-900">
                  ₹{est.upfront.toLocaleString('en-IN')}
                </div>
                <div className="text-[10px] text-slate-400">
                  Deposit ₹{est.deposit.toLocaleString('en-IN')}
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 space-y-1.5">
              <div className="text-xs font-bold text-emerald-950">
                Break-even: ~{est.breakEven.base} customers/day
              </div>
              <div className="flex items-center justify-between text-[11px] text-emerald-800">
                <span>Low: {est.breakEven.low}</span>
                <span>Base: {est.breakEven.base}</span>
                <span>High: {est.breakEven.high}</span>
              </div>
              <div className="text-[10px] text-emerald-700">
                Range varies rent &amp; avg ticket by ±20%.
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span
                  className={`px-2 py-0.5 rounded-full border font-medium ${
                    CONFIDENCE_BADGE[rentConfidence] || CONFIDENCE_BADGE.none
                  }`}
                >
                  Rent confidence: {rentConfidence}
                </span>
                {rentSources.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowSources((s) => !s)}
                    className="text-teal-700 font-medium hover:underline cursor-pointer"
                  >
                    {showSources ? 'Hide sources' : `Sources (${rentSources.length})`}
                  </button>
                )}
              </div>
              {cost?.rent?.note && (
                <p className="text-[10px] text-slate-500">{cost.rent.note}</p>
              )}

              {showSources && rentSources.length > 0 && (
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {rentSources.map((src, i) => (
                    <div
                      key={i}
                      className="rounded-lg border border-slate-200 p-2 text-[11px] space-y-0.5"
                    >
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold text-teal-700 hover:underline block truncate"
                      >
                        {src.title}
                      </a>
                      <div className="text-[10px] text-slate-400">{src.domain}</div>
                      <div className="text-slate-600 line-clamp-2">{src.snippet}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </section>

      {/* Phase 8: Landlord Question Checklist */}
      <section className="border-t border-slate-100 pt-3 space-y-2">
        <button
          type="button"
          onClick={() => setShowChecklist((s) => !s)}
          className="w-full flex items-center justify-between text-xs font-semibold text-slate-800 hover:text-teal-700 cursor-pointer"
        >
          <span>Landlord Question Checklist</span>
          <span className="text-teal-700">{showChecklist ? 'Hide' : 'Open (6)'}</span>
        </button>
        {showChecklist && (
          <div className="space-y-1.5 text-[11px] text-slate-700">
            {[
              `Is the quoted ${zone.name} rent on carpet area or super built-up area?`,
              'What is the security deposit, lock-in period, and annual escalation (%)?',
              `Does the shop have commercial electricity load & NOC suitable for a ${plan?.businessType || 'retail'} outlet?`,
              zone.openLateGap
                ? 'Are there society/building curfew restrictions after 10:30 PM (to capture the late-night gap)?'
                : 'Are customer 2-wheeler / car parking spots available during peak hours?',
              'Is exterior signage / facade branding allowed without extra society fees?',
              'Who covers plumbing, waterproofing, and structural repairs before handover?',
            ].map((qText, idx) => {
              const key = `${zone.id}-${idx}`;
              return (
                <label
                  key={key}
                  className="flex items-start gap-2 rounded-lg border border-slate-200 p-2 cursor-pointer hover:bg-slate-50"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(checkedQuestions[key])}
                    onChange={(e) =>
                      setCheckedQuestions((prev) => ({
                        ...prev,
                        [key]: e.target.checked,
                      }))
                    }
                    className="mt-0.5 accent-teal-700"
                  />
                  <span className={checkedQuestions[key] ? 'line-through text-slate-400' : ''}>
                    {qText}
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
