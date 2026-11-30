import { z } from 'zod';
import { estimateCost } from '@where-to-open/shared/estimate.js';
import { getEnv } from '../config/env.js';
import { createApiClient, createScanBudget } from './apiClient.js';
import { llmJson, renderPrompt } from './llm.js';
import { getScanJob } from './scanPipeline.js';

export const RentExtractSchema = z.object({
  figures: z
    .array(
      z.object({
        snippetId: z.string().min(1),
        value: z.number().positive(),
        unit: z.enum(['per_sqft_per_month', 'total_per_month', 'unclear']),
        propertyType: z.enum(['commercial', 'residential', 'unclear']),
        locality: z.string().nullable().optional(),
      }),
    )
    .default([]),
});

function extractDomain(link, displayedLink) {
  for (const candidate of [displayedLink, link]) {
    if (!candidate) continue;
    try {
      const cleaned = String(candidate).split('›')[0].trim();
      const withProto = cleaned.startsWith('http') ? cleaned : `https://${cleaned}`;
      const host = new URL(withProto).hostname.replace(/^www\./, '');
      if (host && host !== 'google.com' && host !== 'www.google.com') {
        return host;
      }
    } catch {
      // try next candidate
    }
  }
  return 'unknown';
}

function collectSnippets(searchPayloads) {
  const seenUrls = new Set();
  const snippets = [];

  for (const payload of searchPayloads) {
    const results = Array.isArray(payload?.organic_results)
      ? payload.organic_results
      : [];
    for (const item of results) {
      const title = String(item.title || '').trim();
      const snippet = String(item.snippet || '').trim();
      const url = String(item.link || '').trim();
      if (!title || !snippet) continue;
      const dedupeKey = `${title.toLowerCase()}::${snippet.slice(0, 60).toLowerCase()}`;
      if (seenUrls.has(dedupeKey)) continue;
      seenUrls.add(dedupeKey);

      snippets.push({
        id: `s${snippets.length + 1}`,
        title,
        domain: extractDomain(url, item.displayed_link),
        url,
        snippet,
      });
      if (snippets.length >= 18) return snippets;
    }
  }
  return snippets;
}

export function computeMedian(nums) {
  if (!nums.length) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Computes rent confidence in code:
 * high = >=3 commercial per-sqft figures within 40% of median,
 * medium = 2, low = 1, none = 0.
 */
export function evaluateRentConfidence(figures, snippets) {
  const validSnippetIds = new Set(snippets.map((s) => s.id));
  const grounded = (figures || []).filter(
    (f) => validSnippetIds.has(f.snippetId) && typeof f.value === 'number' && f.value > 0,
  );

  const commercialPerSqft = grounded.filter(
    (f) => f.propertyType === 'commercial' && f.unit === 'per_sqft_per_month',
  );

  if (commercialPerSqft.length === 0) {
    return {
      valuePerSqft: null,
      confidence: 'none',
      note: 'No commercial per-sqft figures found in search snippets; enter rent manually.',
      matchedSnippetIds: [],
    };
  }

  const values = commercialPerSqft.map((f) => f.value);
  const median = computeMedian(values);
  const consistent = commercialPerSqft.filter(
    (f) => Math.abs(f.value - median) <= 0.4 * median,
  );
  const count = consistent.length;
  const finalMedian = computeMedian(consistent.map((f) => f.value)) ?? median;

  let confidence = 'none';
  if (count >= 3) confidence = 'high';
  else if (count === 2) confidence = 'medium';
  else if (count === 1) confidence = 'low';

  return {
    valuePerSqft: count > 0 ? Math.round(finalMedian) : null,
    confidence,
    note:
      count > 0
        ? `Median of ${count} commercial per-sqft snippet(s) within ±40% (${confidence} confidence).`
        : 'Extracted figures varied too widely; enter rent manually.',
    matchedSnippetIds: consistent.map((f) => f.snippetId),
  };
}

/**
 * Looks up commercial rent hints via Google + Brave search snippets (never scraping portals)
 * for the top 3 zones, extracts figures via LLM, computes confidence in code, and
 * computes upfront, monthlyFixed, and low/base/high break-even estimates.
 */
export async function runCostLookup(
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
    const err = new Error('Scan must complete before running cost lookup');
    err.code = 'SCAN_NOT_COMPLETED';
    throw err;
  }

  if (job.costsByZone && Object.keys(job.costsByZone).length > 0) {
    return {
      scanId,
      creditsSpent: 0,
      costsByZone: job.costsByZone,
      warnings: job.costWarnings || [],
    };
  }

  const scanBudget = createScanBudget(env.MAX_CREDITS_PER_SCAN);
  const topZones = (job.finalZones || []).slice(0, 3);
  const city = job.plan?.city || '';
  const costDefaults = job.plan?.costDefaults || {};
  const costsByZone = {};
  const warnings = [];

  for (const zone of topZones) {
    const payloads = [];
    const queries = [
      () =>
        apiClient.googleSearch(
          {
            query: `commercial shop rent per sq ft ${zone.name} ${city}`,
            results: 10,
            country: 'in',
            domain: 'google.co.in',
            page: 0,
          },
          { scanBudget },
        ),
      () =>
        apiClient.googleSearch(
          {
            query: `${zone.name} ${city} commercial retail shop rent rate news OR discussion`,
            results: 10,
            country: 'in',
            domain: 'google.co.in',
            page: 0,
          },
          { scanBudget },
        ),
      () =>
        apiClient.braveSearch(
          {
            query: `commercial shop rent per sq ft ${zone.name} ${city}`,
            country: 'in',
            lang: 'en',
          },
          { scanBudget },
        ),
    ];

    for (const runQuery of queries) {
      try {
        const res = await runQuery();
        payloads.push(res.data);
      } catch (err) {
        if (err.code === 'DEMO_CACHE_MISS' || err.code === 'CREDIT_LIMIT_EXCEEDED') {
          throw err;
        }
        warnings.push(`Search failed for ${zone.name}: ${err.message}`);
      }
    }

    const snippets = collectSnippets(payloads);
    let extractedFigures = [];

    if (snippets.length > 0) {
      try {
        const prompt = await renderPrompt('rent_extract.txt', {
          locality: `${zone.name}, ${city}`,
          snippetsJson: JSON.stringify(
            snippets.map(({ id, title, domain, snippet }) => ({
              id,
              title,
              domain,
              snippet,
            })),
          ),
        });
        const llmRes = await llmJsonFn(prompt, RentExtractSchema);
        extractedFigures = llmRes.figures || [];
      } catch (err) {
        if (err.code === 'DEMO_CACHE_MISS') throw err;
        warnings.push(`Rent extraction failed for ${zone.name}: ${err.message}`);
      }
    }

    const evaluated = evaluateRentConfidence(extractedFigures, snippets);
    const snippetById = new Map(snippets.map((s) => [s.id, s]));
    const matchedSources = evaluated.matchedSnippetIds
      .map((id) => snippetById.get(id))
      .filter(Boolean);
    const displaySources = (
      matchedSources.length > 0 ? matchedSources : snippets.slice(0, 3)
    ).map(({ title, domain, url, snippet }) => ({ title, domain, url, snippet }));

    const est = estimateCost(costDefaults, evaluated.valuePerSqft);

    costsByZone[zone.id] = {
      zoneId: zone.id,
      rent: {
        valuePerSqft: evaluated.valuePerSqft,
        unit: 'per_sqft_per_month',
        sources: displaySources,
        confidence: evaluated.confidence,
        note: evaluated.note,
      },
      upfront: est.upfront,
      monthlyFixed: est.monthlyFixed,
      breakEven: est.breakEven,
    };
  }

  job.costsByZone = costsByZone;
  job.costWarnings = warnings;

  return {
    scanId,
    creditsSpent: scanBudget.spent,
    costsByZone,
    warnings,
  };
}
