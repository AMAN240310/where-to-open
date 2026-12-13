import { Fragment, useEffect, useMemo, useState } from 'react';
import L from 'leaflet';
import {
  Circle,
  CircleMarker,
  MapContainer,
  Marker,
  Pane,
  Popup,
  TileLayer,
  Tooltip,
  useMap,
} from 'react-leaflet';
import { answerGroundedQuestion } from '@where-to-open/shared/qa.js';
import { DEFAULT_WEIGHTS, score } from '@where-to-open/shared/score.js';
import { buildGoogleMapsPlaceUrl } from '../utils/mapsUrl.js';
import ZoneDetailPanel from './ZoneDetailPanel.jsx';

const VERDICT_THEME = {
  go: {
    stroke: '#34d399',
    fill: '#10b981',
    dot: 'bg-emerald-400',
  },
  maybe: {
    stroke: '#f59e0b',
    fill: '#f59e0b',
    dot: 'bg-amber-400',
  },
  avoid: {
    stroke: '#f43f5e',
    fill: '#fb7185',
    dot: 'bg-rose-500',
  },
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function getEvidenceLabel(zone) {
  if (!zone || zone.capped || zone.confidence === 'low') return 'Limited evidence';
  if (zone.confidence === 'medium') return 'Moderate evidence';
  return 'Strong evidence';
}

function summarizeZoneHeadline(zone) {
  if (!zone) return '';
  if (Array.isArray(zone.reasons) && zone.reasons.length > 0) {
    return zone.reasons[0];
  }
  const anchors = Object.values(zone.anchorCounts || {}).reduce((s, n) => s + (Number(n) || 0), 0);
  return `${anchors} nearby customer sources · ${zone.competitorCount || 0} competitors`;
}

function zoneVisualCenter(zone, zonePlaces) {
  if (!zone?.center) return { lat: 26.9124, lng: 75.7873 };
  const valid = (zonePlaces || []).filter(
    (p) => typeof p.lat === 'number' && typeof p.lng === 'number',
  );
  if (valid.length < 2 || !zone.bounds) return zone.center;

  const avgLat = valid.reduce((s, p) => s + p.lat, 0) / valid.length;
  const avgLng = valid.reduce((s, p) => s + p.lng, 0) / valid.length;
  const latPad = (zone.bounds.north - zone.bounds.south) * 0.14;
  const lngPad = (zone.bounds.east - zone.bounds.west) * 0.14;

  return {
    lat: clamp(
      zone.center.lat * 0.55 + avgLat * 0.45,
      zone.bounds.south + latPad,
      zone.bounds.north - latPad,
    ),
    lng: clamp(
      zone.center.lng * 0.55 + avgLng * 0.45,
      zone.bounds.west + lngPad,
      zone.bounds.east - lngPad,
    ),
  };
}

function zoneRadiusMeters(zone) {
  if (!zone?.bounds) return 2600;
  const latMeters = (zone.bounds.north - zone.bounds.south) * 111000;
  const lngMeters =
    (zone.bounds.east - zone.bounds.west) *
    111000 *
    Math.cos(((zone.center?.lat || 26.9) * Math.PI) / 180);
  const base = Math.max(700, Math.min(latMeters, lngMeters) * 0.48);
  const activity = Math.min(
    1,
    ((zone.competitorCount || 0) / 35 +
      Object.values(zone.anchorCounts || {}).reduce((s, n) => s + (Number(n) || 0), 0) / 25) /
      2,
  );
  return Math.round(base * (0.82 + activity * 0.34));
}

function createScoreIcon(zone, rankIdx, isSelected) {
  const scoreNum = Math.round(zone.score);
  const safeName = escapeHtml(zone.name || zone.id);
  const rankTag = `#${rankIdx + 1} `;
  const theme = VERDICT_THEME[zone.verdict] || VERDICT_THEME.maybe;

  return L.divIcon({
    className: 'zone-score-marker',
    html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);cursor:pointer;pointer-events:auto;">
      <div style="width:${isSelected ? 38 : 30}px;height:${isSelected ? 38 : 30}px;border-radius:999px;background:${isSelected ? '#b9abff' : '#17171b'};color:${isSelected ? '#020204' : '#f8fafc'};border:2px solid ${isSelected ? '#b9abff' : theme.stroke};display:flex;align-items:center;justify-content:center;font-size:${isSelected ? 14 : 12}px;font-weight:800;box-shadow:0 4px 14px rgba(0,0,0,0.65);line-height:1;">${scoreNum}</div>
      <div style="margin-top:4px;background:${isSelected ? '#b9abff' : 'rgba(17,17,22,0.92)'};color:${isSelected ? '#020204' : '#e2e8f0'};border:1px solid ${isSelected ? '#b9abff' : 'rgba(255,255,255,0.18)'};padding:2px 8px;border-radius:999px;font-size:10.5px;font-weight:700;white-space:nowrap;box-shadow:0 3px 10px rgba(0,0,0,0.55);max-width:165px;overflow:hidden;text-overflow:ellipsis;">${rankTag}${safeName}</div>
    </div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

function FitMapToBbox({ bbox, center }) {
  const map = useMap();
  useEffect(() => {
    if (bbox) {
      map.fitBounds(
        [
          [bbox.south, bbox.west],
          [bbox.north, bbox.east],
        ],
        { padding: [24, 24] },
      );
    } else if (center) {
      map.setView([center.lat, center.lng], 12);
    }
  }, [map, bbox, center]);
  return null;
}

export default function ResultsView({
  plan,
  rawZones,
  places,
  insightsByZone,
  costsByZone,
  propertyLookupsByKey = {},
  propertyErrorsByKey = {},
  propertyLoadingByKey = {},
  transactionModeByZone = {},
  costOverridesByZone = {},
  quoteOverridesByKey = {},
  bookmarks = [],
  onToggleBookmark,
  onChangeTransactionMode,
  onChangeCostOverrides,
  onChangeQuoteOverrides,
  selectedZoneId,
  scanId,
  canDeepCheck,
  isDeepChecking,
  isSubdividing,
  onRunDeepCheck,
  onRunPropertyLookup,
  onSubdivideZone,
  onSelectZone,
  onNewSearch,
  onBackToPlan,
  onToast,
}) {
  const initialAnchorWeights = useMemo(
    () =>
      Object.fromEntries(
        (plan?.anchors || []).map((a) => [a.label, Number(a.weight) || 0.5]),
      ),
    [plan],
  );

  const [weights, setWeights] = useState({
    ...DEFAULT_WEIGHTS,
    anchorWeights: initialAnchorWeights,
  });
  const [mapLayer, setMapLayer] = useState('map');
  const [showPins, setShowPins] = useState(true);
  const [showAllZones, setShowAllZones] = useState(false);
  const [showScoring, setShowScoring] = useState(false);
  const [showQa, setShowQa] = useState(false);
  const [qaInput, setQaInput] = useState('');
  const [qaResult, setQaResult] = useState(null);
  const [isQaLoading, setIsQaLoading] = useState(false);

  const rankedZones = useMemo(() => score(rawZones, weights), [rawZones, weights]);

  const placesByZone = useMemo(() => {
    const map = new Map();
    for (const p of places || []) {
      if (!p.zoneId) continue;
      if (!map.has(p.zoneId)) map.set(p.zoneId, []);
      map.get(p.zoneId).push(p);
    }
    return map;
  }, [places]);

  async function askQuestion(questionText) {
    const q = String(questionText || qaInput).trim();
    if (!q) return;
    setIsQaLoading(true);
    try {
      const compactPlaces = (places || []).map((p) => ({
        zoneId: p.zoneId,
        category: p.category,
        rating: p.rating,
        reviewCount: p.reviewCount,
        openLate: p.openLate,
      }));
      const compactInsights = Object.fromEntries(
        Object.entries(insightsByZone || {}).map(([zid, ins]) => [
          zid,
          {
            topComplaints: ins.topComplaints,
            topStrengths: ins.topStrengths,
            positioning: ins.positioning,
          },
        ]),
      );
      const res = await fetch('/api/qa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scanId,
          question: q,
          zones: rankedZones,
          places: compactPlaces,
          insightsByZone: compactInsights,
          costsByZone,
          plan,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setQaResult(data);
        return;
      }
      throw new Error(data.error || 'Q&A unavailable');
    } catch {
      const localFallback = answerGroundedQuestion({
        question: q,
        zones: rankedZones,
        places,
        insights: insightsByZone,
        costs: costsByZone,
        businessType: plan?.businessType || 'business',
      });
      setQaResult({
        ...localFallback,
        source: 'local-grounded',
      });
    } finally {
      setIsQaLoading(false);
    }
  }

  useEffect(() => {
    if (rankedZones.length > 0 && !rankedZones.some((z) => z.id === selectedZoneId)) {
      onSelectZone(rankedZones[0].id);
    }
  }, [rankedZones, selectedZoneId, onSelectZone]);

  if (!rawZones || rawZones.length === 0) {
    return (
      <div className="glass-slab rounded-2xl p-8 text-center space-y-3">
        <h2 className="text-lg font-semibold text-white">No neighborhoods returned</h2>
        <p className="text-sm text-[#a9aeb5]">
          Try expanding your area or adjusting competitor queries.
        </p>
        <button
          type="button"
          onClick={onBackToPlan}
          className="studio-pill px-5 py-2 text-sm font-medium cursor-pointer"
        >
          <span>Edit plan</span>
        </button>
      </div>
    );
  }

  const top3 = rankedZones.slice(0, 3);
  const visibleZones = showAllZones ? rankedZones : top3;
  const selectedRankIdx = Math.max(
    0,
    rankedZones.findIndex((z) => z.id === selectedZoneId),
  );
  const selectedZone = rankedZones[selectedRankIdx] || rankedZones[0];
  const center = plan?.center || rankedZones[0]?.center || { lat: 26.9124, lng: 75.7873 };
  const anchorEntries = Object.entries(weights.anchorWeights || {});
  const hasInsights = Object.keys(insightsByZone || {}).length > 0;
  const isTop3Selected = top3.some((z) => z.id === selectedZone?.id);

  function isZoneBookmarked(zone) {
    if (!zone) return false;
    return bookmarks.some(
      (b) =>
        b.zoneId === zone.id &&
        String(b.city || '').toLowerCase() === String(plan?.city || 'Area').toLowerCase(),
    );
  }

  const isSelectedBookmarked = isZoneBookmarked(selectedZone);

  return (
    <div className="space-y-4">
      {/* Compact Header */}
      <header className="glass-slab rounded-2xl px-4 py-3.5 sm:px-5 sm:py-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight capitalize">
              {plan?.businessType || 'Business'} in {plan?.city || 'Selected area'}
            </h1>
            <button
              type="button"
              onClick={onNewSearch}
              className="text-xs font-medium text-[#b9abff] hover:underline cursor-pointer"
            >
              Change city
            </button>
          </div>
          <p className="text-xs text-[#a9aeb5]">
            {rankedZones.length} neighborhoods scanned · {places.length} competitors indexed
            {plan?.operatingModel ? ` · ${plan.operatingModel}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canDeepCheck && (
            <button
              type="button"
              disabled={isDeepChecking || hasInsights}
              onClick={onRunDeepCheck}
              className={`inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-full transition cursor-pointer ${
                hasInsights
                  ? 'bg-[#b9abff]/12 text-[#b9abff] border border-[#b9abff]/35 cursor-default'
                  : 'studio-pill disabled:opacity-60'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[14px]">
                  {hasInsights ? 'check_circle' : 'reviews'}
                </span>
                <span>
                  {isDeepChecking
                    ? 'Analyzing reviews…'
                    : hasInsights
                      ? 'Reviews analyzed'
                      : 'Analyze top 3 reviews'}
                </span>
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowQa((s) => !s)}
            className={`inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-full border transition cursor-pointer ${
              showQa
                ? 'bg-[#b9abff]/16 text-[#b9abff] border-[#b9abff]/45'
                : 'bg-white/[0.04] hover:bg-white/[0.09] text-[#d5d8de] border-white/[0.1]'
            }`}
          >
            <span className="material-symbols-outlined text-[14px]">psychology</span>
            <span>Ask about this scan</span>
          </button>

          <button
            type="button"
            onClick={() => setShowScoring((s) => !s)}
            className={`inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-full border transition cursor-pointer ${
              showScoring
                ? 'bg-[#b9abff]/16 text-[#b9abff] border-[#b9abff]/45'
                : 'bg-white/[0.04] hover:bg-white/[0.09] text-[#d5d8de] border-white/[0.1]'
            }`}
          >
            <span className="material-symbols-outlined text-[14px]">sliders</span>
            <span>Scoring settings</span>
          </button>

          <button
            type="button"
            onClick={onBackToPlan}
            className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-full bg-white/[0.04] hover:bg-white/[0.09] text-[#d5d8de] border border-white/[0.1] cursor-pointer transition"
          >
            <span className="material-symbols-outlined text-[14px]">tune</span>
            <span>Edit plan</span>
          </button>

          <button
            type="button"
            onClick={async () => {
              let downloadReportPdf;
              try {
                // Loaded on demand so the PDF library stays out of the first page load.
                ({ downloadReportPdf } = await import('../utils/exportPdf.js'));
              } catch {
                onToast?.({
                  type: 'error',
                  title: 'PDF export failed',
                  message: 'Could not load the PDF tool. Refresh the page and try again.',
                });
                return;
              }
              downloadReportPdf({
                plan,
                rankedZones,
                insightsByZone,
                costsByZone,
                focusZoneId: selectedZone?.id,
              });
              onToast?.({
                type: 'success',
                title: 'PDF Exported',
                message: `1-page report downloaded for ${plan?.city || 'selected area'}.`,
              });
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-1.5 rounded-full bg-[#e6e6eb] text-[#050507] hover:bg-white cursor-pointer transition"
          >
            <span className="material-symbols-outlined text-[14px]">download</span>
            <span>Export PDF</span>
          </button>
        </div>
      </header>

      {/* Collapsible Grounded Q&A */}
      {showQa && (
        <section className="glass-slab rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-semibold text-white">Ask about this scan</h2>
              <p className="text-[11px] text-[#a9aeb5]">
                Answers are grounded in your cached scan data, reviews, and entered quotes.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowQa(false)}
              className="text-xs text-[#a9aeb5] hover:text-white cursor-pointer"
            >
              Close
            </button>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              askQuestion(qaInput);
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <input
              type="text"
              value={qaInput}
              onChange={(e) => setQaInput(e.target.value)}
              placeholder="Ask about competition, customer complaints, rents, or late-night gaps…"
              className="flex-1 rounded-xl bg-[#09090c] border border-white/[0.12] px-3.5 py-2 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-[#b9abff]/60"
            />
            <button
              type="submit"
              disabled={isQaLoading}
              className="studio-pill px-5 py-2 text-xs font-medium cursor-pointer shrink-0"
            >
              <span>{isQaLoading ? 'Checking…' : 'Ask'}</span>
            </button>
          </form>
          {qaResult && (
            <div className="rounded-xl bg-[#09090c]/95 border border-white/[0.1] p-3.5 text-xs text-gray-200 space-y-2 leading-relaxed">
              <p>{qaResult.answer}</p>
              {qaResult.citedZoneIds?.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[10px] text-[#a9aeb5]">Referenced:</span>
                  {qaResult.citedZoneIds.map((zid) => {
                    const z = rankedZones.find((item) => item.id === zid);
                    return (
                      <button
                        key={zid}
                        type="button"
                        onClick={() => onSelectZone(zid)}
                        className="text-[11px] px-2.5 py-0.5 rounded-full bg-[#b9abff]/12 text-[#b9abff] border border-[#b9abff]/30 hover:bg-[#b9abff]/20 cursor-pointer transition"
                      >
                        {z ? z.name : zid}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Collapsible Scoring Settings */}
      {showScoring && (
        <section className="glass-slab rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-semibold text-white">Scoring settings</h2>
              <p className="text-[11px] text-[#a9aeb5]">
                Adjust how customer sources, competitor reviews, and competition intensity weight the ranking.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() =>
                  setWeights({ ...DEFAULT_WEIGHTS, anchorWeights: initialAnchorWeights })
                }
                className="text-[11px] font-semibold text-[#b9abff] hover:underline uppercase tracking-wider cursor-pointer"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={() => setShowScoring(false)}
                className="text-xs text-[#a9aeb5] hover:text-white cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {anchorEntries.map(([label, val]) => (
              <label key={label} className="block space-y-1.5 text-xs">
                <div className="flex justify-between text-gray-200 font-medium">
                  <span className="capitalize">{label.replace(/_/g, ' ')}</span>
                  <span className="font-mono text-[#b9abff] font-bold">
                    {Math.round(val * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={val}
                  onChange={(e) => {
                    const nextVal = Number(e.target.value);
                    setWeights((w) => ({
                      ...w,
                      anchorWeights: { ...w.anchorWeights, [label]: nextVal },
                    }));
                  }}
                  className="w-full glass-slider cursor-pointer"
                />
              </label>
            ))}

            <label className="block space-y-1.5 text-xs">
              <div className="flex justify-between text-gray-200 font-medium">
                <span>Customer sources vs reviews</span>
                <span className="font-mono text-[#b9abff] font-bold">
                  {Math.round(weights.anchorDemandWeight * 100)}%
                </span>
              </div>
              <input
                type="range"
                min="0.1"
                max="0.9"
                step="0.05"
                value={weights.anchorDemandWeight}
                onChange={(e) => {
                  const a = Number(e.target.value);
                  setWeights((w) => ({
                    ...w,
                    anchorDemandWeight: a,
                    provenDemandWeight: Number((1 - a).toFixed(2)),
                  }));
                }}
                className="w-full glass-slider cursor-pointer"
              />
            </label>

            <label className="block space-y-1.5 text-xs">
              <div className="flex justify-between text-gray-200 font-medium">
                <span>Competition penalty</span>
                <span className="font-mono text-rose-400 font-bold">
                  {Math.round(weights.competitionPenalty * 100)}%
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="0.85"
                step="0.05"
                value={weights.competitionPenalty}
                onChange={(e) =>
                  setWeights((w) => ({ ...w, competitionPenalty: Number(e.target.value) }))
                }
                className="w-full glass-slider cursor-pointer"
              />
            </label>
          </div>
        </section>
      )}

      {/* Primary 2-Column Layout: Shortlisted Neighborhoods + Map */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Shortlisted Neighborhoods (Mobile first, Desktop left column) */}
        <section className="order-1 lg:col-span-5 glass-slab rounded-2xl p-4 flex flex-col justify-between gap-3">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-white">Shortlisted neighborhoods</h2>
                <p className="text-[11px] text-[#a9aeb5]">
                  Select an area to inspect evidence, costs, and local competitors below.
                </p>
              </div>
              <span className="text-[11px] font-mono text-[#a9aeb5] shrink-0">
                {showAllZones
                  ? `All ${rankedZones.length}`
                  : `Top ${Math.min(3, rankedZones.length)} of ${rankedZones.length}`}
              </span>
            </div>

            <div className="space-y-2.5">
              {visibleZones.map((zone) => {
                const rankIdx = rankedZones.findIndex((item) => item.id === zone.id);
                const active = selectedZone?.id === zone.id;
                const evidence = getEvidenceLabel(zone);
                const bookmarked = isZoneBookmarked(zone);
                const summary = summarizeZoneHeadline(zone);

                return (
                  <div
                    key={zone.id}
                    className={`rounded-xl border transition flex items-start gap-2.5 p-3.5 ${
                      active
                        ? 'shortlist-card-active'
                        : 'border-white/[0.08] bg-[#090b10]/85 hover:bg-[#10131c] hover:border-white/[0.18]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectZone(zone.id)}
                      className="flex-1 min-w-0 text-left flex items-start gap-3 cursor-pointer"
                    >
                      <span
                        className={`w-7 h-7 rounded-full text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5 ${
                          rankIdx === 0
                            ? 'bg-[#e6e6eb] text-[#050507]'
                            : active
                              ? 'bg-[#b9abff] text-[#050507]'
                              : 'bg-white/10 text-gray-200'
                        }`}
                      >
                        {rankIdx + 1}
                      </span>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-bold text-white truncate">{zone.name}</span>
                          <span className="text-xs font-mono font-bold text-[#e6e6eb] shrink-0">
                            Score {Math.round(zone.score)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span
                            className={`px-2 py-0.5 rounded-full border ${
                              evidence === 'Limited evidence'
                                ? 'bg-amber-500/12 text-amber-200 border-amber-500/30'
                                : evidence === 'Moderate evidence'
                                  ? 'bg-white/[0.06] text-gray-200 border-white/[0.12]'
                                  : 'bg-emerald-500/12 text-[#36d67e] border-emerald-500/30'
                            }`}
                          >
                            {evidence}
                          </span>
                          {zone.openLateGap && (
                            <span className="px-2 py-0.5 rounded-full bg-violet-500/12 text-violet-200 border border-violet-500/30">
                              Late-night gap
                            </span>
                          )}
                        </div>
                        <p className="text-[11.5px] text-[#b4b9c2] leading-snug line-clamp-2">
                          {summary}
                        </p>
                      </div>
                    </button>

                    {onToggleBookmark && (
                      <button
                        type="button"
                        onClick={() => onToggleBookmark(zone)}
                        title={bookmarked ? 'Remove saved neighborhood' : 'Save neighborhood'}
                        className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 transition cursor-pointer ${
                          bookmarked
                            ? 'bg-[#b9abff]/15 border-[#b9abff]/55 text-[#b9abff]'
                            : 'bg-white/[0.04] border-white/[0.1] text-[#a9aeb5] hover:text-white'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[15px]">
                          {bookmarked ? 'bookmark_added' : 'bookmark_add'}
                        </span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {rankedZones.length > 3 && (
            <button
              type="button"
              onClick={() => setShowAllZones((s) => !s)}
              className="w-full rounded-xl border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.09] py-2 px-3 text-xs font-semibold text-[#e6e6eb] transition cursor-pointer"
            >
              {showAllZones
                ? 'Show top 3 only'
                : `View all ${rankedZones.length} neighborhoods`}
            </button>
          )}
        </section>

        {/* Map (Mobile second, Desktop right column) */}
        <section className="order-2 lg:col-span-7">
          <div className="relative bg-[#060912] rounded-2xl border border-white/[0.1] shadow-2xl overflow-hidden h-[420px] sm:h-[480px] lg:h-full lg:min-h-[480px]">
            <div className="absolute top-3 right-3 z-[1001] inline-flex rounded-full bg-[#0d0d11]/92 backdrop-blur-xl shadow-lg border border-white/[0.14] p-1 text-xs">
              {[
                ['map', 'Street'],
                ['dark', 'Dark'],
                ['satellite', 'Satellite'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setMapLayer(key)}
                  className={`px-3 py-1 rounded-full font-semibold transition cursor-pointer ${
                    mapLayer === key
                      ? 'bg-[#e6e6eb] text-[#050507]'
                      : 'text-[#a9aeb5] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="absolute bottom-3 left-3 z-[1001] flex flex-wrap items-center gap-3 rounded-full bg-[#0d0d11]/92 backdrop-blur-xl shadow-lg border border-white/[0.12] px-3.5 py-1.5 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-gray-200">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                Top tier
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium text-gray-200">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                Mid tier
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium text-gray-200">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                Lower fit
              </span>
              <label className="inline-flex items-center gap-1.5 border-l border-white/[0.12] pl-3 text-gray-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showPins}
                  onChange={(e) => setShowPins(e.target.checked)}
                  className="accent-[#b9abff]"
                />
                <span>Shop pins ({places.length})</span>
              </label>
            </div>

            <MapContainer
              center={[center.lat, center.lng]}
              zoom={12}
              preferCanvas={true}
              className="h-full w-full"
            >
              {mapLayer === 'dark' ? (
                <TileLayer
                  key="carto-dark"
                  attribution="&copy; OpenStreetMap &copy; CARTO"
                  url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
                />
              ) : mapLayer === 'map' ? (
                <TileLayer
                  key="osm-street"
                  attribution="&copy; OpenStreetMap contributors"
                  url="https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png"
                />
              ) : (
                <TileLayer
                  key="google-sat-hybrid"
                  attribution="&copy; Google"
                  subdomains={['0', '1', '2', '3']}
                  url="https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}"
                />
              )}

              <FitMapToBbox bbox={plan?.bbox} center={center} />

              <Pane name="zone-halos" style={{ zIndex: 350 }}>
                {rankedZones.map((zone) => {
                  const theme = VERDICT_THEME[zone.verdict] || VERDICT_THEME.maybe;
                  const isSelected = selectedZone?.id === zone.id;
                  const radius = zoneRadiusMeters(zone);
                  const visualCenter = zoneVisualCenter(zone, placesByZone.get(zone.id));

                  return (
                    <Fragment key={zone.id}>
                      <Circle
                        center={[visualCenter.lat, visualCenter.lng]}
                        radius={Math.round(radius * 1.18)}
                        pathOptions={{
                          stroke: false,
                          fillColor: theme.fill,
                          fillOpacity: isSelected ? 0.2 : 0.1,
                        }}
                        eventHandlers={{
                          click: () => onSelectZone(zone.id),
                        }}
                      />
                      <Circle
                        center={[visualCenter.lat, visualCenter.lng]}
                        radius={radius}
                        pathOptions={{
                          color: isSelected ? '#b9abff' : theme.stroke,
                          fillColor: theme.fill,
                          fillOpacity: isSelected ? 0.28 : 0.16,
                          weight: isSelected ? 2.5 : 1.25,
                          dashArray: isSelected ? undefined : '4 4',
                        }}
                        eventHandlers={{
                          click: () => onSelectZone(zone.id),
                        }}
                      >
                        <Tooltip>
                          <div className="text-xs">
                            <div className="font-semibold">{zone.name}</div>
                            <div>
                              Opportunity score {Math.round(zone.score)} · {getEvidenceLabel(zone)} ·{' '}
                              {zone.competitorCount} competitors
                            </div>
                          </div>
                        </Tooltip>
                      </Circle>
                    </Fragment>
                  );
                })}
              </Pane>

              <Pane name="competitor-pins" style={{ zIndex: 420 }}>
                {showPins &&
                  places
                    .filter((p) => typeof p.lat === 'number' && typeof p.lng === 'number')
                    .map((p) => (
                      <CircleMarker
                        key={p.dataId || p.placeId || `${p.name}-${p.lat}-${p.lng}`}
                        center={[p.lat, p.lng]}
                        radius={3.8}
                        pathOptions={{
                          color: '#020204',
                          fillColor: '#b9abff',
                          fillOpacity: 0.85,
                          weight: 0.9,
                        }}
                      >
                        <Popup>
                          <div className="text-xs space-y-1 max-w-[220px]">
                            <div className="font-semibold text-white">{p.name}</div>
                            {p.category && (
                              <div className="text-[11px] text-[#b9abff] font-medium">
                                {p.category}
                              </div>
                            )}
                            <div className="text-gray-200">
                              {p.rating ? `${p.rating}★` : 'No rating'} ({p.reviewCount} reviews)
                            </div>
                            <div className="text-gray-400">{p.address}</div>
                            {(() => {
                              const mapsUrl = buildGoogleMapsPlaceUrl(p);
                              return mapsUrl ? (
                                <a
                                  href={mapsUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 pt-0.5 text-[11px] font-semibold text-[#36d67e] hover:underline"
                                >
                                  <span>Open in Google Maps</span>
                                  <span className="material-symbols-outlined text-[12px]">
                                    open_in_new
                                  </span>
                                </a>
                              ) : null;
                            })()}
                          </div>
                        </Popup>
                      </CircleMarker>
                    ))}
              </Pane>

              <Pane name="zone-labels" style={{ zIndex: 620 }}>
                {rankedZones.map((zone, rankIdx) => {
                  const isSelected = selectedZone?.id === zone.id;
                  const visualCenter = zoneVisualCenter(zone, placesByZone.get(zone.id));
                  return (
                    <Marker
                      key={`lbl-${zone.id}`}
                      position={[visualCenter.lat, visualCenter.lng]}
                      icon={createScoreIcon(zone, rankIdx, isSelected)}
                      zIndexOffset={isSelected ? 1000 : 100 - rankIdx}
                      eventHandlers={{
                        click: () => onSelectZone(zone.id),
                      }}
                    />
                  );
                })}
              </Pane>
            </MapContainer>
          </div>
        </section>
      </div>

      {/* Full-Width Horizontal Selected Neighborhood Details Below Map & Shortlist */}
      <section className="w-full">
        <ZoneDetailPanel
          zone={selectedZone}
          rank={selectedRankIdx + 1}
          totalZones={rankedZones.length}
          plan={plan}
          places={places}
          scanId={scanId}
          isBookmarked={isSelectedBookmarked}
          onToggleBookmark={() => selectedZone && onToggleBookmark?.(selectedZone)}
          insight={selectedZone ? insightsByZone?.[selectedZone.id] : null}
          cost={selectedZone ? costsByZone?.[selectedZone.id] : null}
          costDefaults={plan?.costDefaults}
          propertyLookupsByKey={propertyLookupsByKey}
          propertyErrorsByKey={propertyErrorsByKey}
          propertyLoadingByKey={propertyLoadingByKey}
          transactionMode={
            selectedZone ? transactionModeByZone?.[selectedZone.id] || 'lease' : 'lease'
          }
          costOverrides={selectedZone ? costOverridesByZone?.[selectedZone.id] || {} : {}}
          quoteOverridesByKey={quoteOverridesByKey}
          onChangeTransactionMode={onChangeTransactionMode}
          onChangeCostOverrides={onChangeCostOverrides}
          onChangeQuoteOverrides={onChangeQuoteOverrides}
          canDeepCheck={canDeepCheck && isTop3Selected}
          canSubdivide={canDeepCheck}
          isDeepChecking={isDeepChecking}
          isSubdividing={isSubdividing}
          onRunDeepCheck={onRunDeepCheck}
          onRunPropertyLookup={onRunPropertyLookup}
          onSubdivideZone={onSubdivideZone}
        />
      </section>
    </div>
  );
}
