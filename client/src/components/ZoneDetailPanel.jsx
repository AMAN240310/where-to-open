import { useEffect, useMemo, useState } from 'react';
import { buildAppliedZoneCost } from '@where-to-open/shared/estimate.js';
import {
  AREA_BASES,
  FLOOR_PREFERENCES,
  PREMISES_TYPES,
  suggestPremisesDefaults,
} from '@where-to-open/shared/property.js';
import { buildZoneFitSummary } from '@where-to-open/shared/qa.js';
import { buildGoogleMapsPlaceUrl } from '../utils/mapsUrl.js';
import { lookupKey } from '../utils/propertyState.js';

const CONFIDENCE_BADGE = {
  high: 'bg-emerald-500/15 text-[#36d67e] border-emerald-500/30',
  medium: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  low: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
  none: 'bg-white/[0.06] text-gray-300 border-white/[0.12]',
};

const BASIS_LABEL = {
  carpet: 'Carpet',
  super_built_up: 'Super built-up',
  built_up: 'Built-up',
  unspecified: 'Area basis unspecified',
};

function fmtInr(val) {
  return `₹${Math.round(Number(val) || 0).toLocaleString('en-IN')}`;
}

function getEvidenceDetails(zone, totalAnchors) {
  if (zone.capped) {
    return {
      label: 'Limited evidence',
      summary:
        'Some competitor searches reached their 60-listing result limit, so competitor density and review totals here may be understated.',
      badgeClass: 'bg-amber-500/15 text-amber-200 border-amber-500/30',
    };
  }
  if (zone.confidence === 'low' || (totalAnchors === 0 && (zone.competitorCount || 0) < 5)) {
    return {
      label: 'Limited evidence',
      summary:
        'Few customer sources or competitors were captured in this area. Verify street activity on a physical visit.',
      badgeClass: 'bg-amber-500/15 text-amber-200 border-amber-500/30',
    };
  }
  if (zone.confidence === 'medium') {
    return {
      label: 'Moderate evidence',
      summary:
        'Enough nearby competitors and customer sources were found to compare this area, though on-the-ground verification is still recommended.',
      badgeClass: 'bg-white/[0.07] text-gray-200 border-white/[0.14]',
    };
  }
  return {
    label: 'Strong evidence',
    summary:
      'Strong coverage across nearby customer sources and local competitor listings in this neighborhood.',
    badgeClass: 'bg-emerald-500/15 text-[#36d67e] border-emerald-500/30',
  };
}

function getTradeOffText(zone, totalAnchors) {
  const count = zone.competitorCount || 0;
  if (zone.capped) {
    return 'At least one search hit the 60-listing limit, so total nearby competition may be higher than shown.';
  }
  if (totalAnchors === 0) {
    return 'Very few nearby customer sources were detected, so demand may rely more on destination visits than walk-in traffic.';
  }
  if (count >= 40) {
    return `High local competition (${count} listings nearby${zone.avgRating ? `, avg ${zone.avgRating}★` : ''}) means clear differentiation will matter.`;
  }
  if (count <= 3) {
    return `Only ${count} direct competitor listing${count === 1 ? '' : 's'} found here, which can indicate either an opening gap or lighter commercial demand.`;
  }
  return `${count} nearby competitors${zone.avgRating ? ` averaging ${zone.avgRating}★` : ''} — verify street frontage and parking during peak hours.`;
}

function getRentSourceLabel(priceSource) {
  if (priceSource === 'owner_quote') return 'Owner quote';
  if (priceSource === 'comparable_estimate') return 'Comparable rate';
  return 'Planning assumption';
}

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
          evidence.push({ ...rev, placeId: p.placeId || '', placeName: p.name || '' });
        }
      }
    }
  }
  return evidence;
}

export default function ZoneDetailPanel({
  zone,
  rank = 1,
  totalZones = 1,
  plan,
  places,
  scanId,
  isBookmarked = false,
  onToggleBookmark,
  insight,
  cost,
  costDefaults,
  propertyLookupsByKey = {},
  propertyErrorsByKey = {},
  propertyLoadingByKey = {},
  transactionMode = 'lease',
  costOverrides = {},
  quoteOverridesByKey = {},
  onChangeTransactionMode,
  onChangeCostOverrides,
  onChangeQuoteOverrides,
  canDeepCheck,
  canSubdivide,
  isDeepChecking,
  isSubdividing,
  onRunDeepCheck,
  onRunPropertyLookup,
  onSubdivideZone,
}) {
  const suggested = useMemo(
    () => suggestPremisesDefaults(plan?.businessType),
    [plan?.businessType],
  );

  const [activeTab, setActiveTab] = useState('overview');
  const [showScoreHelp, setShowScoreHelp] = useState(false);
  const [showSearchOptions, setShowSearchOptions] = useState(false);
  const [expandedTheme, setExpandedTheme] = useState(null);
  const [showPlaces, setShowPlaces] = useState(false);
  const [showAllCostFields, setShowAllCostFields] = useState(false);
  const [showLegacySources, setShowLegacySources] = useState(false);
  const [showChecklist, setShowChecklist] = useState(false);
  const [checkedQuestions, setCheckedQuestions] = useState({});
  const [premisesType, setPremisesType] = useState(suggested.premisesType);
  const [customPremisesLabel, setCustomPremisesLabel] = useState('');
  const [floorPreference, setFloorPreference] = useState(suggested.floorPreference);
  const [areaBasisPreference, setAreaBasisPreference] = useState('any');
  const [localTxMode, setLocalTxMode] = useState(transactionMode || 'lease');

  useEffect(() => {
    setPremisesType(suggested.premisesType);
    setFloorPreference(suggested.floorPreference);
  }, [suggested.premisesType, suggested.floorPreference]);

  useEffect(() => {
    setExpandedTheme(null);
    setShowPlaces(false);
    setShowLegacySources(false);
  }, [zone?.id]);

  useEffect(() => {
    if (transactionMode) {
      setLocalTxMode(transactionMode);
    }
  }, [transactionMode]);

  if (!zone) {
    return (
      <div className="glass-slab rounded-2xl p-6 text-center text-xs text-[#a9aeb5]">
        Select a neighborhood from the shortlist or map to inspect fit, costs, and competitors.
      </div>
    );
  }

  const activeTxMode = onChangeTransactionMode ? transactionMode : localTxMode;
  const key = lookupKey(zone.id, activeTxMode);
  const activeLookup = propertyLookupsByKey[key] || null;
  const activeError = propertyErrorsByKey[key] || '';
  const isLookupLoading = Boolean(propertyLoadingByKey[key]);
  const quoteOverrides = quoteOverridesByKey[key] || {};

  const effectiveArea =
    costOverrides.areaSqft ?? costDefaults?.areaSqft ?? suggested.targetAreaSqft ?? 600;

  const applied =
    cost && typeof cost.monthlyFixed === 'number' && cost.transactionType === activeTxMode
      ? cost
      : buildAppliedZoneCost({
          zoneId: zone.id,
          costDefaults,
          legacyCost: cost,
          propertyLookup: activeLookup,
          transactionType: activeTxMode,
          costOverrides,
          quoteOverrides,
        });

  const estInputs = applied.inputs || { ...costDefaults, ...costOverrides, ...quoteOverrides };
  const zonePlaces = (places || [])
    .filter((p) => p.zoneId === zone.id)
    .sort((a, b) => (b.reviewCount || 0) - (a.reviewCount || 0));

  const zonePlaceMap = new Map();
  for (const p of zonePlaces) {
    if (p.placeId) zonePlaceMap.set(p.placeId, p);
    if (p.dataId) zonePlaceMap.set(p.dataId, p);
    if (p.name) zonePlaceMap.set(p.name.toLowerCase(), p);
  }

  function resolvePlaceMapsUrl(placeLike) {
    if (!placeLike) return null;
    const matched =
      zonePlaceMap.get(placeLike.placeId) ||
      zonePlaceMap.get(placeLike.dataId) ||
      (placeLike.placeName ? zonePlaceMap.get(placeLike.placeName.toLowerCase()) : null) ||
      (placeLike.name ? zonePlaceMap.get(placeLike.name.toLowerCase()) : null);
    return buildGoogleMapsPlaceUrl(matched || placeLike);
  }

  const reviewLookup = new Map();
  const priceMentions = [];
  for (const p of insight?.places || []) {
    for (const r of p.reviews || []) {
      reviewLookup.set(`${p.placeId}:${r.id}`, r);
      if (!reviewLookup.has(r.id)) reviewLookup.set(r.id, r);
    }
    for (const pm of p.priceMentions || []) {
      priceMentions.push({ ...pm, placeId: p.placeId || '', placeName: p.name || p.placeId });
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
    .join(', ');
  const totalReviews =
    typeof zone.totalReviews === 'number'
      ? zone.totalReviews
      : zonePlaces.reduce((sum, p) => sum + (Number(p.reviewCount) || 0), 0);

  const fitSummary = buildZoneFitSummary(zone, places, insight);
  const legacySources = applied.rent?.sources || [];
  const evidence = getEvidenceDetails(zone, totalAnchors);
  const tradeOff = getTradeOffText(zone, totalAnchors);
  const rentSourceLabel = getRentSourceLabel(applied.priceSource);
  const whyConsiderText =
    zone.reasons?.[0] ||
    (totalAnchors > 0
      ? `${totalAnchors} possible customer sources (${anchorNames}) detected nearby.`
      : `${zone.competitorCount || 0} comparable competitors active in this area.`);

  const comparables = activeLookup?.comparables || [];
  const depositHints = comparables.map((c) => c.depositText).filter(Boolean);
  const maintHints = comparables.map((c) => c.maintenanceText).filter(Boolean);

  const referenceAsk =
    activeLookup?.estimatedTotal ||
    (comparables.length > 0 ? comparables[0].askingAmount : null);
  const calculatorMainAmount =
    activeTxMode === 'buy' ? applied.appliedPurchasePrice : applied.appliedMonthlyRent;
  const hasListingDiscrepancy =
    Boolean(referenceAsk) &&
    Number.isFinite(Number(referenceAsk)) &&
    Math.abs(Number(referenceAsk) - Number(calculatorMainAmount || 0)) > 1;

  function handleTabSwitch(nextMode) {
    setLocalTxMode(nextMode);
    onChangeTransactionMode?.(zone.id, nextMode);
  }

  function updateCostField(field, rawValue) {
    const val = rawValue === '' ? '' : Number(rawValue);
    onChangeCostOverrides?.(zone.id, { [field]: val });
  }

  function updateQuoteField(field, rawValue) {
    const val = rawValue === '' ? '' : typeof rawValue === 'boolean' ? rawValue : Number(rawValue);
    onChangeQuoteOverrides?.(zone.id, activeTxMode, { [field]: val });
  }

  function triggerPropertyLookup() {
    onRunPropertyLookup?.({
      zoneId: zone.id,
      transactionType: activeTxMode,
      premisesType,
      customPremisesLabel,
      targetAreaSqft: Math.max(1, Number(effectiveArea) || 600),
      floorPreference,
      areaBasisPreference,
    });
  }

  const checklistQuestions = [
    `Is the quoted ${zone.name} rate based on carpet area or super built-up area?`,
    'What are the security deposit, lock-in period, and annual rent escalation (%)?',
    `Does the premises have commercial power load and approvals needed for a ${plan?.businessType || 'commercial'} operation?`,
    zone.openLateGap
      ? 'Are there building or society curfew rules after 10:30 PM if you stay open late?'
      : 'What customer two-wheeler and car parking is available at peak hours?',
    'Is exterior storefront signage allowed without extra association charges?',
    'Who handles plumbing, electrical upgrades, and waterproofing prior to handover?',
  ];

  return (
    <div className="glass-slab rounded-2xl p-4 sm:p-5 space-y-5">
      {/* Horizontal Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 border-b border-white/[0.08] pb-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl font-bold text-white tracking-tight">{zone.name}</h2>
            <span
              className={`text-[11px] font-medium px-2.5 py-0.5 rounded-full border ${evidence.badgeClass}`}
            >
              {evidence.label}
            </span>
            {zone.openLateGap && (
              <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-violet-500/15 text-violet-200 border border-violet-500/30">
                Late-night gap ({zone.openLateCount}/{zone.knownHoursCount} open ≥10:30 PM)
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#b4b9c2]">
            <span>
              #{rank} of {totalZones} · Opportunity score{' '}
              <strong className="text-white font-mono">{Math.round(zone.score)}</strong> ·{' '}
              {evidence.label}
            </span>
            <button
              type="button"
              onClick={() => setShowScoreHelp((s) => !s)}
              className="text-[#b9abff] hover:underline font-medium cursor-pointer"
            >
              {showScoreHelp ? 'Hide score note' : 'What does Opportunity score mean?'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {zone.capped && canSubdivide && (
            <button
              type="button"
              disabled={isSubdividing}
              onClick={() => onSubdivideZone(zone.id)}
              className="rounded-full border border-amber-500/35 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 text-xs font-medium py-1.5 px-3.5 transition cursor-pointer disabled:opacity-60"
            >
              {isSubdividing ? 'Refining area…' : 'Subdivide capped zone (2×2)'}
            </button>
          )}

          {onToggleBookmark && (
            <button
              type="button"
              onClick={onToggleBookmark}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition cursor-pointer ${
                isBookmarked
                  ? 'bg-[#b9abff]/15 border-[#b9abff]/55 text-[#b9abff]'
                  : 'bg-white/[0.05] border-white/[0.12] text-[#d5d8de] hover:text-white'
              }`}
            >
              <span className="material-symbols-outlined text-[15px]">
                {isBookmarked ? 'bookmark_added' : 'bookmark_add'}
              </span>
              <span>{isBookmarked ? 'Saved' : 'Save neighborhood'}</span>
            </button>
          )}
        </div>
      </div>

      {showScoreHelp && (
        <div className="rounded-xl bg-[#090b10] border border-white/[0.1] px-4 py-3 text-xs text-gray-300 leading-relaxed">
          Opportunity score (0–100) ranks scanned neighborhoods relative to each other using nearby
          customer sources ({totalAnchors} detected here), total competitor review activity,
          competition density, and lower-rated competitors (&lt;4.0★) where service can improve.
          Treat it as a relative starting rank alongside evidence coverage, not an isolated
          pass/fail grade.
        </div>
      )}

      {zone.capped && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-4 py-2.5 text-xs text-amber-200">
          Some competitor searches reached their result limit, so the total may be incomplete.
        </div>
      )}

      {/* 3 Horizontal Tabs: Overview | Costs | Competitors */}
      <div
        role="tablist"
        aria-label="Neighborhood details sections"
        className="flex items-center gap-2 border-b border-white/[0.08] pb-3 overflow-x-auto"
      >
        {[
          ['overview', 'Overview'],
          ['costs', 'Costs'],
          ['competitors', `Competitors (${zone.competitorCount || 0})`],
        ].map(([tabId, label]) => (
          <button
            key={tabId}
            role="tab"
            type="button"
            aria-selected={activeTab === tabId}
            onClick={() => setActiveTab(tabId)}
            className={`px-4 py-1.5 rounded-full text-xs font-semibold transition cursor-pointer shrink-0 ${
              activeTab === tabId
                ? 'bg-[#e6e6eb] text-[#050507]'
                : 'bg-white/[0.04] text-[#a9aeb5] hover:text-white border border-white/[0.08]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl bg-[#090b10] border border-white/[0.08] p-4 space-y-2">
              <div className="text-[11px] uppercase tracking-wider text-[#a9aeb5] font-semibold">
                Why consider this area
              </div>
              <p className="text-xs text-white leading-relaxed">{whyConsiderText}</p>
              <div className="pt-1 border-t border-white/[0.06] text-[11px] text-[#36d67e]">
                Possible customer sources: <strong className="font-mono">{totalAnchors}</strong>
                {anchorNames ? ` (${anchorNames})` : ''}
              </div>
            </div>

            <div className="rounded-xl bg-[#090b10] border border-white/[0.08] p-4 space-y-2">
              <div className="text-[11px] uppercase tracking-wider text-[#a9aeb5] font-semibold">
                Key trade-off
              </div>
              <p className="text-xs text-gray-200 leading-relaxed">{tradeOff}</p>
              <div className="pt-1 border-t border-white/[0.06] text-[11px] text-[#b4b9c2]">
                {zone.competitorCount} nearby ({zone.avgRating || '—'}★ avg ·{' '}
                {totalReviews.toLocaleString('en-IN')} reviews across nearby competitors)
              </div>
            </div>

            <div className="rounded-xl bg-[#090b10] border border-white/[0.08] p-4 space-y-2">
              <div className="text-[11px] uppercase tracking-wider text-[#a9aeb5] font-semibold">
                Evidence coverage
              </div>
              <p className="text-xs text-gray-200 leading-relaxed">{evidence.summary}</p>
              <div className="pt-1 border-t border-white/[0.06] text-[11px] text-[#b4b9c2]">
                {insight
                  ? `${insight.places?.length || 0} nearby businesses review-analyzed`
                  : 'Competitor review analysis not run yet'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-6 rounded-xl bg-[#090b10] border border-white/[0.08] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">Scoring evidence details</span>
                <span className="text-[11px] text-[#a9aeb5]">
                  {lowRatedCount} rated &lt;4.0★
                </span>
              </div>
              <ul className="space-y-1.5 text-xs text-gray-300">
                {(zone.reasons || []).map((reason, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="text-[#36d67e] mt-0.5">•</span>
                    <span>{reason}</span>
                  </li>
                ))}
              </ul>

              {fitSummary.topCategories.length > 0 && (
                <div className="pt-2 border-t border-white/[0.06] space-y-1.5">
                  <div className="text-[11px] text-[#a9aeb5] font-medium">
                    Nearby competitor mix
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {fitSummary.topCategories.slice(0, 6).map((cat) => (
                      <span
                        key={cat.category}
                        className="px-2.5 py-0.5 rounded-full text-[11px] bg-white/[0.05] text-gray-200 border border-white/[0.09]"
                      >
                        {cat.category} ({cat.count}
                        {cat.avgRating ? ` · ${cat.avgRating}★` : ''})
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="lg:col-span-6 rounded-xl bg-[#090b10] border border-white/[0.08] p-4 space-y-2.5">
              <button
                type="button"
                onClick={() => setShowChecklist((s) => !s)}
                className="w-full flex items-center justify-between text-xs font-semibold text-white hover:text-[#36d67e] cursor-pointer"
              >
                <span>Visit checklist</span>
                <span className="text-[#36d67e]">
                  {showChecklist ? 'Hide' : `Open (${checklistQuestions.length})`}
                </span>
              </button>
              {!showChecklist ? (
                <p className="text-xs text-[#a9aeb5]">
                  6 practical checks for rent area basis, power load, parking, signage, and handover
                  repairs when you visit {zone.name}.
                </p>
              ) : (
                <div className="space-y-1.5 text-xs text-gray-300 pt-1">
                  {checklistQuestions.map((qText, idx) => {
                    const keyQ = `${zone.id}-${idx}`;
                    return (
                      <label
                        key={keyQ}
                        className="flex items-start gap-2 rounded-lg bg-[#0d1017] border border-white/[0.08] p-2.5 cursor-pointer hover:border-white/[0.18]"
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(checkedQuestions[keyQ])}
                          onChange={(e) =>
                            setCheckedQuestions((prev) => ({
                              ...prev,
                              [keyQ]: e.target.checked,
                            }))
                          }
                          className="mt-0.5 accent-[#36d67e]"
                        />
                        <span className={checkedQuestions[keyQ] ? 'line-through text-gray-500' : ''}>
                          {qText}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: COSTS (Horizontal 2-Column Layout) */}
      {activeTab === 'costs' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Commercial Property Lookup */}
          <section className="lg:col-span-6 rounded-xl bg-[#090b10] border border-white/[0.08] p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white">Commercial property prices</h3>
                <p className="text-[11px] text-[#a9aeb5]">
                  Look up advertised {activeTxMode === 'buy' ? 'sale' : 'lease'} listings in{' '}
                  {zone.name}.
                </p>
              </div>
              <div className="inline-flex rounded-full bg-[#050507] border border-white/[0.1] p-0.5 text-xs">
                {[
                  ['lease', 'Lease'],
                  ['buy', 'Buy'],
                ].map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => handleTabSwitch(mode)}
                    className={`px-3.5 py-1 rounded-full font-semibold transition cursor-pointer ${
                      activeTxMode === mode
                        ? 'bg-[#e6e6eb] text-[#050507]'
                        : 'text-[#a9aeb5] hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-[#a9aeb5]">Premises type</span>
                <select
                  value={premisesType}
                  onChange={(e) => setPremisesType(e.target.value)}
                  className="w-full rounded-lg bg-[#0d1017] border border-white/[0.12] px-2.5 py-2 text-xs text-white focus:border-[#36d67e] outline-none"
                >
                  {PREMISES_TYPES.map((pt) => (
                    <option key={pt.id} value={pt.id}>
                      {pt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[#a9aeb5]">Target area (sq ft)</span>
                <input
                  type="number"
                  min="50"
                  value={effectiveArea}
                  onChange={(e) => updateCostField('areaSqft', e.target.value)}
                  className="w-full rounded-lg bg-[#0d1017] border border-white/[0.12] px-2.5 py-2 text-xs font-semibold text-white focus:border-[#36d67e] outline-none"
                />
              </label>
            </div>

            {premisesType === 'custom' && (
              <input
                type="text"
                value={customPremisesLabel}
                onChange={(e) => setCustomPremisesLabel(e.target.value)}
                placeholder="Describe premises (e.g. cloud kitchen, showroom)"
                className="w-full rounded-lg bg-[#0d1017] border border-white/[0.12] px-3 py-2 text-xs text-white placeholder-gray-500 focus:border-[#36d67e] outline-none"
              />
            )}

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setShowSearchOptions((s) => !s)}
                className="text-[11px] font-medium text-[#b9abff] hover:underline cursor-pointer"
              >
                {showSearchOptions ? 'Hide search options' : 'More search options (floor & area basis)'}
              </button>

              {showSearchOptions && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
                  <label className="space-y-1">
                    <span className="text-[#a9aeb5]">Floor preference</span>
                    <select
                      value={floorPreference}
                      onChange={(e) => setFloorPreference(e.target.value)}
                      className="w-full rounded-lg bg-[#0d1017] border border-white/[0.12] px-2.5 py-2 text-xs text-white focus:border-[#36d67e] outline-none"
                    >
                      {FLOOR_PREFERENCES.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[#a9aeb5]">Area basis</span>
                    <select
                      value={areaBasisPreference}
                      onChange={(e) => setAreaBasisPreference(e.target.value)}
                      className="w-full rounded-lg bg-[#0d1017] border border-white/[0.12] px-2.5 py-2 text-xs text-white focus:border-[#36d67e] outline-none"
                    >
                      {AREA_BASES.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
            </div>

            {scanId ? (
              <button
                type="button"
                disabled={isLookupLoading || !Number(effectiveArea)}
                onClick={triggerPropertyLookup}
                className="studio-pill w-full py-2.5 px-4 text-xs font-medium cursor-pointer"
              >
                <span>
                  <span className="material-symbols-outlined text-[15px]">real_estate_agent</span>
                  <span>
                    {isLookupLoading
                      ? 'Finding comparable properties…'
                      : 'Find comparable properties'}
                  </span>
                </span>
              </button>
            ) : (
              <p className="text-xs text-[#a9aeb5] rounded-lg bg-[#0d1017] border border-white/[0.08] px-3 py-2.5">
                Run a fresh scan to look up live listings for any neighborhood, or enter your own{' '}
                {activeTxMode === 'buy' ? 'purchase' : 'monthly rent'} quote on the right.
              </p>
            )}

            {isLookupLoading && (
              <div className="space-y-2 animate-pulse">
                <div className="h-12 bg-white/10 rounded-xl" />
                <div className="h-20 bg-white/10 rounded-xl" />
              </div>
            )}

            {!isLookupLoading && activeError && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-500/35 p-3 text-xs text-rose-200 flex items-center justify-between gap-2">
                <span>{activeError}</span>
                {scanId && (
                  <button
                    type="button"
                    onClick={triggerPropertyLookup}
                    className="underline font-semibold shrink-0 cursor-pointer"
                  >
                    Retry
                  </button>
                )}
              </div>
            )}

            {!isLookupLoading && activeLookup && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-violet-500/15 text-violet-200 border border-violet-500/30">
                    Asking-price evidence
                  </span>
                  <span
                    className={`text-[11px] px-2.5 py-0.5 rounded-full border font-medium ${
                      CONFIDENCE_BADGE[activeLookup.confidence] || CONFIDENCE_BADGE.none
                    }`}
                  >
                    {activeLookup.comparableCount === 1
                      ? '1 advertised listing'
                      : `${activeLookup.comparableCount} advertised listings`}{' '}
                    · {activeLookup.confidence} confidence
                  </span>
                  {activeLookup.geoFallbackUsed && (
                    <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-200 border border-amber-500/30">
                      City-wide fallback
                    </span>
                  )}
                </div>

                {activeLookup.conflictingAreaBases && (
                  <div className="text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2">
                    Carpet and super built-up listings were separated (showing{' '}
                    {BASIS_LABEL[activeLookup.areaBasisUsed] || activeLookup.areaBasisUsed}).
                  </div>
                )}

                {activeLookup.evidenceState === 'sufficient' ? (
                  <div className="rounded-xl bg-[#0d1017] border border-emerald-500/30 p-3 space-y-1 text-xs">
                    <div className="flex justify-between items-baseline">
                      <span className="text-[#a9aeb5]">
                        {activeTxMode === 'buy'
                          ? 'Estimated asking price'
                          : 'Estimated monthly base rent'}
                      </span>
                      <span className="font-bold text-[#36d67e] font-mono">
                        {fmtInr(activeLookup.estimatedTotal)}
                        {activeTxMode === 'lease' ? '/mo' : ''}
                      </span>
                    </div>
                    <div className="flex justify-between text-[11px] text-gray-300 font-mono">
                      <span>
                        Median: {fmtInr(activeLookup.medianRatePerSqft)}/sqft
                        {activeTxMode === 'lease' ? '/mo' : ''}
                      </span>
                      <span>
                        Range: {fmtInr(activeLookup.rangeRatePerSqft?.min)}–
                        {fmtInr(activeLookup.rangeRatePerSqft?.max)}
                      </span>
                    </div>
                    {activeTxMode === 'lease' && (depositHints.length > 0 || maintHints.length > 0) && (
                      <div className="text-[11px] text-gray-400 pt-1 border-t border-white/[0.06]">
                        {depositHints[0] && <div>Deposit noted: {depositHints[0]}</div>}
                        {maintHints[0] && <div>Maintenance noted: {maintHints[0]}</div>}
                      </div>
                    )}
                  </div>
                ) : activeLookup.evidenceState === 'limited' ? (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-200">
                    Limited evidence (
                    {activeLookup.comparableCount === 1
                      ? '1 advertised listing'
                      : `${activeLookup.comparableCount} advertised listings`}
                    ): review the individual asking price below before applying a quote.
                  </div>
                ) : (
                  <div className="rounded-xl bg-white/[0.04] border border-white/[0.1] p-3 text-xs text-gray-300">
                    Quote needed — no closely matched comparable listings were found for these
                    criteria.
                  </div>
                )}

                {comparables.length > 0 && (
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {comparables.map((comp, idx) => (
                      <div
                        key={`${comp.canonicalUrl || comp.sourceUrl || idx}-${idx}`}
                        className="rounded-lg bg-[#0d1017] border border-white/[0.08] p-3 text-xs space-y-1"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-bold text-white font-mono">
                            {fmtInr(comp.askingAmount)}
                            {comp.transactionType === 'lease' ? '/mo' : ''}{' '}
                            <span className="text-[#36d67e] font-normal">
                              ({fmtInr(comp.ratePerSqft)}/sqft)
                            </span>
                          </span>
                          <span className="text-[11px] px-2 py-0.5 rounded bg-white/[0.07] text-gray-300 shrink-0">
                            {comp.areaSqft} sqft · {BASIS_LABEL[comp.areaBasis] || 'Unspecified'}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-gray-400">
                          <span>{comp.locality}</span>
                          {comp.floor && <span>· {comp.floor} floor</span>}
                          {comp.listingDate && <span>· {comp.listingDate}</span>}
                          {comp.geoScope === 'city_fallback' && (
                            <span className="text-amber-300">· City fallback</span>
                          )}
                          {comp.sources?.length > 1 && (
                            <span className="text-violet-300">· {comp.sources.length} sources merged</span>
                          )}
                        </div>
                        {(comp.depositText || comp.maintenanceText) && (
                          <div className="text-[11px] text-gray-400">
                            {comp.depositText ? `Deposit: ${comp.depositText}` : ''}
                            {comp.depositText && comp.maintenanceText ? ' · ' : ''}
                            {comp.maintenanceText ? `Maint: ${comp.maintenanceText}` : ''}
                          </div>
                        )}
                        {comp.sourceUrl && (
                          <a
                            href={comp.sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-block text-[11px] font-medium text-[#36d67e] hover:underline truncate max-w-full"
                          >
                            {comp.domain || 'Source'} · {comp.title || comp.sourceUrl}
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Right: Cost & Break-Even Estimator */}
          <section className="lg:col-span-6 rounded-xl bg-[#090b10] border border-white/[0.08] p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  {activeTxMode === 'buy'
                    ? 'Purchase & break-even estimator'
                    : 'Cost & break-even estimator'}
                </h3>
                <p className="text-[11px] text-[#a9aeb5]">
                  Changes sync directly with exported PDFs and Q&amp;A.
                </p>
              </div>
              <span
                className={`text-[11px] font-medium px-2.5 py-0.5 rounded-full border ${
                  applied.priceSource === 'owner_quote'
                    ? 'bg-emerald-500/15 text-[#36d67e] border-emerald-500/30'
                    : applied.priceSource === 'comparable_estimate'
                      ? 'bg-[#b9abff]/15 text-[#b9abff] border-[#b9abff]/35'
                      : 'bg-amber-500/15 text-amber-200 border-amber-500/30'
                }`}
              >
                {rentSourceLabel}
              </span>
            </div>

            {hasListingDiscrepancy && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3 py-2.5 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Calculator uses {rentSourceLabel.toLowerCase()} ({fmtInr(calculatorMainAmount)}
                  {activeTxMode === 'lease' ? '/mo' : ''}), which differs from the{' '}
                  {fmtInr(referenceAsk)}
                  {activeTxMode === 'lease' ? '/mo' : ''} advertised listing figure.
                </span>
                <button
                  type="button"
                  onClick={() =>
                    updateQuoteField(
                      activeTxMode === 'buy' ? 'ownerPurchasePrice' : 'ownerMonthlyRent',
                      Math.round(Number(referenceAsk)),
                    )
                  }
                  className="px-2.5 py-1 rounded-full bg-amber-400/20 hover:bg-amber-400/30 text-amber-100 font-semibold text-[11px] shrink-0 cursor-pointer transition"
                >
                  Apply {fmtInr(referenceAsk)}
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {activeTxMode === 'lease' ? (
                <label className="space-y-1 sm:col-span-2">
                  <span className="text-[#a9aeb5] flex justify-between">
                    <span>Owner monthly rent quote (₹/mo)</span>
                    <span className="font-mono text-[#36d67e]">
                      {applied.rentPerSqft ? `${fmtInr(applied.rentPerSqft)}/sqft` : ''}
                    </span>
                  </span>
                  <input
                    type="number"
                    min="0"
                    placeholder={
                      activeLookup?.estimatedTotal ??
                      Math.round((applied.rentPerSqft || 110) * (Number(effectiveArea) || 600))
                    }
                    value={quoteOverrides.ownerMonthlyRent ?? ''}
                    onChange={(e) => updateQuoteField('ownerMonthlyRent', e.target.value)}
                    className="w-full rounded-lg bg-[#0d1017] border border-white/[0.12] px-3 py-2 text-xs font-semibold text-white focus:border-[#36d67e] outline-none"
                  />
                </label>
              ) : (
                <>
                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-[#a9aeb5] flex justify-between">
                      <span>Owner purchase quote (₹)</span>
                      <span className="font-mono text-[#36d67e]">
                        {applied.pricePerSqft ? `${fmtInr(applied.pricePerSqft)}/sqft` : ''}
                      </span>
                    </span>
                    <input
                      type="number"
                      min="0"
                      placeholder={activeLookup?.estimatedTotal ?? 'Enter purchase quote'}
                      value={quoteOverrides.ownerPurchasePrice ?? ''}
                      onChange={(e) => updateQuoteField('ownerPurchasePrice', e.target.value)}
                      className="w-full rounded-lg bg-[#0d1017] border border-white/[0.12] px-3 py-2 text-xs font-semibold text-white focus:border-[#36d67e] outline-none"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[#a9aeb5]">Closing costs (%)</span>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={quoteOverrides.closingCostsPct ?? 0}
                      onChange={(e) => updateQuoteField('closingCostsPct', e.target.value)}
                      className="w-full rounded-lg bg-[#0d1017] border border-white/[0.12] px-2.5 py-2 text-xs font-semibold text-white focus:border-[#36d67e] outline-none"
                    />
                  </label>
                  <label className="flex items-center gap-2 sm:pt-5 text-xs text-gray-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(quoteOverrides.useFinancing)}
                      onChange={(e) => updateQuoteField('useFinancing', e.target.checked)}
                      className="accent-[#36d67e]"
                    />
                    <span>Use financing</span>
                  </label>
                  {quoteOverrides.useFinancing && (
                    <div className="sm:col-span-2 grid grid-cols-3 gap-2 bg-[#0d1017] rounded-xl p-2.5 border border-white/[0.08]">
                      <label className="space-y-0.5">
                        <span className="text-[11px] text-[#a9aeb5]">Down pmt (%)</span>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={quoteOverrides.downPaymentPct ?? 30}
                          onChange={(e) => updateQuoteField('downPaymentPct', e.target.value)}
                          className="w-full rounded bg-[#141418] border border-white/10 px-2 py-1 text-xs text-white"
                        />
                      </label>
                      <label className="space-y-0.5">
                        <span className="text-[11px] text-[#a9aeb5]">Rate (% p.a.)</span>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={quoteOverrides.loanInterestPct ?? 10}
                          onChange={(e) => updateQuoteField('loanInterestPct', e.target.value)}
                          className="w-full rounded bg-[#141418] border border-white/10 px-2 py-1 text-xs text-white"
                        />
                      </label>
                      <label className="space-y-0.5">
                        <span className="text-[11px] text-[#a9aeb5]">Tenure (yrs)</span>
                        <input
                          type="number"
                          min="1"
                          max="30"
                          value={quoteOverrides.loanTenureYears ?? 10}
                          onChange={(e) => updateQuoteField('loanTenureYears', e.target.value)}
                          className="w-full rounded bg-[#141418] border border-white/10 px-2 py-1 text-xs text-white"
                        />
                      </label>
                    </div>
                  )}
                </>
              )}

              <label className="space-y-1">
                <span className="text-[#a9aeb5]">Avg ticket (₹)</span>
                <input
                  type="number"
                  min="0"
                  value={estInputs.avgTicket ?? 0}
                  onChange={(e) => updateCostField('avgTicket', e.target.value)}
                  className="w-full rounded-lg bg-[#0d1017] border border-white/[0.12] px-2.5 py-2 text-xs font-semibold text-white focus:border-[#36d67e] outline-none"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#a9aeb5]">Margin (%)</span>
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={estInputs.marginPct ?? 0}
                  onChange={(e) => updateCostField('marginPct', e.target.value)}
                  className="w-full rounded-lg bg-[#0d1017] border border-white/[0.12] px-2.5 py-2 text-xs font-semibold text-white focus:border-[#36d67e] outline-none"
                />
              </label>

              <label className="space-y-1 sm:col-span-2">
                <span className="text-[#a9aeb5]">Operating days / month</span>
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={estInputs.operatingDays ?? 30}
                  onChange={(e) => updateCostField('operatingDays', e.target.value)}
                  className="w-full rounded-lg bg-[#0d1017] border border-white/[0.12] px-2.5 py-2 text-xs font-semibold text-white focus:border-[#36d67e] outline-none"
                />
              </label>
            </div>

            <button
              type="button"
              onClick={() => setShowAllCostFields((s) => !s)}
              className="text-xs font-medium text-[#36d67e] hover:underline cursor-pointer"
            >
              {showAllCostFields ? 'Hide setup & staff fields' : 'Edit setup, staff & deposit'}
            </button>

            {showAllCostFields && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[11px] bg-[#0d1017] rounded-xl p-3 border border-white/[0.08]">
                {[
                  ['staffMonthly', 'Staff / mo (₹)'],
                  ['utilitiesMonthly', 'Utilities / mo (₹)'],
                  ['depositMonths', 'Deposit (mo)'],
                  ['workingCapitalMonths', 'Working cap (mo)'],
                  ['fitout', 'Fitout (₹)'],
                  ['equipment', 'Equipment (₹)'],
                  ['openingStock', 'Opening stock (₹)'],
                  ['licences', 'Licences (₹)'],
                ].map(([field, label]) => (
                  <label key={field} className="space-y-0.5">
                    <span className="text-[#a9aeb5]">{label}</span>
                    <input
                      type="number"
                      min="0"
                      value={estInputs[field] ?? 0}
                      onChange={(e) => updateCostField(field, e.target.value)}
                      className="w-full rounded border border-white/[0.12] bg-[#141418] px-2 py-1 text-xs text-white"
                    />
                  </label>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="rounded-xl bg-[#0d1017] border border-white/[0.08] p-3">
                <div className="text-[11px] text-[#a9aeb5]">
                  {activeTxMode === 'buy' ? 'Purchase price' : 'Applied rent'}
                </div>
                <div className="text-sm font-bold text-white font-mono mt-0.5">
                  {fmtInr(calculatorMainAmount)}
                  {activeTxMode === 'lease' ? '/mo' : ''}
                </div>
                <div className="text-[10.5px] text-[#b9abff] mt-0.5">{rentSourceLabel}</div>
              </div>

              <div className="rounded-xl bg-[#0d1017] border border-white/[0.08] p-3">
                <div className="text-[11px] text-[#a9aeb5]">
                  {activeTxMode === 'buy' ? 'Operating fixed' : 'Monthly fixed'}
                </div>
                <div className="text-sm font-bold text-white font-mono mt-0.5">
                  {fmtInr(applied.monthlyFixed)}
                </div>
                <div className="text-[10.5px] text-gray-400 mt-0.5">
                  {activeTxMode === 'buy'
                    ? applied.monthlyFinancing > 0
                      ? `EMI ${fmtInr(applied.monthlyFinancing)}/mo`
                      : 'Operating rent ₹0'
                    : `Includes ${fmtInr(applied.appliedMonthlyRent)} rent`}
                </div>
              </div>

              <div className="rounded-xl bg-[#0d1017] border border-white/[0.08] p-3">
                <div className="text-[11px] text-[#a9aeb5]">Upfront capital</div>
                <div className="text-sm font-bold text-white font-mono mt-0.5">
                  {fmtInr(applied.upfront)}
                </div>
                <div className="text-[10.5px] text-gray-400 mt-0.5">
                  {activeTxMode === 'buy'
                    ? `Closing ${fmtInr(applied.closingCosts)}`
                    : `Deposit ${fmtInr(applied.deposit)}`}
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-emerald-500/12 border border-emerald-500/30 p-3.5 space-y-1.5">
              {applied.breakEven?.unavailable || applied.breakEven?.base === null ? (
                <div className="text-xs font-semibold text-amber-200">
                  Break-even unavailable — enter positive ticket, margin %, and operating days.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#36d67e]">
                      Break-even: ~{applied.breakEven.base} customers/day ({applied.operatingDays}
                      d/mo)
                    </span>
                    <span className="text-xs font-mono text-emerald-200">
                      Low {applied.breakEven.low} · Base {applied.breakEven.base} · High{' '}
                      {applied.breakEven.high}
                    </span>
                  </div>
                  <div className="text-[11px] text-emerald-300/80">
                    Whole customers rounded up · Range varies rent and avg ticket by ±20%.
                  </div>
                </>
              )}
            </div>

            {!activeLookup && legacySources.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span
                    className={`px-2.5 py-0.5 rounded-full border font-medium ${
                      CONFIDENCE_BADGE[applied.rent?.confidence] || CONFIDENCE_BADGE.none
                    }`}
                  >
                    Legacy sample evidence: {applied.rent?.confidence || 'none'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowLegacySources((s) => !s)}
                    className="text-[#36d67e] font-medium hover:underline cursor-pointer"
                  >
                    {showLegacySources ? 'Hide sources' : `Sources (${legacySources.length})`}
                  </button>
                </div>
                {showLegacySources && (
                  <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                    {legacySources.map((src, i) => (
                      <div
                        key={i}
                        className="rounded-lg bg-[#0d1017] border border-white/[0.08] p-2.5 text-xs space-y-0.5"
                      >
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noreferrer"
                          className="font-semibold text-[#36d67e] hover:underline block truncate"
                        >
                          {src.title}
                        </a>
                        <div className="text-[10.5px] text-gray-500">{src.domain}</div>
                        <div className="text-gray-300 line-clamp-2">{src.snippet}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: COMPETITORS */}
      {activeTab === 'competitors' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl bg-[#090b10] border border-white/[0.08] p-4">
              <div className="text-[11px] text-[#a9aeb5] uppercase tracking-wider font-semibold">
                Listings found
              </div>
              <div className="text-xl font-bold text-white font-mono mt-1">
                {zone.competitorCount || 0}
              </div>
              <div className="text-xs text-gray-400 mt-0.5">
                {zone.avgRating ? `${zone.avgRating}★ avg` : 'No avg rating'} · {lowRatedCount} rated
                &lt;4.0★
              </div>
            </div>

            <div className="rounded-xl bg-[#090b10] border border-white/[0.08] p-4">
              <div className="text-[11px] text-[#a9aeb5] uppercase tracking-wider font-semibold">
                Reviews across nearby competitors
              </div>
              <div className="text-xl font-bold text-white font-mono mt-1">
                {totalReviews.toLocaleString('en-IN')}
              </div>
              <div className="text-xs text-gray-400 mt-0.5">
                {zone.capped
                  ? 'Total may be understated due to 60-result query limits'
                  : 'Combined review count from indexed listings'}
              </div>
            </div>

            <div className="rounded-xl bg-[#090b10] border border-white/[0.08] p-4 flex flex-col justify-between gap-2">
              <div>
                <div className="text-[11px] text-[#a9aeb5] uppercase tracking-wider font-semibold">
                  Review sample
                </div>
                <div className="text-sm font-semibold text-white mt-1">
                  {insight
                    ? `${insight.places?.length || 0} businesses analyzed`
                    : canDeepCheck
                      ? 'Ready to analyze top 3 areas'
                      : 'Top 3 areas only'}
                </div>
              </div>
              {!insight && canDeepCheck && (
                <button
                  type="button"
                  disabled={isDeepChecking}
                  onClick={onRunDeepCheck}
                  className="studio-pill w-full py-1.5 px-3 text-xs font-medium cursor-pointer disabled:opacity-60"
                >
                  <span>{isDeepChecking ? 'Analyzing reviews…' : 'Analyze top 3 reviews'}</span>
                </button>
              )}
            </div>
          </div>

          {isDeepChecking ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 animate-pulse">
              <div className="h-24 bg-white/10 rounded-xl" />
              <div className="h-24 bg-white/10 rounded-xl" />
            </div>
          ) : insight ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              <div className="lg:col-span-7 rounded-xl bg-[#090b10] border border-white/[0.08] p-4 space-y-3">
                <div className="text-xs font-semibold text-white">
                  What customers mention in reviews
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] text-[#a9aeb5]">Common complaints</div>
                  {complaintEntries.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {complaintEntries.map((c) => {
                        const active = expandedTheme === c.theme;
                        return (
                          <button
                            key={c.theme}
                            type="button"
                            onClick={() => setExpandedTheme(active ? null : c.theme)}
                            className={`px-2.5 py-1 rounded-full text-xs font-medium border transition cursor-pointer ${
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
                    <p className="text-xs text-gray-400">
                      No recurring complaint themes found among &lt;4.3★ competitors here.
                    </p>
                  )}
                </div>

                {strengthEntries.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
                    <div className="text-[11px] text-[#a9aeb5]">What customers praise</div>
                    <div className="flex flex-wrap gap-1.5">
                      {strengthEntries.map((s) => {
                        const active = expandedTheme === s.theme;
                        return (
                          <button
                            key={s.theme}
                            type="button"
                            onClick={() => setExpandedTheme(active ? null : s.theme)}
                            className={`px-2.5 py-1 rounded-full text-xs border transition cursor-pointer ${
                              active
                                ? 'bg-[#36d67e] text-[#050507] border-[#36d67e] font-semibold'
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

                {expandedTheme && (
                  <div className="rounded-xl bg-[#050608] border border-white/[0.1] p-3 space-y-2 text-xs text-gray-200">
                    {(
                      complaintEntries.find((c) => c.theme === expandedTheme) ||
                      strengthEntries.find((s) => s.theme === expandedTheme)
                    )?.evidence.map((ev, idx) => {
                      const evMapsUrl = resolvePlaceMapsUrl(ev);
                      return (
                        <div key={`${ev.id}-${idx}`} className="space-y-0.5">
                          <div>
                            <span className="font-mono text-[11px] text-gray-400">
                              [{ev.placeName ? `${ev.placeName} · ` : ''}
                              {ev.rating}★]
                            </span>{' '}
                            &ldquo;{ev.text}&rdquo;
                          </div>
                          {evMapsUrl && (
                            <a
                              href={evMapsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#36d67e] hover:underline"
                            >
                              <span>Open {ev.placeName || 'business'} in Google Maps</span>
                              <span className="material-symbols-outlined text-[12px]">
                                open_in_new
                              </span>
                            </a>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {insight.places?.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
                    <div className="text-[11px] text-[#a9aeb5]">Reviewed businesses</div>
                    <div className="flex flex-wrap gap-1.5">
                      {insight.places.map((p) => {
                        const placeUrl = resolvePlaceMapsUrl(p);
                        return placeUrl ? (
                          <a
                            key={p.placeId || p.name}
                            href={placeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] bg-white/[0.05] hover:bg-white/[0.1] text-gray-200 border border-white/[0.1] transition"
                          >
                            <span className="truncate max-w-[180px]">{p.name}</span>
                            <span className="text-[#36d67e] material-symbols-outlined text-[12px]">
                              open_in_new
                            </span>
                          </a>
                        ) : (
                          <span
                            key={p.placeId || p.name}
                            className="px-2.5 py-1 rounded-full text-[11px] bg-white/[0.04] text-gray-300 border border-white/[0.08]"
                          >
                            {p.name}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 space-y-3">
                {insight.positioning && (
                  <div className="rounded-xl bg-emerald-500/12 border border-emerald-500/30 p-4 text-xs text-emerald-100 leading-relaxed">
                    <div className="font-semibold text-[#36d67e] mb-1">Positioning opportunity</div>
                    {insight.positioning}
                  </div>
                )}

                {priceMentions.length > 0 && (
                  <div className="rounded-xl bg-[#090b10] border border-white/[0.08] p-4 space-y-1.5">
                    <div className="text-xs font-semibold text-white">
                      Price mentions in reviews
                    </div>
                    <ul className="text-xs text-gray-300 space-y-1.5">
                      {priceMentions.slice(0, 4).map((pm, idx) => {
                        const pmUrl = resolvePlaceMapsUrl(pm);
                        return (
                          <li key={idx}>
                            • &ldquo;{pm.text}&rdquo;{' '}
                            {pmUrl ? (
                              <a
                                href={pmUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-0.5 text-[#36d67e] hover:underline"
                              >
                                <span>({pm.placeName})</span>
                                <span className="material-symbols-outlined text-[11px]">
                                  open_in_new
                                </span>
                              </a>
                            ) : (
                              <span className="text-gray-500">({pm.placeName})</span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-xl bg-[#090b10] border border-white/[0.08] p-4 text-xs text-[#a9aeb5]">
              {canDeepCheck
                ? 'Run "Analyze top 3 reviews" above to extract complaint themes, strengths, and positioning gaps for the top 3 neighborhoods.'
                : 'Review sampling is run on the top 3 neighborhoods only.'}
            </div>
          )}

          {/* Collapsible Full Competitor List */}
          <div className="rounded-xl bg-[#090b10] border border-white/[0.08] p-4 space-y-3">
            <button
              type="button"
              onClick={() => setShowPlaces((s) => !s)}
              className="w-full flex items-center justify-between text-xs font-semibold text-white hover:text-[#36d67e] cursor-pointer"
            >
              <span>
                View all competitors in {zone.name} ({zonePlaces.length})
              </span>
              <span className="text-[#36d67e]">{showPlaces ? 'Hide list' : 'Show list'}</span>
            </button>

            {showPlaces && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-72 overflow-y-auto pr-1">
                {zonePlaces.length === 0 ? (
                  <p className="text-xs text-gray-500 italic col-span-full">
                    No individual competitor records loaded for this neighborhood.
                  </p>
                ) : (
                  zonePlaces.map((p) => {
                    const mapsUrl = buildGoogleMapsPlaceUrl(p);
                    return (
                      <div
                        key={p.dataId || p.placeId || p.name}
                        className="rounded-lg bg-[#0d1017] border border-white/[0.08] p-2.5 text-xs space-y-1 flex flex-col justify-between"
                      >
                        <div className="space-y-0.5">
                          <div className="flex justify-between font-semibold text-white gap-2">
                            <span className="truncate">{p.name}</span>
                            <span className="shrink-0 text-[#36d67e] font-mono">
                              {p.rating ? `${p.rating}★` : '—'} ({p.reviewCount})
                            </span>
                          </div>
                          {p.category && (
                            <div className="text-[11px] text-[#b9abff] truncate">{p.category}</div>
                          )}
                          <div className="text-[11px] text-gray-400 truncate">{p.address}</div>
                        </div>
                        {mapsUrl && (
                          <div className="pt-1 border-t border-white/[0.06]">
                            <a
                              href={mapsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#36d67e] hover:underline"
                            >
                              <span>Open in Google Maps</span>
                              <span className="material-symbols-outlined text-[12px]">
                                open_in_new
                              </span>
                            </a>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
