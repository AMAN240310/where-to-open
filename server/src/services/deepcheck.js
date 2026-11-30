import { z } from 'zod';
import { getEnv } from '../config/env.js';
import { createApiClient, createScanBudget } from './apiClient.js';
import { llmJson, renderPrompt } from './llm.js';
import { getScanJob } from './scanPipeline.js';

const ThemeRefSchema = z.object({
  theme: z.string().min(1),
  reviewIds: z.array(z.string().min(1)).min(1),
});

export const PlaceExtractionSchema = z.object({
  complaints: z.array(ThemeRefSchema).default([]),
  strengths: z.array(ThemeRefSchema).default([]),
  priceMentions: z
    .array(
      z.object({
        text: z.string().min(1),
        reviewId: z.string().min(1),
      }),
    )
    .default([]),
});

export const ZoneMergeSchema = z.object({
  topComplaints: z
    .array(
      z.object({
        theme: z.string().min(1),
        placesAffected: z.number().int().positive(),
      }),
    )
    .default([]),
  topStrengths: z
    .array(
      z.object({
        theme: z.string().min(1),
        placesAffected: z.number().int().positive(),
      }),
    )
    .default([]),
  positioning: z.string().default(''),
});

const MAX_REVIEW_CHARS = 400;
const MAX_REVIEWS_PER_PLACE = 20;

export function truncateReviewText(text, maxLen = MAX_REVIEW_CHARS) {
  const clean = String(text || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

export function selectTopZoneCompetitors(places, zoneId, limit = 3) {
  return (places || [])
    .filter(
      (p) =>
        p.zoneId === zoneId &&
        typeof p.rating === 'number' &&
        p.rating < 4.3 &&
        (p.dataId || p.placeId),
    )
    .sort((a, b) => (b.reviewCount || 0) - (a.reviewCount || 0))
    .slice(0, limit);
}

function formatReviewsForPrompt(rawReviews) {
  const withText = rawReviews
    .map((r) => ({
      rating: r.rating ?? null,
      text: truncateReviewText(r.text),
    }))
    .filter((r) => r.text.length > 0)
    .slice(0, MAX_REVIEWS_PER_PLACE);

  return withText.map((r, idx) => ({
    id: `r${idx + 1}`,
    rating: r.rating,
    text: r.text,
  }));
}

function groundPlaceExtraction(extracted, reviews) {
  const validIds = new Set(reviews.map((r) => r.id));

  const filterThemes = (list) =>
    (list || [])
      .map((item) => ({
        theme: item.theme.trim(),
        reviewIds: item.reviewIds.filter((id) => validIds.has(id)),
      }))
      .filter((item) => item.theme && item.reviewIds.length > 0);

  return {
    complaints: filterThemes(extracted.complaints),
    strengths: filterThemes(extracted.strengths),
    priceMentions: (extracted.priceMentions || []).filter((m) =>
      validIds.has(m.reviewId),
    ),
  };
}

/**
 * Fetches Places & Reviews for up to 3 weak/high-review competitors in each of
 * the top 3 zones, runs review extraction + zone merge LLM prompts, and saves
 * insightsByZone on the scan job.
 */
export async function runDeepCheck(
  { scanId },
  {
    apiClient = createApiClient(),
    llmJsonFn = llmJson,
    env = getEnv(),
    getJobFn = getScanJob,
  } = {},
) {
  const job = getJobFn(scanId);
  if (!job) {
    const err = new Error('Scan not found');
    err.code = 'SCAN_NOT_FOUND';
    throw err;
  }
  if (job.status !== 'completed') {
    const err = new Error('Scan must complete before running deep check');
    err.code = 'SCAN_NOT_COMPLETED';
    throw err;
  }

  if (job.insightsByZone && Object.keys(job.insightsByZone).length > 0) {
    return {
      scanId,
      creditsSpent: 0,
      insightsByZone: job.insightsByZone,
      warnings: job.deepcheckWarnings || [],
    };
  }

  const scanBudget = createScanBudget(env.MAX_CREDITS_PER_SCAN);
  const topZones = (job.finalZones || []).slice(0, 3);
  const insightsByZone = {};
  const warnings = [];

  for (const zone of topZones) {
    const candidates = selectTopZoneCompetitors(job.places, zone.id, 3);
    if (candidates.length === 0) {
      insightsByZone[zone.id] = {
        zoneId: zone.id,
        topComplaints: [],
        topStrengths: [],
        positioning: '',
        places: [],
      };
      continue;
    }

    const placeInsights = [];

    for (const place of candidates) {
      let placeDetails = null;
      if (place.placeId) {
        try {
          const pRes = await apiClient.mapsPlaces(
            { place_id: place.placeId },
            { scanBudget },
          );
          placeDetails = pRes.data?.place_results || null;
        } catch (err) {
          if (err.code === 'DEMO_CACHE_MISS' || err.code === 'CREDIT_LIMIT_EXCEEDED') {
            throw err;
          }
          warnings.push(`Places failed for ${place.name}: ${err.message}`);
        }
      }

      let rawReviews = [];
      if (place.dataId) {
        const revPage1 = await apiClient.mapsReviews(
          { data_id: place.dataId, language: 'en', sort_by: 'qualityScore' },
          { scanBudget },
        );
        rawReviews = [...(revPage1.data?.reviews_results || [])];

        // Fetch a 2nd page only if cheap (<8 text reviews so far and budget allows)
        const textCount = rawReviews.filter((r) => String(r.text || '').trim()).length;
        const nextToken = revPage1.data?.pagination?.next_page_token;
        if (nextToken && textCount < 8 && scanBudget.spent + 10 <= scanBudget.max) {
          const revPage2 = await apiClient.mapsReviews(
            {
              data_id: place.dataId,
              language: 'en',
              sort_by: 'qualityScore',
              next_page_token: nextToken,
            },
            { scanBudget },
          );
          rawReviews.push(...(revPage2.data?.reviews_results || []));
        }
      }

      const reviews = formatReviewsForPrompt(rawReviews);
      let grounded = { complaints: [], strengths: [], priceMentions: [] };

      if (reviews.length > 0) {
        try {
          const prompt = await renderPrompt('review_extract.txt', {
            businessName: placeDetails?.title || place.name,
            reviewsJson: JSON.stringify(reviews),
          });
          const extracted = await llmJsonFn(prompt, PlaceExtractionSchema);
          grounded = groundPlaceExtraction(extracted, reviews);
        } catch (err) {
          if (err.code === 'DEMO_CACHE_MISS') throw err;
          warnings.push(`Review extraction failed for ${place.name}: ${err.message}`);
        }
      }

      placeInsights.push({
        placeId: place.placeId || place.dataId,
        name: place.name,
        rating: place.rating,
        reviewCount: place.reviewCount,
        complaints: grounded.complaints,
        strengths: grounded.strengths,
        priceMentions: grounded.priceMentions,
        reviews,
      });
    }

    const hasExtractedThemes = placeInsights.some(
      (p) => p.complaints.length > 0 || p.strengths.length > 0,
    );

    let merged = { topComplaints: [], topStrengths: [], positioning: '' };
    if (hasExtractedThemes) {
      try {
        const mergePrompt = await renderPrompt('zone_merge.txt', {
          zoneName: zone.name,
          zoneStatsJson: JSON.stringify({
            zoneId: zone.id,
            name: zone.name,
            competitorCount: zone.competitorCount,
            avgRating: zone.avgRating,
            totalReviews: zone.totalReviews,
          }),
          placesInsightsJson: JSON.stringify(
            placeInsights.map((p) => ({
              placeId: p.placeId,
              name: p.name,
              complaints: p.complaints,
              strengths: p.strengths,
              priceMentions: p.priceMentions,
            })),
          ),
        });
        merged = await llmJsonFn(mergePrompt, ZoneMergeSchema);
      } catch (err) {
        if (err.code === 'DEMO_CACHE_MISS') throw err;
        warnings.push(`Zone merge failed for ${zone.name}: ${err.message}`);
      }
    }

    insightsByZone[zone.id] = {
      zoneId: zone.id,
      topComplaints: merged.topComplaints,
      topStrengths: merged.topStrengths,
      positioning: merged.positioning,
      places: placeInsights,
    };
  }

  job.insightsByZone = insightsByZone;
  job.deepcheckWarnings = warnings;

  return {
    scanId,
    creditsSpent: scanBudget.spent,
    insightsByZone,
    warnings,
  };
}
