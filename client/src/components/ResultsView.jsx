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
    stroke: '#059669',
    fill: '#10b981',
    badge: 'bg-emerald-500 text-white',
    pill: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    potential: 'High Potential',
  },
  maybe: {
    stroke: '#d97706',
    fill: '#f59e0b',
    badge: 'bg-amber-400 text-amber-950',
    pill: 'bg-amber-50 text-amber-800 border-amber-200',
    potential: 'Moderate',
  },
  avoid: {
    stroke: '#e11d48',
    fill: '#f43f5e',
    badge: 'bg-rose-500 text-white',
    pill: 'bg-rose-50 text-rose-800 border-rose-200',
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
      <div style="width:${isSelected ? 38 : 32}px;height:${isSelected ? 38 : 32}px;border-radius:999px;background:${isSelected ? '#0f766e' : '#ffffff'};color:${isSelected ? '#ffffff' : '#0f172a'};border:2.5px solid ${isSelected ? '#0f766e' : theme.stroke};display:flex;align-items:center;justify-content:center;font-size:${isSelected ? 15 : 13}px;font-weight:800;box-shadow:0 3px 10px rgba(15,23,42,0.22);line-height:1;">${scoreNum}</div>
      <div style="margin-top:4px;background:${isSelected ? '#0f766e' : 'rgba(255,255,255,0.94)'};color:${isSelected ? '#ffffff' : '#0f172a'};border:1px solid ${isSelected ? '#0f766e' : 'rgba(148,163,184,0.6)'};padding:2px 8px;border-radius:999px;font-size:10.5px;font-weight:700;white-space:nowrap;box-shadow:0 2px 6px rgba(15,23,42,0.16);max-width:165px;overflow:hidden;text-overflow:ellipsis;">${rankTag}${safeName}${lateBadge}</div>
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
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
        <h2 className="text-lg font-semibold text-slate-900">No zones returned</h2>
        <p className="text-sm text-slate-600">
          Try expanding your area or adjusting competitor queries.
        </p>
        <button
          type="button"
          onClick={onBackToPlan}
          className="px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-medium cursor-pointer"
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
      {/* Top 3 Shortlist strip matching mockup */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
          <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
            <span>🏆</span> Top 3 Shortlist
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canDeepCheck && (
              <>
                <button
                  type="button"
                  disabled={isDeepChecking || hasInsights}
                  onClick={onRunDeepCheck}
                  className={`text-[11px] font-semibold px-3 py-1 rounded-lg transition cursor-pointer ${
                    hasInsights
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 cursor-default'
                      : 'bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-60'
                  }`}
                >
                  {isDeepChecking
                    ? 'Analyzing top 3 reviews…'
                    : hasInsights
                      ? '✓ Reviews Analyzed'
                      : 'Analyze Top 3 Reviews'}
                </button>
                <button
                  type="button"
                  disabled={isCostLoading || hasCosts}
                  onClick={onRunCosts}
                  className={`text-[11px] font-semibold px-3 py-1 rounded-lg transition cursor-pointer ${
                    hasCosts
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 cursor-default'
                      : 'bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-60'
                  }`}
                >
                  {isCostLoading
                    ? 'Looking up rent…'
                    : hasCosts
                      ? '✓ Rent Lookup Ready'
                      : 'Lookup Rent (Top 3)'}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onBackToPlan}
              className="text-[11px] font-medium text-slate-600 hover:text-slate-900 px-2.5 py-1 rounded-lg border border-slate-200 cursor-pointer"
            >
              Edit Plan
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {top3.map((zone, idx) => {
            const theme = VERDICT_THEME[zone.verdict] || VERDICT_THEME.maybe;
            const active = selectedZone?.id === zone.id;
            return (
              <button
                key={zone.id}
                type="button"
                onClick={() => onSelectZone(zone.id)}
                className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition cursor-pointer ${
                  active
                    ? 'border-teal-600 bg-teal-50/40 ring-1 ring-teal-600'
                    : 'border-slate-200 hover:border-slate-300 bg-white'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-6 h-6 rounded-full bg-slate-100 text-slate-700 text-xs font-bold flex items-center justify-center shrink-0">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 truncate">{zone.name}</div>
                    <div className="text-[11px] text-slate-500">
                      Score: {Math.round(zone.score)} · {theme.potential}
                    </div>
                  </div>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase shrink-0 ${theme.badge}`}
                >
                  {zone.verdict}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3-Column Workspace: Left Controls | Center Circle Map | Right Zone Detail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Sidebar */}
        <aside className="lg:col-span-3 space-y-3.5">
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 space-y-2">
            <div className="text-xs font-semibold text-slate-500">Your Search</div>
            <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-100 px-3 py-2">
              <span className="text-sm font-semibold text-slate-800 capitalize truncate">
                {plan?.businessType} in {plan?.city}
              </span>
              <button
                type="button"
                onClick={onNewSearch}
                title="Start a new search"
                className="text-slate-400 hover:text-rose-600 font-bold text-sm cursor-pointer"
              >
                ×
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Demand Weights</h3>
              <button
                type="button"
                onClick={() =>
                  setWeights({ ...DEFAULT_WEIGHTS, anchorWeights: initialAnchorWeights })
                }
                className="text-[11px] font-medium text-teal-700 hover:underline cursor-pointer"
              >
                Reset
              </button>
            </div>

            {anchorEntries.map(([label, val]) => (
              <label key={label} className="block space-y-1 text-xs">
                <div className="flex justify-between text-slate-700 font-medium">
                  <span className="capitalize">{label.replace(/_/g, ' ')}</span>
                  <span className="font-mono text-slate-900">{Math.round(val * 100)}%</span>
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
                  className="w-full accent-teal-700 cursor-pointer"
                />
              </label>
            ))}

            <label className="block space-y-1 text-xs">
              <div className="flex justify-between text-slate-700 font-medium">
                <span>Anchor vs Reviews</span>
                <span className="font-mono text-slate-900">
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
                className="w-full accent-teal-700 cursor-pointer"
              />
            </label>

            <label className="block space-y-1 text-xs">
              <div className="flex justify-between text-slate-700 font-medium">
                <span>Competition penalty</span>
                <span className="font-mono text-slate-900">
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
                className="w-full accent-teal-700 cursor-pointer"
              />
            </label>
          </div>

          <button
            type="button"
            onClick={() =>
              downloadReportPdf({
                plan,
                rankedZones,
                insightsByZone,
                costsByZone,
                focusZoneId: selectedZone?.id,
              })
            }
            className="w-full rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold py-2.5 px-4 text-sm flex items-center justify-center gap-2 shadow-xs transition cursor-pointer"
          >
            <span>⬇ Download 1-Page PDF</span>
          </button>

          <div className="rounded-2xl border border-teal-200/80 bg-teal-50/70 p-3.5 text-xs text-teal-900 space-y-1.5">
            <div className="font-semibold">📊 How zones are ranked</div>
            <ul className="text-[11px] text-teal-900/90 space-y-1 leading-snug list-disc pl-4">
              <li>
                <strong>Demand (0–100):</strong> {Math.round(weights.anchorDemandWeight * 100)}%
                nearby anchors (√count) + {Math.round(weights.provenDemandWeight * 100)}% proven
                customer reviews (log scale).
              </li>
              <li>
                <strong>Competition penalty:</strong> Crowded zones lose up to{' '}
                {Math.round(weights.competitionPenalty * 100)}%.
              </li>
              <li>
                <strong>Quality gap boost:</strong> Zones with more &lt;4.0★ rivals score higher.
              </li>
              <li>
                <strong>Verdict:</strong> Top ⅓ Go, mid ⅓ Maybe, bottom ⅓ or zero-anchor Avoid.
              </li>
            </ul>
          </div>
        </aside>

        {/* Center Real Map with Red / Amber / Green Circles */}
        <section className="lg:col-span-6 space-y-3">
          <div className="relative bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden h-[520px]">
            {/* Map / Satellite pill toggle */}
            <div className="absolute top-3 left-3 z-[500] inline-flex rounded-full bg-white shadow-md border border-slate-200 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setMapLayer('map')}
                className={`px-3 py-1 rounded-full font-semibold transition cursor-pointer ${
                  mapLayer === 'map' ? 'bg-teal-700 text-white' : 'text-slate-600'
                }`}
              >
                Map
              </button>
              <button
                type="button"
                onClick={() => setMapLayer('satellite')}
                className={`px-3 py-1 rounded-full font-semibold transition cursor-pointer ${
                  mapLayer === 'satellite' ? 'bg-teal-700 text-white' : 'text-slate-600'
                }`}
              >
                Satellite
              </button>
            </div>

            {/* Bottom-left Go / Maybe / Avoid legend + pins toggle */}
            <div className="absolute bottom-3 left-3 z-[500] flex flex-wrap items-center gap-3 rounded-full bg-white/95 backdrop-blur-xs shadow-md border border-slate-200 px-3.5 py-1.5 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Go
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400" /> Maybe
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500" /> Avoid
              </span>
              <label className="inline-flex items-center gap-1.5 border-l border-slate-200 pl-3 text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showPins}
                  onChange={(e) => setShowPins(e.target.checked)}
                  className="accent-teal-700"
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
              {mapLayer === 'map' ? (
                <TileLayer
                  key="osm-street"
                  attribution="&copy; OpenStreetMap contributors"
                  url="https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png"
                />
              ) : (
                <>
                  <TileLayer
                    key="esri-sat"
                    attribution="Tiles &copy; Esri"
                    url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
                  />
                  <TileLayer
                    key="esri-labels"
                    url="https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
                  />
                </>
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
                          fillOpacity: isSelected ? 0.22 : 0.13,
                        }}
                        eventHandlers={{
                          click: () => onSelectZone(zone.id),
                        }}
                      />
                      <Circle
                        center={[visualCenter.lat, visualCenter.lng]}
                        radius={radius}
                        pathOptions={{
                          color: isSelected ? '#0f766e' : theme.stroke,
                          fillColor: theme.fill,
                          fillOpacity: isSelected ? 0.34 : 0.22,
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
                        radius={3.5}
                        pathOptions={{
                          color: '#0f172a',
                          fillColor: '#0f766e',
                          fillOpacity: 0.85,
                          weight: 0.75,
                        }}
                      >
                        <Popup>
                          <div className="text-xs space-y-0.5 max-w-[210px]">
                            <div className="font-semibold">{p.name}</div>
                            {p.category && (
                              <div className="text-[11px] text-teal-700 font-medium">
                                {p.category}
                              </div>
                            )}
                            <div>
                              {p.rating ? `${p.rating}★` : 'No rating'} ({p.reviewCount} reviews)
                            </div>
                            <div className="text-slate-500">{p.address}</div>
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
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-3">
            <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-2">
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
                        ? 'bg-slate-900 text-white border-slate-900'
                        : `${theme.pill} hover:opacity-85`
                    }`}
                  >
                    #{idx + 1} {z.name} ({Math.round(z.score)})
                    {z.openLateGap ? ' 🌙' : ''}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Phase 8: Grounded Q&A Box */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-800">
                Ask About These Zones (Grounded Q&amp;A)
              </div>
              <span className="text-[10px] text-slate-400">Cached data only</span>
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
                placeholder="e.g. Which zone has the least competition?"
                className="flex-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <button
                type="submit"
                disabled={isQaLoading}
                className="px-3 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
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
                  className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>
            {qaResult && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 text-xs text-slate-800 space-y-1">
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
                          className="text-[10px] px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200 cursor-pointer"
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
