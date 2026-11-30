import planContract from '../../../fixtures/contracts/plan.json';
import placeContract from '../../../fixtures/contracts/place.json';
import zoneContract from '../../../fixtures/contracts/zone.json';
import zoneInsightContract from '../../../fixtures/contracts/zoneInsight.json';
import costContract from '../../../fixtures/contracts/cost.json';

export const CONTRACT_BUNDLE = {
  plan: planContract,
  places: placeContract,
  zones: zoneContract,
  insightsByZone: {
    [zoneInsightContract.zoneId]: zoneInsightContract,
  },
  costsByZone: {
    [costContract.zoneId]: costContract,
  },
};

export const DEMO_PRESETS = [
  {
    id: 'jaipur-cafe-snapshot',
    label: 'Demo: Cafe in Jaipur (428 Places Snapshot)',
    description: 'Loads full pre-cached 9-zone Jaipur scan + rent sources offline (0 credits)',
    mode: 'server-demo-snapshot',
    fallbackBundle: CONTRACT_BUNDLE,
  },
  {
    id: 'jaipur-cafe-contract',
    label: 'Demo: Cafe in Jaipur (Sample Insights & Costs)',
    description: 'Offline contract fixtures with sample review complaints & rent figures',
    mode: 'offline-contract',
    bundle: CONTRACT_BUNDLE,
  },
  {
    id: 'jaipur-cafe-cached',
    label: 'Cached Live Scan: Cafe in Jaipur',
    description: 'Runs Phase 1 scan pipeline against backend cache (428 Jaipur cafes)',
    mode: 'backend-scan',
    input: {
      businessType: 'cafe',
      city: 'Jaipur',
      competitorQueries: ['cafe'],
      anchors: [
        { label: 'colleges', query: 'college', weight: 0.5 },
        { label: 'offices', query: 'coworking space', weight: 0.5 },
      ],
      gridSize: 3,
    },
  },
];

export function buildDraftPlan({ businessType, city, center, bbox, budget }) {
  const cleanBiz = String(businessType || 'cafe').trim() || 'cafe';
  const cleanCity = String(city || '').trim() || (center ? 'Pinned Area' : 'Jaipur');
  return {
    ...planContract,
    businessType: cleanBiz,
    city: cleanCity,
    center: center || planContract.center,
    bbox:
      bbox ||
      (center
        ? {
            south: Number((center.lat - 0.03).toFixed(5)),
            west: Number((center.lng - 0.035).toFixed(5)),
            north: Number((center.lat + 0.03).toFixed(5)),
            east: Number((center.lng + 0.035).toFixed(5)),
          }
        : planContract.bbox),
    competitorQueries: [cleanBiz],
    anchors: [
      { label: 'colleges', query: 'college', weight: 0.5 },
      { label: 'offices', query: 'coworking space', weight: 0.5 },
    ],
    budget: budget ? Number(budget) : null,
    source: 'default',
  };
}
