import { useEffect, useState } from 'react';
import { estimateCost } from '@where-to-open/shared/estimate.js';
import { buildZoneFitSummary } from '@where-to-open/shared/qa.js';

const VERDICT_PILL = {
  go: {
    bg: 'bg-[#00f090] text-[#00210f] border-[#00f090] shadow-[0_0_12px_rgba(0,240,144,0.35)]',
    label: '✓ GO',
  },
  maybe: {
    bg: 'bg-amber-400/20 text-amber-300 border-amber-400/40',
    label: '• MAYBE',
  },
  avoid: {
    bg: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
    label: '✕ AVOID',
  },
};

const CONFIDENCE_BADGE = {
  high: 'bg-emerald-500/15 text-[#00f090] border-emerald-500/30',
  medium: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  low: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
  none: 'bg-white/[0.06] text-gray-300 border-white/[0.12]',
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
      <div className="bg-[#11131a]/85 rounded-2xl border border-white/[0.09] p-5 text-center text-xs text-gray-400">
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
    <div className="bg-[#11131a]/88 backdrop-blur-xl rounded-2xl border border-white/[0.09] shadow-xl p-5 space-y-4">
      <div className="space-y-3 border-b border-white/[0.08] pb-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold">
              Zone Intelligence Dossier
            </div>
            <h3 className="text-lg font-bold text-white leading-tight mt-0.5">{zone.name}</h3>
          </div>
          <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-white/[0.08] text-[#00f090]">
            {zone.id}
          </span>
        </div>

        <div className="flex items-center justify-between gap-3 bg-[#0a0c11] rounded-xl p-2.5 border border-white/[0.06]">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-bold ${style.bg}`}
          >
            {style.label}
          </span>
          <div className="text-right">
            <div className="text-[10px] text-gray-400 font-medium">Score</div>
            <div className="text-2xl font-extrabold text-white font-mono leading-none">
              {Math.round(zone.score)}
            </div>
          </div>
        </div>
      </div>

      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-white">Why this zone ranks here</span>
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/25">
            Anchors = proxy
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-xl bg-[#0a0c11] border border-white/[0.07] p-2.5">
            <div className="text-[10px] text-gray-400">Nearby Anchors</div>
            <div className="text-sm font-bold text-white font-mono">{totalAnchors}</div>
            <div className="text-[10px] text-[#00f090] truncate">{anchorNames || 'none'}</div>
          </div>
          <div className="rounded-xl bg-[#0a0c11] border border-white/[0.07] p-2.5">
            <div className="text-[10px] text-gray-400">Competitors &amp; Gap</div>
            <div className="text-sm font-bold text-white font-mono">
              {zone.competitorCount}{' '}
              <span className="text-xs font-normal text-gray-400">
                ({zone.avgRating || '—'}★)
              </span>
            </div>
            <div className="text-[10px] text-amber-300">{lowRatedCount} rated &lt;4.0★</div>
          </div>
        </div>

        <ul className="space-y-1.5 text-[11px] text-gray-300 pt-1">
          {(zone.reasons || []).map((reason, idx) => (
            <li key={idx} className="flex items-start gap-1.5">
              <span className="text-[#00f090] mt-0.5">•</span>
              <span>{reason}</span>
            </li>
          ))}
        </ul>

        <div className="text-[11px] text-gray-400 pt-1 flex flex-wrap items-center gap-2">
          <span>
            Confidence: <strong className="text-white capitalize">{zone.confidence}</strong>
            {zone.capped ? ' (capped at 60/query)' : ''}
          </span>
          {zone.openLateGap && (
            <span className="px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-200 border border-violet-500/30 font-medium">
              🌙 Late-night gap ({zone.openLateCount}/{zone.knownHoursCount} open ≥10:30 PM)
            </span>
          )}
        </div>

        {zone.capped && canSubdivide && (
          <button
            type="button"
            disabled={isSubdividing}
            onClick={() => onSubdivideZone(zone.id)}
            className="w-full mt-1 rounded-xl border border-amber-500/35 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 text-[11px] font-semibold py-2 px-3 transition cursor-pointer disabled:opacity-60"
          >
            {isSubdividing
              ? 'Subdividing into 4 sub-zones…'
              : 'Subdivide Capped Zone (2×2 Sub-Zones)'}
          </button>
        )}
      </section>

      {(fitSummary.topCategories.length > 0 || fitSummary.angles.length > 0) && (
        <section className="space-y-2 border-t border-white/[0.08] pt-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white">Best-Fit Format &amp; Mix</span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-[#00f090] border border-emerald-500/30">
              Instant zone data
            </span>
          </div>
          {fitSummary.topCategories.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {fitSummary.topCategories.slice(0, 5).map((cat) => (
                <span
                  key={cat.category}
                  className="px-2 py-0.5 rounded-full text-[10.5px] bg-white/[0.06] text-gray-200 border border-white/[0.1]"
                >
                  {cat.category} ({cat.count}
                  {cat.avgRating ? ` · ${cat.avgRating}★` : ''})
                </span>
              ))}
            </div>
          )}
          {fitSummary.angles.length > 0 && (
            <ul className="space-y-1 text-[11px] text-gray-300">
              {fitSummary.angles.map((angle, idx) => (
                <li key={idx} className="flex items-start gap-1.5">
                  <span className="text-[#00f090] mt-0.5">→</span>
                  <span>{angle}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="space-y-2 border-t border-white/[0.08] pt-3">
        <div className="text-xs font-semibold text-white">What competitors get wrong</div>
        {isDeepChecking ? (
          <div className="space-y-2 animate-pulse">
            <div className="h-6 bg-white/10 rounded-lg" />
            <div className="h-14 bg-white/10 rounded-lg" />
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
                          ? 'bg-rose-500 text-white border-rose-500'
                          : 'bg-rose-500/15 text-rose-200 border-rose-500/30 hover:bg-rose-500/25'
                      }`}
                    >
                      {c.theme} ({c.evidence.length})
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-[11px] text-gray-400">
                No evidence-backed complaint themes found among &lt;4.3★ competitors here.
              </p>
            )}

            {expandedTheme && (
              <div className="rounded-xl bg-[#080a0f] border border-white/[0.1] p-2.5 space-y-1.5 text-[11px] text-gray-200">
                {(
                  complaintEntries.find((c) => c.theme === expandedTheme) ||
                  strengthEntries.find((s) => s.theme === expandedTheme)
                )?.evidence.map((ev, idx) => (
                  <div key={`${ev.id}-${idx}`}>
                    <span className="font-mono text-gray-400">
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
                <div className="text-[11px] font-medium text-gray-400">What customers praise</div>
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
                            ? 'bg-[#00f090] text-[#00210f] border-[#00f090] font-semibold'
                            : 'bg-emerald-500/15 text-emerald-200 border-emerald-500/30'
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
                <div className="text-[11px] font-medium text-gray-400">
                  Price mentions in reviews (indicative)
                </div>
                <ul className="text-[11px] text-gray-300 space-y-0.5">
                  {priceMentions.slice(0, 4).map((pm, idx) => (
                    <li key={idx}>
                      • &ldquo;{pm.text}&rdquo;{' '}
                      <span className="text-gray-500">({pm.placeName})</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {insight.positioning && (
              <div className="rounded-xl bg-emerald-500/12 border border-emerald-500/30 p-3 text-xs text-emerald-200">
                <span className="font-semibold text-[#00f090]">💡 Opportunity: </span>
                {insight.positioning}
              </div>
            )}
          </div>
        ) : canDeepCheck ? (
          <button
            type="button"
            onClick={onRunDeepCheck}
            className="w-full rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold py-2 px-3 transition cursor-pointer"
          >
            Analyze Competitor Reviews (Top 3 Zones)
          </button>
        ) : (
          <p className="text-[11px] text-gray-400 leading-relaxed">
            Deep check runs on the top 3 zones only.
          </p>
        )}
      </section>

      <section className="border-t border-white/[0.08] pt-3 space-y-2">
        <button
          type="button"
          onClick={() => setShowPlaces((s) => !s)}
          className="w-full flex items-center justify-between text-xs font-semibold text-gray-200 hover:text-[#00f090] cursor-pointer"
        >
          <span>Competitors in zone ({zonePlaces.length})</span>
          <span className="text-[#00f090]">{showPlaces ? 'Hide' : 'Show list'}</span>
        </button>
        {showPlaces && (
          <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
            {zonePlaces.length === 0 ? (
              <p className="text-[11px] text-gray-500 italic">
                No individual place records loaded for this zone.
              </p>
            ) : (
              zonePlaces.map((p) => (
                <div
                  key={p.dataId || p.placeId || p.name}
                  className="rounded-lg bg-[#0a0c11] border border-white/[0.07] p-2 text-[11px]"
                >
                  <div className="flex justify-between font-semibold text-white gap-1">
                    <span className="truncate">{p.name}</span>
                    <span className="shrink-0 text-[#00f090]">
                      {p.rating ? `${p.rating}★` : '—'} ({p.reviewCount})
                    </span>
                  </div>
                  <div className="text-gray-400 truncate">{p.address}</div>
                </div>
              ))
            )}
          </div>
        )}
      </section>

      {/* Cost & Break-Even Estimator */}
      <section className="border-t border-white/[0.08] pt-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-white">Cost Estimator</span>
          <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/25">
            Assumptions (editable)
          </span>
        </div>

        {isCostLoading ? (
          <div className="space-y-2 animate-pulse">
            <div className="h-8 bg-white/10 rounded-lg" />
            <div className="h-16 bg-white/10 rounded-lg" />
          </div>
        ) : (
          <>
            {canDeepCheck && !cost && (
              <button
                type="button"
                onClick={onRunCosts}
                className="w-full rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-semibold py-2 px-3 transition cursor-pointer"
              >
                Lookup Local Commercial Rent (Top 3)
              </button>
            )}

            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <label className="space-y-1">
                <span className="text-gray-400">
                  Rent ₹/sqft {lookedUpRent ? `(found ${lookedUpRent})` : '(override)'}
                </span>
                <input
                  type="number"
                  min="0"
                  placeholder={lookedUpRent ?? costInputs.monthlyRentPerSqft}
                  value={activeOwnerRent}
                  onChange={(e) => setCostField('ownerRentPerSqft', e.target.value)}
                  className="w-full rounded-lg bg-[#0a0c11] border border-white/[0.12] px-2 py-1.5 text-xs font-semibold text-white focus:border-[#00f090] outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-gray-400">Area (sq ft)</span>
                <input
                  type="number"
                  min="0"
                  value={costInputs.areaSqft}
                  onChange={(e) => setCostField('areaSqft', e.target.value)}
                  className="w-full rounded-lg bg-[#0a0c11] border border-white/[0.12] px-2 py-1.5 text-xs font-semibold text-white focus:border-[#00f090] outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-gray-400">Avg ticket (₹)</span>
                <input
                  type="number"
                  min="1"
                  value={costInputs.avgTicket}
                  onChange={(e) => setCostField('avgTicket', e.target.value)}
                  className="w-full rounded-lg bg-[#0a0c11] border border-white/[0.12] px-2 py-1.5 text-xs font-semibold text-white focus:border-[#00f090] outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-gray-400">Margin (%)</span>
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={costInputs.marginPct}
                  onChange={(e) => setCostField('marginPct', e.target.value)}
                  className="w-full rounded-lg bg-[#0a0c11] border border-white/[0.12] px-2 py-1.5 text-xs font-semibold text-white focus:border-[#00f090] outline-none"
                />
              </label>
            </div>

            <button
              type="button"
              onClick={() => setShowAllCostFields((s) => !s)}
              className="text-[11px] font-medium text-[#00f090] hover:underline cursor-pointer"
            >
              {showAllCostFields ? 'Hide setup & staff fields' : 'Edit setup, staff & deposit'}
            </button>

            {showAllCostFields && (
              <div className="grid grid-cols-2 gap-2 text-[11px] bg-[#0a0c11] rounded-xl p-2.5 border border-white/[0.08]">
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
                    <span className="text-gray-400">{label}</span>
                    <input
                      type="number"
                      min="0"
                      value={costInputs[field]}
                      onChange={(e) => setCostField(field, e.target.value)}
                      className="w-full rounded border border-white/[0.12] bg-[#141822] px-2 py-1 text-xs text-white"
                    />
                  </label>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl bg-[#0a0c11] border border-white/[0.07] p-2.5">
                <div className="text-[10px] text-gray-400">Monthly fixed</div>
                <div className="text-sm font-bold text-white font-mono">
                  ₹{est.monthlyFixed.toLocaleString('en-IN')}
                </div>
                <div className="text-[10px] text-gray-400">
                  Rent ₹{est.monthlyRent.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="rounded-xl bg-[#0a0c11] border border-white/[0.07] p-2.5">
                <div className="text-[10px] text-gray-400">Upfront capital</div>
                <div className="text-sm font-bold text-white font-mono">
                  ₹{est.upfront.toLocaleString('en-IN')}
                </div>
                <div className="text-[10px] text-gray-400">
                  Deposit ₹{est.deposit.toLocaleString('en-IN')}
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-emerald-500/12 border border-emerald-500/30 p-3 space-y-1.5">
              <div className="text-xs font-bold text-[#00f090]">
                Break-even: ~{est.breakEven.base} customers/day
              </div>
              <div className="flex items-center justify-between text-[11px] text-emerald-200 font-mono">
                <span>Low: {est.breakEven.low}</span>
                <span>Base: {est.breakEven.base}</span>
                <span>High: {est.breakEven.high}</span>
              </div>
              <div className="text-[10px] text-emerald-300/80">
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
                    className="text-[#00f090] font-medium hover:underline cursor-pointer"
                  >
                    {showSources ? 'Hide sources' : `Sources (${rentSources.length})`}
                  </button>
                )}
              </div>
              {cost?.rent?.note && (
                <p className="text-[10px] text-gray-400">{cost.rent.note}</p>
              )}

              {showSources && rentSources.length > 0 && (
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {rentSources.map((src, i) => (
                    <div
                      key={i}
                      className="rounded-lg bg-[#0a0c11] border border-white/[0.08] p-2 text-[11px] space-y-0.5"
                    >
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold text-[#00f090] hover:underline block truncate"
                      >
                        {src.title}
                      </a>
                      <div className="text-[10px] text-gray-500">{src.domain}</div>
                      <div className="text-gray-300 line-clamp-2">{src.snippet}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </section>

      {/* Landlord Question Checklist */}
      <section className="border-t border-white/[0.08] pt-3 space-y-2">
        <button
          type="button"
          onClick={() => setShowChecklist((s) => !s)}
          className="w-full flex items-center justify-between text-xs font-semibold text-gray-200 hover:text-[#00f090] cursor-pointer"
        >
          <span>Landlord Question Checklist</span>
          <span className="text-[#00f090]">{showChecklist ? 'Hide' : 'Open (6)'}</span>
        </button>
        {showChecklist && (
          <div className="space-y-1.5 text-[11px] text-gray-300">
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
                  className="flex items-start gap-2 rounded-lg bg-[#0a0c11] border border-white/[0.08] p-2 cursor-pointer hover:border-white/[0.18]"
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
                    className="mt-0.5 accent-[#00f090]"
                  />
                  <span className={checkedQuestions[key] ? 'line-through text-gray-500' : ''}>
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
