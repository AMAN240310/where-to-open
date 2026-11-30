import fs from 'node:fs/promises';
import path from 'node:path';
import { getEnv, REPO_ROOT } from '../src/config/env.js';

const RAW_DIR = path.join(REPO_ROOT, 'fixtures', 'raw');
const BASE_URL = 'https://api.scrapingdog.com';

const PII_REVIEW_KEYS = new Set([
  'user',
  'author',
  'reviewer',
  'reviewer_name',
  'name',
  'link',
  'user_link',
  'profile_link',
  'reviewer_link',
  'contributor_id',
  'local_guide',
  'thumbnail',
  'avatar',
  'profile_photo',
  'photo',
  'photos',
  'image',
  'images',
  'media',
]);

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

function stripReviewItem(review) {
  if (!review || typeof review !== 'object') return review;
  const cleaned = {};
  for (const [key, value] of Object.entries(review)) {
    if (PII_REVIEW_KEYS.has(key.toLowerCase())) continue;
    cleaned[key] = value;
  }
  return cleaned;
}

function sanitizeReviewsPayload(data) {
  if (!data || typeof data !== 'object') return data;
  const copy = structuredClone(data);
  for (const listKey of ['reviews', 'reviews_results', 'results', 'data']) {
    if (Array.isArray(copy[listKey])) {
      copy[listKey] = copy[listKey].map(stripReviewItem);
    }
  }
  if (Array.isArray(copy)) {
    return copy.map(stripReviewItem);
  }
  return copy;
}

async function saveRaw(filename, data) {
  await fs.mkdir(RAW_DIR, { recursive: true });
  const target = path.join(RAW_DIR, filename);
  await fs.writeFile(target, JSON.stringify(redactApiKeys(data), null, 2), 'utf8');
  console.log(`Saved ${path.relative(REPO_ROOT, target)}`);
}

async function fetchScrapingdog(endpoint, params, apiKey) {
  const url = new URL(`${BASE_URL}${endpoint}`);
  url.searchParams.set('api_key', apiKey);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      url.searchParams.set(k, String(v));
    }
  }

  const safeUrl = new URL(url);
  safeUrl.searchParams.set('api_key', '***');
  console.log(`GET ${safeUrl.toString()}`);

  const res = await fetch(url);
  const text = await res.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { _nonJsonBody: text, _status: res.status };
  }
  if (!res.ok) {
    console.warn(`  Warning: HTTP ${res.status} on ${endpoint}`);
  }
  return { status: res.status, data: parsed };
}

function extractPlacesList(payload) {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== 'object') return [];
  for (const key of ['search_results', 'local_results', 'results', 'places', 'data']) {
    if (Array.isArray(payload[key])) return payload[key];
  }
  return [];
}

function extractTopicsList(payload) {
  if (!payload || typeof payload !== 'object') return [];
  for (const key of ['topics', 'review_topics']) {
    if (Array.isArray(payload[key])) return payload[key];
  }
  return [];
}

async function fetchNominatimJaipur() {
  const url =
    'https://nominatim.openstreetmap.org/search?q=Jaipur,+India&format=jsonv2&limit=1';
  console.log(`GET ${url}`);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'WhereToOpen/0.1 (hackathon-probe)',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json();
    await saveRaw('nominatim_jaipur.json', data);
  } catch (err) {
    console.warn(`  Nominatim failed (${err.code || err.cause?.code || err.message})`);
    await saveRaw('nominatim_jaipur.json', {
      _error: err.message,
      _code: err.code || err.cause?.code || null,
    });
  }
}

async function main() {
  const env = getEnv();
  const apiKey = env.SCRAPINGDOG_API_KEY;
  if (!apiKey || apiKey === 'your_scrapingdog_api_key_here') {
    console.error(
      'Missing SCRAPINGDOG_API_KEY in .env (or environment). Copy .env.example to .env and set your key first.',
    );
    process.exit(1);
  }

  const mapsOnly = process.argv.includes('--maps-only');
  const ll = '@26.9124,75.7873,14z';

  // 1-2. Maps Search page 0 and page 20 (Scrapingdog uses `query`, not `q`)
  const mapsPage0 = await fetchScrapingdog(
    '/google_maps',
    { query: 'cafe', ll, page: 0, domain: 'google.co.in', language: 'en' },
    apiKey,
  );
  await saveRaw('maps_cafe_page0.json', mapsPage0.data);

  const mapsPage20 = await fetchScrapingdog(
    '/google_maps',
    { query: 'cafe', ll, page: 20, domain: 'google.co.in', language: 'en' },
    apiKey,
  );
  await saveRaw('maps_cafe_page20.json', mapsPage20.data);

  const placesList = extractPlacesList(mapsPage0.data);
  const firstPlace = placesList[0] || {};
  const placeId = firstPlace.place_id || firstPlace.placeId || null;
  const dataId = firstPlace.data_id || firstPlace.dataId || null;
  console.log('Maps page 0 count:', placesList.length);
  console.log('First place title & address:', firstPlace.title, '|', firstPlace.address);
  console.log('Extracted ids:', { placeId, dataId });

  // 3. Maps Places
  if (placeId) {
    const placesRes = await fetchScrapingdog(
      '/google_maps/places',
      { place_id: placeId },
      apiKey,
    );
    await saveRaw('maps_places.json', placesRes.data);
  }

  // 4-5. Maps Reviews (+ optional topic_id call)
  if (dataId) {
    const reviewsRes = await fetchScrapingdog(
      '/google_maps/reviews',
      { data_id: dataId, language: 'en', sort_by: 'qualityScore' },
      apiKey,
    );
    const sanitized = sanitizeReviewsPayload(reviewsRes.data);
    await saveRaw('maps_reviews.json', sanitized);

    const topics = extractTopicsList(sanitized);
    const firstTopicId = topics[0]?.id || topics[0]?.topic_id || null;
    if (firstTopicId) {
      const topicRes = await fetchScrapingdog(
        '/google_maps/reviews',
        { data_id: dataId, language: 'en', sort_by: 'qualityScore', topic_id: firstTopicId },
        apiKey,
      );
      await saveRaw('maps_reviews_topic.json', sanitizeReviewsPayload(topicRes.data));
    }
  }

  if (!mapsOnly) {
    // 6-7. Google Search: rent + reddit
    const googleRent = await fetchScrapingdog(
      '/google',
      {
        query: 'shop rent per sq ft Jaipur',
        results: 10,
        country: 'in',
        domain: 'google.co.in',
        page: 0,
      },
      apiKey,
    );
    await saveRaw('google_search_rent.json', googleRent.data);

    const googleReddit = await fetchScrapingdog(
      '/google',
      {
        query: 'site:reddit.com cafe Jaipur',
        results: 10,
        country: 'in',
        domain: 'google.co.in',
        page: 0,
      },
      apiKey,
    );
    await saveRaw('google_search_reddit.json', googleReddit.data);

    // 8-9. Brave Search: rent + reddit
    const braveRent = await fetchScrapingdog(
      '/brave/search',
      { query: 'shop rent per sq ft Jaipur', country: 'in', lang: 'en' },
      apiKey,
    );
    await saveRaw('brave_search_rent.json', braveRent.data);

    const braveReddit = await fetchScrapingdog(
      '/brave/search',
      { query: 'site:reddit.com cafe Jaipur', country: 'in', lang: 'en' },
      apiKey,
    );
    await saveRaw('brave_search_reddit.json', braveReddit.data);
  }

  // 10. Nominatim Jaipur bounding box
  await fetchNominatimJaipur();

  console.log('Probe complete.');
}

main().catch((err) => {
  console.error('Probe failed:', err);
  process.exit(1);
});
