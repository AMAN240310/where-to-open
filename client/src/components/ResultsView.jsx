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
import { downloadReportPdf } from '../utils/exportPdf.js';
import ZoneDetailPanel from './ZoneDetailPanel.jsx';

const VERDICT_THEME = {
  go: {
    stroke: '#00f090',
    fill: '#00e388',
    badge: 'bg-[#00f090] text-[#00210f] shadow-[0_0_16px_rgba(0,240,144,0.45)]',
    pill: 'bg-emerald-500/15 text-[#00f090] border-emerald-500/35',
    potential: 'High Potential',
  },
  maybe: {
    stroke: '#f59e0b',
    fill: '#f59e0b',
    badge: 'bg-amber-400 text-amber-950',
    pill: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
    potential: 'Moderate',
  },
  avoid: {
    stroke: '#f43f5e',
    fill: '#fb7185',
    badge: 'bg-rose-500 text-white',
    pill: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
    potential: 'Weak Fit',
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
      Object.values(zone.anchorCounts || {}).reduce((s, n) => s + (Number(n) || 0), 0) /
        25) /
      2,
  );
  return Math.round(base * (0.82 + activity * 0.34));
}

function createScoreIcon(zone, rankIdx, isSelected) {
  const scoreNum = Math.round(zone.score);
  const safeName = escapeHtml(zone.name || zone.id);
  const rankTag = rankIdx < 3 ? `#${rankIdx + 1} ` : '';
  const lateBadge = zone.openLateGap ? ' 🌙' : '';
  const theme = VERDICT_THEME[zone.verdict] || VERDICT_THEME.maybe;

  return L.divIcon({
    className: 'zone-score-marker',
    html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);cursor:pointer;pointer-events:auto;">
      <div style="width:${isSelected ? 40 : 32}px;height:${isSelected ? 40 : 32}px;border-radius:999px;background:${isSelected ? '#00f090' : '#0b0e14'};color:${isSelected ? '#00210f' : '#f8fafc'};border:2px solid ${isSelected ? '#00f090' : theme.stroke};display:flex;align-items:center;justify-content:center;font-size:${isSelected ? 15 : 13}px;font-weight:800;box-shadow:0 4px 16px rgba(0,0,0,0.65);line-height:1;">${scoreNum}</div>
      <div style="margin-top:4px;background:${isSelected ? '#00f090' : 'rgba(11,14,20,0.92)'};color:${isSelected ? '#00210f' : '#e2e8f0'};border:1px solid ${isSelected ? '#00f090' : 'rgba(255,255,255,0.18)'};padding:2px 8px;border-radius:999px;font-size:10.5px;font-weight:700;white-space:nowrap;box-shadow:0 3px 10px rgba(0,0,0,0.55);max-width:165px;overflow:hidden;text-overflow:ellipsis;">${rankTag}${safeName}${lateBadge}</div>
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
  selectedZoneId,
  scanId,
  canDeepCheck,
  isDeepChecking,
  isCostLoading,
  isSubdividing,
  onRunDeepCheck,
  onRunCosts,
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
  const [mapLayer, setMapLayer] = useState('dark');
  const [showPins, setShowPins] = useState(true);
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
      <div className="bg-[#0e1118]/90 rounded-2xl border border-white/[0.1] p-8 text-center space-y-3">
        <h2 className="text-lg font-semibold text-white">No zones returned</h2>
        <p className="text-sm text-gray-400">
          Try expanding your area or adjusting competitor queries.
        </p>
        <button
          type="button"
          onClick={onBackToPlan}
          className="px-4 py-2 rounded-xl bg-[#00f090] text-[#00210f] text-sm font-bold cursor-pointer"
        >
          Edit Plan
        </button>
      </div>
    );
  }

  const top3 = rankedZones.slice(0, 3);
  const selectedZone = rankedZones.find((z) => z.id === selectedZoneId) || rankedZones[0];
  const center = plan?.center || rankedZones[0]?.center || { lat: 26.9124, lng: 75.7873 };
  const anchorEntries = Object.entries(weights.anchorWeights || {});
  const hasInsights = Object.keys(insightsByZone || {}).length > 0;
  const hasCosts = Object.keys(costsByZone || {}).length > 0;
  const isTop3Selected = top3.some((z) => z.id === selectedZone?.id);

  return (
    <div className="space-y-4">
      {/* Priority Zone Candidates Strip */}
      <div className="bg-[#11131a]/85 backdrop-blur-2xl rounded-2xl border border-white/[0.09] shadow-xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[#00f090] text-[18px]">
              military_tech
            </span>
            <span className="text-xs font-bold uppercase tracking-wider text-white">
              Priority Zone Candidates
            </span>
            <span className="text-[11px] text-gray-400 hidden sm:inline">
              (Algorithmic Triangulation)
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canDeepCheck && (
              <>
                <button
                  type="button"
                  disabled={isDeepChecking || hasInsights}
                  onClick={onRunDeepCheck}
                  className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-3 py-1 rounded-full transition cursor-pointer ${
                    hasInsights
                      ? 'bg-emerald-500/15 text-[#00f090] border border-emerald-500/35 cursor-default'
                      : 'bg-violet-600 text-white hover:bg-violet-500 disabled:opacity-60'
                  }`}
                >
                  <span className="material-symbols-outlined text-[14px]">
                    {hasInsights ? 'check_circle' : 'reviews'}
                  </span>
                  <span>
                    {isDeepChecking
                      ? 'Analyzing reviews…'
                      : hasInsights
                        ? 'Reviews Analyzed'
                        : 'Analyze Top 3 Reviews'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={isCostLoading || hasCosts}
                  onClick={onRunCosts}
                  className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-3 py-1 rounded-full transition cursor-pointer ${
                    hasCosts
                      ? 'bg-emerald-500/15 text-[#00f090] border border-emerald-500/35 cursor-default'
                      : 'bg-white/10 text-gray-200 hover:bg-white/15 border border-white/15 disabled:opacity-60'
                  }`}
                >
                  <span className="material-symbols-outlined text-[14px]">
                    {hasCosts ? 'price_check' : 'payments'}
                  </span>
                  <span>
                    {isCostLoading
                      ? 'Looking up rent…'
                      : hasCosts
                        ? 'Rent Lookup Ready'
                        : 'Lookup Rent (Top 3)'}
                  </span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onBackToPlan}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-gray-300 hover:text-white px-3 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] cursor-pointer transition"
            >
              <span className="material-symbols-outlined text-[13px]">tune</span>
              <span>Edit Plan</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {top3.map((zone, idx) => {
            const theme = VERDICT_THEME[zone.verdict] || VERDICT_THEME.maybe;
            const active = selectedZone?.id === zone.id;
            return (
              <button
                key={zone.id}
                type="button"
                onClick={() => onSelectZone(zone.id)}
                className={`relative overflow-hidden flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition cursor-pointer ${
                  active
                    ? 'border-[#00f090]/60 bg-gradient-to-r from-[#00f090]/12 via-[#151922] to-[#151922] shadow-[0_0_24px_rgba(0,240,144,0.12)]'
                    : 'border-white/[0.08] bg-[#151822]/85 hover:bg-[#191d29] hover:border-white/[0.16]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-8 h-8 rounded-full text-xs font-extrabold flex items-center justify-center shrink-0 ${
                      idx === 0
                        ? 'bg-[#00f090] text-[#00210f] shadow-[0_0_12px_rgba(0,240,144,0.45)]'
                        : 'bg-white/10 text-gray-200'
                    }`}
                  >
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-bold text-white truncate">{zone.name}</span>
                      {idx === 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#00f090]/15 text-[#00f090] text-[10px] font-bold shrink-0">
                          #1
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-gray-400">
                      Score: <strong className="text-white">{Math.round(zone.score)}</strong> ·{' '}
                      <span className="text-gray-300">{theme.potential}</span>
                    </div>
                  </div>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-[11px] font-bold uppercase shrink-0 ${theme.badge}`}
                >
                  {zone.verdict}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3-Column Scouting Cockpit */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Sidebar */}
        <aside className="lg:col-span-3 space-y-3.5">
          <div className="bg-[#11131a]/85 backdrop-blur-xl rounded-2xl border border-white/[0.09] p-4 space-y-2">
            <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-gray-400 font-semibold">
              <span>Active Search Scope</span>
              <span className="material-symbols-outlined text-[15px] text-[#00f090]">
                search_insights
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-full bg-[#080a0f] border border-white/[0.08] px-3.5 py-2">
              <span className="text-xs font-semibold text-white capitalize truncate">
                {plan?.businessType} in {plan?.city}
              </span>
              <button
                type="button"
                onClick={onNewSearch}
                title="Start a new search"
                className="text-gray-400 hover:text-rose-400 font-bold text-sm cursor-pointer"
              >
                ×
              </button>
            </div>
          </div>

          <div className="bg-[#11131a]/85 backdrop-blur-xl rounded-2xl border border-white/[0.09] p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Demand Weights</h3>
              <button
                type="button"
                onClick={() =>
                  setWeights({ ...DEFAULT_WEIGHTS, anchorWeights: initialAnchorWeights })
                }
                className="text-[11px] font-semibold text-[#00f090] hover:underline uppercase tracking-wider cursor-pointer"
              >
                Reset
              </button>
            </div>

            {anchorEntries.map(([label, val]) => (
              <label key={label} className="block space-y-1.5 text-xs">
                <div className="flex justify-between text-gray-200 font-medium">
                  <span className="capitalize">{label.replace(/_/g, ' ')}</span>
                  <span className="font-mono text-[#00f090] font-bold">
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
                  className="w-full neon-slider cursor-pointer"
                />
              </label>
            ))}

            <label className="block space-y-1.5 text-xs">
              <div className="flex justify-between text-gray-200 font-medium">
                <span>Anchor vs Reviews</span>
                <span className="font-mono text-[#00f090] font-bold">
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
                className="w-full neon-slider cursor-pointer"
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
                className="w-full neon-slider cursor-pointer"
              />
            </label>

            <button
              type="button"
              onClick={() => {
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
                  message: `1-page executive dossier downloaded for ${plan?.city || 'selected area'}.`,
                });
              }}
              className="w-full mt-1 rounded-full bg-gradient-to-r from-[#00c978] to-[#00f090] hover:brightness-110 text-[#00210f] font-bold py-2.5 px-4 text-xs flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(0,240,144,0.28)] transition cursor-pointer"
            >
              <span className="material-symbols-outlined text-[17px]">download</span>
              <span>Download 1-Page PDF</span>
            </button>
          </div>

          <div className="rounded-2xl border border-white/[0.08] bg-[#11131a]/65 p-4 text-xs text-gray-300 space-y-1.5">
            <div className="font-semibold text-white flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[#00f090] text-[16px]">
                analytics
              </span>
              <span>How Zones are Ranked</span>
            </div>
            <ul className="text-[11px] text-gray-400 space-y-1 leading-snug list-disc pl-4">
              <li>
                <strong className="text-gray-200">Demand (0–100):</strong>{' '}
                {Math.round(weights.anchorDemandWeight * 100)}% nearby anchors (√count) +{' '}
                {Math.round(weights.provenDemandWeight * 100)}% proven reviews (log scale).
              </li>
              <li>
                <strong className="text-gray-200">Competition penalty:</strong> Crowded zones lose
                up to {Math.round(weights.competitionPenalty * 100)}%.
              </li>
              <li>
                <strong className="text-gray-200">Quality gap boost:</strong> Zones with more
                &lt;4.0★ rivals score higher.
              </li>
              <li>
                <strong className="text-gray-200">Verdict:</strong> Top ⅓ Go, mid ⅓ Maybe, bottom ⅓
                or zero-anchor Avoid.
              </li>
            </ul>
          </div>
        </aside>

        {/* Center Real Map + Zones Switcher + Grounded Q&A */}
        <section className="lg:col-span-6 space-y-3">
          <div className="relative bg-[#080a0f] rounded-2xl border border-white/[0.1] shadow-2xl overflow-hidden h-[540px]">
            {/* Map Layer Toggle (placed above Leaflet controls at top-right) */}
            <div className="absolute top-3 right-3 z-[1001] inline-flex rounded-full bg-[#0b0e16]/92 backdrop-blur-xl shadow-lg border border-white/[0.14] p-1 text-xs">
              {[
                ['dark', 'Dark Vector'],
                ['map', 'Street'],
                ['satellite', 'Google Satellite'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setMapLayer(key)}
                  className={`px-3 py-1 rounded-full font-semibold transition cursor-pointer ${
                    mapLayer === key
                      ? 'bg-[#00f090] text-[#00210f]'
                      : 'text-gray-300 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Bottom Legend */}
            <div className="absolute bottom-3 left-3 z-[1001] flex flex-wrap items-center gap-3 rounded-full bg-[#0b0e16]/92 backdrop-blur-xl shadow-lg border border-white/[0.12] px-3.5 py-1.5 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-gray-200">
                <span className="w-2.5 h-2.5 rounded-full bg-[#00f090] shadow-[0_0_8px_#00f090]" />
                Go
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium text-gray-200">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400" /> Maybe
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium text-gray-200">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500" /> Avoid
              </span>
              <label className="inline-flex items-center gap-1.5 border-l border-white/[0.12] pl-3 text-gray-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showPins}
                  onChange={(e) => setShowPins(e.target.checked)}
                  className="accent-[#00f090]"
                />
                <span>Pins ({places.length})</span>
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
                          fillOpacity: isSelected ? 0.2 : 0.11,
                        }}
                        eventHandlers={{
                          click: () => onSelectZone(zone.id),
                        }}
                      />
                      <Circle
                        center={[visualCenter.lat, visualCenter.lng]}
                        radius={radius}
                        pathOptions={{
                          color: isSelected ? '#00f090' : theme.stroke,
                          fillColor: theme.fill,
                          fillOpacity: isSelected ? 0.3 : 0.18,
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
                              Score {Math.round(zone.score)} · {zone.verdict.toUpperCase()} ·{' '}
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
                        radius={3.2}
                        pathOptions={{
                          color: '#040507',
                          fillColor: '#00f090',
                          fillOpacity: 0.78,
                          weight: 0.75,
                        }}
                      >
                        <Popup>
                          <div className="text-xs space-y-0.5 max-w-[210px]">
                            <div className="font-semibold text-white">{p.name}</div>
                            {p.category && (
                              <div className="text-[11px] text-[#00f090] font-medium">
                                {p.category}
                              </div>
                            )}
                            <div className="text-gray-200">
                              {p.rating ? `${p.rating}★` : 'No rating'} ({p.reviewCount} reviews)
                            </div>
                            <div className="text-gray-400">{p.address}</div>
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

          {/* All zones quick switcher */}
          <div className="bg-[#11131a]/85 backdrop-blur-xl rounded-2xl border border-white/[0.09] p-3.5">
            <div className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-2">
              All Ranked Zones ({rankedZones.length})
            </div>
            <div className="flex flex-wrap gap-1.5">
              {rankedZones.map((z, idx) => {
                const theme = VERDICT_THEME[z.verdict] || VERDICT_THEME.maybe;
                const active = selectedZone?.id === z.id;
                return (
                  <button
                    key={z.id}
                    type="button"
                    onClick={() => onSelectZone(z.id)}
                    className={`px-2.5 py-1 rounded-full text-xs border font-medium transition cursor-pointer ${
                      active
                        ? 'bg-white text-[#050505] border-white font-bold'
                        : `${theme.pill} hover:brightness-110`
                    }`}
                  >
                    #{idx + 1} {z.name} ({Math.round(z.score)})
                    {z.openLateGap ? ' 🌙' : ''}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Grounded Q&A */}
          <div className="bg-[#11131a]/85 backdrop-blur-xl rounded-2xl border border-white/[0.09] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-white flex items-center gap-1.5">
                <span className="material-symbols-outlined text-violet-400 text-[16px]">
                  psychology
                </span>
                <span>Ask About These Zones (Grounded Q&amp;A)</span>
              </div>
              <span className="text-[10px] text-gray-400">Cached data only</span>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                askQuestion(qaInput);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={qaInput}
                onChange={(e) => setQaInput(e.target.value)}
                placeholder="e.g. What restaurant type best fits #1?"
                className="flex-1 rounded-xl bg-[#080a0f] border border-white/[0.12] px-3 py-2 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-[#00f090]"
              />
              <button
                type="submit"
                disabled={isQaLoading}
                className="px-4 py-2 rounded-xl bg-[#00f090] hover:brightness-110 disabled:opacity-50 text-[#00210f] text-xs font-bold cursor-pointer"
              >
                {isQaLoading ? '…' : 'Ask'}
              </button>
            </form>
            <div className="flex flex-wrap gap-1.5">
              {[
                'What type best fits #1?',
                'Which zone has the least competition?',
                'Where is there a late-night gap?',
                'What do customers complain about?',
              ].map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => {
                    setQaInput(q);
                    askQuestion(q);
                  }}
                  className="text-[11px] px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-gray-200 cursor-pointer transition"
                >
                  {q}
                </button>
              ))}
            </div>
            {qaResult && (
              <div className="rounded-xl bg-[#080a0f]/90 border border-white/[0.1] p-3 text-xs text-gray-200 space-y-1.5 leading-relaxed">
                <p>{qaResult.answer}</p>
                {qaResult.citedZoneIds?.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {qaResult.citedZoneIds.map((zid) => {
                      const z = rankedZones.find((item) => item.id === zid);
                      return (
                        <button
                          key={zid}
                          type="button"
                          onClick={() => onSelectZone(zid)}
                          className="text-[10px] px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-[#00f090] border border-emerald-500/30 cursor-pointer"
                        >
                          {z ? z.name : zid}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Right Detail Panel */}
        <aside className="lg:col-span-3">
          <ZoneDetailPanel
            zone={selectedZone}
            plan={plan}
            places={places}
            insight={selectedZone ? insightsByZone?.[selectedZone.id] : null}
            cost={selectedZone ? costsByZone?.[selectedZone.id] : null}
            costDefaults={plan?.costDefaults}
            canDeepCheck={canDeepCheck && isTop3Selected}
            canSubdivide={canDeepCheck}
            isDeepChecking={isDeepChecking}
            isCostLoading={isCostLoading}
            isSubdividing={isSubdividing}
            onRunDeepCheck={onRunDeepCheck}
            onRunCosts={onRunCosts}
            onSubdivideZone={onSubdivideZone}
          />
        </aside>
      </div>
    </div>
  );
}
