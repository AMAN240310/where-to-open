import pLimit from 'p-limit';
import { getEnv } from '../config/env.js';
import { defaultCache, hashKey } from '../infra/cache.js';

const SCRAPINGDOG_BASE = 'https://api.scrapingdog.com';

export const ENDPOINT_COSTS = {
  '/google_maps': 5,
  '/google_maps/reviews': 10,
  '/google_maps/places': 5,
  '/google': 5,
  '/google:advance': 10,
  '/brave/search': 5,
  '/google_trends': 5,
};

export class CreditLimitError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CreditLimitError';
    this.code = 'CREDIT_LIMIT_EXCEEDED';
  }
}

export class DemoCacheMissError extends Error {
  constructor(endpoint) {
    super(`Cache miss in DEMO_MODE for ${endpoint} (not cached)`);
    this.name = 'DemoCacheMissError';
    this.code = 'DEMO_CACHE_MISS';
  }
}

export class ApiRequestError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
  }
}

export function createScanBudget(maxCredits = Infinity) {
  let spent = 0;
  const effectiveMax =
    maxCredits === null || maxCredits === undefined || maxCredits <= 0
      ? Infinity
      : Number(maxCredits);

  return {
    get spent() {
      return spent;
    },
    get max() {
      return effectiveMax;
    },
    reserve(cost) {
      if (Number.isFinite(effectiveMax) && spent + cost > effectiveMax) {
        throw new CreditLimitError(
          `Scan credit limit reached (${spent}/${effectiveMax}, next call costs ${cost})`,
        );
      }
      spent += cost;
    },
  };
}

let sessionCreditsSpent = 0;

export function getSessionCreditsSpent() {
  return sessionCreditsSpent;
}

function redactApiKeys(value) {
  if (typeof value === 'string') {
    return value.replace(/([?&]api_key=)[^&"'\s]+/gi, '$1REDACTED');
  }
  if (Array.isArray(value)) return value.map(redactApiKeys);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = redactApiKeys(v);
    }
    return out;
  }
  return value;
}

/**
 * Strips reviewer names, profile links, photos, and owner replies (which may quote names).
 * Keeps only review text, rating, date, language, review_id, and structured price_per_person.
 */
function sanitizeReviewsResponse(payload, requestedLanguage = 'en') {
  if (!payload || typeof payload !== 'object') return payload;
  const reviewsList = Array.isArray(payload.reviews_results)
    ? payload.reviews_results
    : [];

  return {
    locationDetails: payload.locationDetails || {},
    topics: Array.isArray(payload.topics) ? payload.topics : [],
    reviews_results: reviewsList.map((r) => ({
      review_id: r.review_id || null,
      text: r.snippet || r.text || '',
      rating: typeof r.rating === 'number' ? r.rating : null,
      date: r.iso_date || r.date || '',
      language: r.language || requestedLanguage,
      price_per_person: r.details?.price_per_person || null,
    })),
    pagination: redactApiKeys(payload.pagination || {}),
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableStatus(status) {
  return status === 429 || status >= 500;
}

export function createApiClient({
  cache = defaultCache,
  env = getEnv(),
  fetchImpl = fetch,
} = {}) {
  const limit = pLimit(Math.max(1, env.CONCURRENCY || 5));

  async function requestEndpoint(endpoint, params, { cost, scanBudget, transform } = {}) {
    const cleanParams = {};
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') {
        cleanParams[k] = v;
      }
    }

    const cacheKey = hashKey(`scrapingdog:${endpoint}`, cleanParams);
    const cached = await cache.get(cacheKey);
    if (cached.hit) {
      return { data: cached.value, fromCache: true, creditsCost: 0 };
    }

    if (env.DEMO_MODE) {
      throw new DemoCacheMissError(endpoint);
    }

    if (!env.SCRAPINGDOG_API_KEY) {
      throw new ApiRequestError('SCRAPINGDOG_API_KEY is not configured', 500);
    }

    if (scanBudget) {
      scanBudget.reserve(cost);
    }
    sessionCreditsSpent += cost;

    const data = await limit(async () => {
      const url = new URL(`${SCRAPINGDOG_BASE}${endpoint}`);
      url.searchParams.set('api_key', env.SCRAPINGDOG_API_KEY);
      for (const [k, v] of Object.entries(cleanParams)) {
        url.searchParams.set(k, String(v));
      }

      const maxAttempts = 3;
      let lastError;
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        try {
          const res = await fetchImpl(url, { signal: AbortSignal.timeout(25000) });
          const text = await res.text();
          let parsed;
          try {
            parsed = JSON.parse(text);
          } catch {
            parsed = { _raw: text };
          }

          if (res.ok) {
            const redacted = redactApiKeys(parsed);
            return transform ? transform(redacted) : redacted;
          }

          if (!isRetryableStatus(res.status) || attempt === maxAttempts - 1) {
            throw new ApiRequestError(
              parsed?.message || `Scrapingdog ${endpoint} returned HTTP ${res.status}`,
              res.status,
            );
          }
          lastError = new ApiRequestError(`HTTP ${res.status}`, res.status);
        } catch (err) {
          if (err instanceof ApiRequestError && !isRetryableStatus(err.status)) {
            throw err;
          }
          lastError = err;
          if (attempt === maxAttempts - 1) break;
        }
        const backoffMs = 500 * 2 ** attempt + Math.floor(Math.random() * 200);
        await sleep(backoffMs);
      }
      throw lastError || new ApiRequestError(`Scrapingdog ${endpoint} failed`, 502);
    });

    await cache.set(cacheKey, data, { endpoint, params: cleanParams });
    return { data, fromCache: false, creditsCost: cost };
  }

  return {
    mapsSearch({ query, ll, page = 0, domain = 'google.co.in', language = 'en' }, opts = {}) {
      return requestEndpoint(
        '/google_maps',
        { query, ll, page, domain, language },
        { cost: ENDPOINT_COSTS['/google_maps'], ...opts },
      );
    },

    mapsReviews(
      { data_id, language = 'en', sort_by = 'qualityScore', topic_id, next_page_token },
      opts = {},
    ) {
      return requestEndpoint(
        '/google_maps/reviews',
        { data_id, language, sort_by, topic_id, next_page_token },
        {
          cost: ENDPOINT_COSTS['/google_maps/reviews'],
          transform: (payload) => sanitizeReviewsResponse(payload, language),
          ...opts,
        },
      );
    },

    mapsPlaces({ place_id }, opts = {}) {
      return requestEndpoint(
        '/google_maps/places',
        { place_id },
        { cost: ENDPOINT_COSTS['/google_maps/places'], ...opts },
      );
    },

    googleSearch(
      { query, results = 10, country = 'in', domain = 'google.co.in', page = 0, advance_search },
      opts = {},
    ) {
      const isAdvance = advance_search === true || advance_search === 'true';
      const cost = isAdvance ? ENDPOINT_COSTS['/google:advance'] : ENDPOINT_COSTS['/google'];
      return requestEndpoint(
        '/google',
        {
          query,
          results,
          country,
          domain,
          page,
          advance_search: isAdvance ? 'true' : undefined,
        },
        { cost, ...opts },
      );
    },

    braveSearch({ query, country = 'in', lang = 'en' }, opts = {}) {
      return requestEndpoint(
        '/brave/search',
        { query, country, lang },
        { cost: ENDPOINT_COSTS['/brave/search'], ...opts },
      );
    },

    googleTrends({ query, geo = 'IN', data_type = 'TIMESERIES' }, opts = {}) {
      return requestEndpoint(
        '/google_trends',
        { query, geo, data_type },
        { cost: ENDPOINT_COSTS['/google_trends'], ...opts },
      );
    },
  };
}
