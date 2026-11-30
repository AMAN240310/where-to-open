import crypto from 'node:crypto';
import { score } from '@where-to-open/shared/score.js';
import { getEnv } from '../config/env.js';
import { createApiClient, createScanBudget } from './apiClient.js';
import { geocodeLocation } from './geocode.js';
import { buildGrid } from './grid.js';
import {
  assignPlaceToZone,
  dedupeKeyForPlace,
  disambiguateZoneNames,
  nameZoneFromPlaces,
  PAGE_SIZE,
  parseMapsPlaces,
} from './mapsParser.js';

const scanJobs = new Map();

function buildDefaultPlanInput(input, geo) {
  const businessType = String(input.businessType || 'cafe').trim();
  const competitorQueries =
    Array.isArray(input.competitorQueries) && input.competitorQueries.length > 0
      ? input.competitorQueries
      : [businessType];

  const anchors =
    Array.isArray(input.anchors) && input.anchors.length > 0
      ? input.anchors
      : [
          { label: 'colleges', query: 'college', weight: 0.5 },
          { label: 'offices', query: 'coworking space', weight: 0.5 },
        ];

  return {
    businessType,
    city: geo.city,
    center: geo.center,
    bbox: geo.bbox,
    gridSize: Math.max(2, Math.min(5, Number(input.gridSize) || 3)),
    competitorQueries,
    anchors,
    costDefaults: input.costDefaults || null,
    source: input.source || 'default',
  };
}

function toPublicZone(zone) {
  return {
    id: zone.id,
    name: zone.name,
    bounds: zone.bounds,
    center: zone.center,
    competitorCount: zone.competitorCount,
    avgRating: zone.avgRating,
    totalReviews: zone.totalReviews,
    lowRatedShare: zone.lowRatedShare,
    anchorCounts: zone.anchorCounts,
    capped: zone.capped,
    openLateCount: zone.openLateCount ?? 0,
    knownHoursCount: zone.knownHoursCount ?? 0,
    openLateGap: Boolean(zone.openLateGap),
    score: zone.score,
    verdict: zone.verdict,
    reasons: zone.reasons,
    confidence: zone.confidence,
  };
}

function recomputeZones(zones, competitorMap, anchorSetsByZone, anchorPlacesByZone, anchors, city) {
  const compsByZone = new Map(zones.map((z) => [z.id, []]));
  for (const place of competitorMap.values()) {
    const bucket = compsByZone.get(place.zoneId);
    if (bucket) bucket.push(place);
  }

  const namePoolsByZone = new Map();
  const namedZones = zones.map((zone, idx) => {
    const comps = compsByZone.get(zone.id) || [];
    const rated = comps.filter((c) => typeof c.rating === 'number' && c.rating > 0);
    const avgRating =
      rated.length > 0
        ? Number((rated.reduce((sum, c) => sum + c.rating, 0) / rated.length).toFixed(2))
        : 0;
    const totalReviews = comps.reduce((sum, c) => sum + (c.reviewCount || 0), 0);
    const lowRatedCount = rated.filter((c) => c.rating < 4.0).length;
    const lowRatedShare =
      rated.length > 0 ? Number((lowRatedCount / rated.length).toFixed(3)) : 0;

    const anchorCounts = {};
    const zoneAnchorSets = anchorSetsByZone.get(zone.id);
    for (const anchor of anchors) {
      anchorCounts[anchor.label] = zoneAnchorSets?.get(anchor.label)?.size || 0;
    }

    const namePool =
      comps.length > 0 ? comps : anchorPlacesByZone.get(zone.id) || [];
    namePoolsByZone.set(zone.id, namePool);

    const withHours = comps.filter((c) => c.openLate !== null && c.openLate !== undefined);
    const openLateCount = withHours.filter((c) => c.openLate === true).length;
    const knownHoursCount = withHours.length;
    const openLateGap = knownHoursCount >= 3 && openLateCount / knownHoursCount < 0.25;

    return {
      ...zone,
      name: nameZoneFromPlaces(idx, namePool, city),
      competitorCount: comps.length,
      avgRating,
      totalReviews,
      lowRatedShare,
      anchorCounts,
      openLateCount,
      knownHoursCount,
      openLateGap,
    };
  });

  return disambiguateZoneNames(namedZones, namePoolsByZone, city);
}

export function getScanJob(scanId) {
  return scanJobs.get(scanId) || null;
}

export async function startScan(
  input,
  { apiClient = createApiClient(), env = getEnv(), geocodeFn = geocodeLocation } = {},
) {
  const scanId = crypto.randomUUID();
  const geo = await geocodeFn({
    city: input.city,
    pincode: input.pincode,
    center: input.center,
    bbox: input.bbox,
  });

  const plan = buildDefaultPlanInput(input, geo);
  const gridZones = buildGrid(plan.bbox, plan.gridSize);

  // Max possible calls = cells * (competitorQueries * 3 pages + anchors * 1 page)
  // Progress tracks cell completions + query step completions
  const totalZones = gridZones.length;
  const maxSteps =
    totalZones * (plan.competitorQueries.length * 3 + plan.anchors.length);

  const job = {
    scanId,
    status: 'running',
    plan,
    progress: {
      completedZones: 0,
      totalZones,
      completedCalls: 0,
      maxCalls: maxSteps,
      creditsSpent: 0,
      excludedOutOfBoundsCount: 0,
      missingCoordinatesCount: 0,
    },
    partialZones: gridZones.map(toPublicZone),
    finalZones: [],
    places: [],
    error: null,
    errorCode: null,
    createdAt: new Date().toISOString(),
  };

  scanJobs.set(scanId, job);

  // Run scan asynchronously in background
  runScanJob(job, gridZones, { apiClient, env }).catch((err) => {
    job.status = 'failed';
    job.error = err.message;
    job.errorCode = err.code || 'SCAN_FAILED';
  });

  return job;
}

async function runScanJob(job, gridZones, { apiClient, env }) {
  const scanBudget = createScanBudget(env.MAX_CREDITS_PER_SCAN);
  const studyBounds = job.plan.bbox;
  const competitorMap = new Map();
  const anchorSetsByZone = new Map(
    gridZones.map((z) => [z.id, new Map(job.plan.anchors.map((a) => [a.label, new Set()]))]),
  );
  const anchorPlacesByZone = new Map(gridZones.map((z) => [z.id, []]));

  const domain = 'google.co.in';
  const language = 'en';

  try {
    await Promise.all(
      gridZones.map(async (zone) => {
        // 1. Competitor queries (up to 3 pages while full)
        for (const query of job.plan.competitorQueries) {
          for (let pageIdx = 0; pageIdx < 3; pageIdx += 1) {
            const page = pageIdx * PAGE_SIZE;
            const res = await apiClient.mapsSearch(
              { query, ll: zone.ll, page, domain, language },
              { scanBudget },
            );
            job.progress.completedCalls += 1;
            job.progress.creditsSpent = scanBudget.spent;

            const parsed = parseMapsPlaces(res.data);
            for (const place of parsed) {
              const assignment = assignPlaceToZone(place, gridZones, zone.id, {
                studyBounds,
                allowMissingCoordinates: true,
              });
              if (assignment.excluded) {
                job.progress.excludedOutOfBoundsCount += 1;
                continue;
              }
              if (assignment.coordinatesMissing) {
                job.progress.missingCoordinatesCount += 1;
              }
              const key = dedupeKeyForPlace(place);
              if (!competitorMap.has(key)) {
                competitorMap.set(key, {
                  ...place,
                  zoneId: assignment.zoneId,
                  coordinatesMissing: assignment.coordinatesMissing,
                });
              }
            }

            if (parsed.length < PAGE_SIZE) {
              break;
            }
            if (pageIdx === 2) {
              zone.capped = true;
            }
          }
        }

        // 2. Anchor queries (1 page per anchor per cell)
        for (const anchor of job.plan.anchors) {
          const res = await apiClient.mapsSearch(
            { query: anchor.query, ll: zone.ll, page: 0, domain, language },
            { scanBudget },
          );
          job.progress.completedCalls += 1;
          job.progress.creditsSpent = scanBudget.spent;

          const parsed = parseMapsPlaces(res.data);
          for (const place of parsed) {
            const assignment = assignPlaceToZone(place, gridZones, zone.id, {
              studyBounds,
              allowMissingCoordinates: true,
            });
            if (assignment.excluded) {
              job.progress.excludedOutOfBoundsCount += 1;
              continue;
            }
            const key = dedupeKeyForPlace(place);
            anchorSetsByZone.get(assignment.zoneId)?.get(anchor.label)?.add(key);
            anchorPlacesByZone.get(assignment.zoneId)?.push(place);
          }
        }

        job.progress.completedZones += 1;
        const updated = recomputeZones(
          gridZones,
          competitorMap,
          anchorSetsByZone,
          anchorPlacesByZone,
          job.plan.anchors,
          job.plan.city,
        );
        job.partialZones = updated.map(toPublicZone);
      }),
    );

    const anchorWeights = Object.fromEntries(
      job.plan.anchors.map((a) => [a.label, a.weight]),
    );

    const rawFinalZones = recomputeZones(
      gridZones,
      competitorMap,
      anchorSetsByZone,
      anchorPlacesByZone,
      job.plan.anchors,
      job.plan.city,
    ).map(toPublicZone);

    const finalZones = score(rawFinalZones, { anchorWeights });

    job.partialZones = finalZones;
    job.finalZones = finalZones;
    job.places = Array.from(competitorMap.values());
    job.progress.creditsSpent = scanBudget.spent;
    job.status = 'completed';
  } catch (err) {
    job.progress.creditsSpent = scanBudget.spent;
    job.status = 'failed';
    job.error = err.message;
    job.errorCode = err.code || 'SCAN_FAILED';
  }
}

/**
 * Subdivides one capped zone into a 2x2 grid of sub-zones, scans each sub-cell,
 * replaces the parent zone in job.finalZones, and re-scores all zones.
 */
export async function subdivideZone(
  { scanId, zoneId },
  { apiClient = createApiClient(), env = getEnv(), getJobFn = getScanJob } = {},
) {
  const job = getJobFn(scanId);
  if (!job) {
    const err = new Error('Scan not found');
    err.code = 'SCAN_NOT_FOUND';
    throw err;
  }
  if (job.status !== 'completed') {
    const err = new Error('Scan must complete before subdividing');
    err.code = 'SCAN_NOT_COMPLETED';
    throw err;
  }

  const targetZone = (job.finalZones || []).find((z) => z.id === zoneId);
  if (!targetZone) {
    const err = new Error('Zone not found');
    err.code = 'ZONE_NOT_FOUND';
    throw err;
  }

  const scanBudget = createScanBudget(env.MAX_CREDITS_PER_SCAN);
  const parentBounds = targetZone.bounds;
  const subGrid = buildGrid(parentBounds, 2).map((sz, idx) => ({
    ...sz,
    id: `${targetZone.id}-${idx + 1}`,
    name: `${targetZone.name} (${['NW', 'NE', 'SW', 'SE'][idx]})`,
  }));

  const competitorMap = new Map();
  for (const p of job.places || []) {
    if (p.zoneId !== targetZone.id) {
      competitorMap.set(dedupeKeyForPlace(p), p);
    }
  }

  const anchorSetsBySub = new Map(
    subGrid.map((sz) => [
      sz.id,
      new Map(job.plan.anchors.map((a) => [a.label, new Set()])),
    ]),
  );
  const anchorPlacesBySub = new Map(subGrid.map((sz) => [sz.id, []]));

  for (const sub of subGrid) {
    for (const query of job.plan.competitorQueries) {
      for (let pageIdx = 0; pageIdx < 3; pageIdx += 1) {
        const res = await apiClient.mapsSearch(
          {
            query,
            ll: sub.ll,
            page: pageIdx * PAGE_SIZE,
            domain: 'google.co.in',
            language: 'en',
          },
          { scanBudget },
        );
        const parsed = parseMapsPlaces(res.data);
        for (const place of parsed) {
          const assignment = assignPlaceToZone(place, subGrid, null, {
            studyBounds: parentBounds,
            allowMissingCoordinates: false,
          });
          if (assignment.excluded) continue;
          const key = dedupeKeyForPlace(place);
          if (!competitorMap.has(key)) {
            competitorMap.set(key, {
              ...place,
              zoneId: assignment.zoneId,
              coordinatesMissing: false,
            });
          }
        }
        if (parsed.length < PAGE_SIZE) break;
        if (pageIdx === 2) sub.capped = true;
      }
    }

    for (const anchor of job.plan.anchors) {
      const res = await apiClient.mapsSearch(
        {
          query: anchor.query,
          ll: sub.ll,
          page: 0,
          domain: 'google.co.in',
          language: 'en',
        },
        { scanBudget },
      );
      const parsed = parseMapsPlaces(res.data);
      for (const place of parsed) {
        const assignment = assignPlaceToZone(place, subGrid, null, {
          studyBounds: parentBounds,
          allowMissingCoordinates: false,
        });
        if (assignment.excluded) continue;
        const key = dedupeKeyForPlace(place);
        anchorSetsBySub.get(assignment.zoneId)?.get(anchor.label)?.add(key);
        anchorPlacesBySub.get(assignment.zoneId)?.push(place);
      }
    }
  }

  const computedSubs = recomputeZones(
    subGrid,
    competitorMap,
    anchorSetsBySub,
    anchorPlacesBySub,
    job.plan.anchors,
    job.plan.city,
  ).map((sz, idx) => ({
    ...toPublicZone(sz),
    name: `${targetZone.name} (${['NW', 'NE', 'SW', 'SE'][idx]})`,
  }));

  const mergedZones = [
    ...(job.finalZones || []).filter((z) => z.id !== targetZone.id),
    ...computedSubs,
  ];
  const anchorWeights = Object.fromEntries(
    job.plan.anchors.map((a) => [a.label, a.weight]),
  );
  const rescored = score(mergedZones, { anchorWeights });

  job.finalZones = rescored;
  job.partialZones = rescored;
  job.places = Array.from(competitorMap.values());

  return {
    scanId,
    creditsSpent: scanBudget.spent,
    subZones: rescored.filter((z) => z.id.startsWith(`${targetZone.id}-`)),
    finalZones: rescored,
    places: job.places,
  };
}
