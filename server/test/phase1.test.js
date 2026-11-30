import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { REPO_ROOT } from '../src/config/env.js';
import { JsonFileCache } from '../src/infra/cache.js';
import {
  createApiClient,
  createScanBudget,
  CreditLimitError,
  DemoCacheMissError,
} from '../src/services/apiClient.js';
import { buildGrid } from '../src/services/grid.js';
import { geocodeLocation, searchCities } from '../src/services/geocode.js';
import {
  assignZoneId,
  disambiguateZoneNames,
  extractLocality,
  nameZoneFromPlaces,
  PAGE_SIZE,
  parseMapsPlaces,
} from '../src/services/mapsParser.js';

test('parseMapsPlaces parses real Phase 0 Jaipur cafe fixture', () => {
  const raw = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'fixtures', 'raw', 'maps_cafe_page0.json'), 'utf8'),
  );
  const places = parseMapsPlaces(raw);
  assert.equal(places.length, PAGE_SIZE);
  assert.equal(places[0].name, 'Sequoia Café');
  assert.equal(places[0].placeId, 'ChIJfw8u8Qy3bTkRZI8WbHpjUqc');
  assert.equal(places[0].dataId, '0x396db70cf12e0f7f:0xa752637a6c168f64');
  assert.equal(places[0].priceLevel, null);
  assert.equal(typeof places[0].lat, 'number');
  assert.equal(typeof places[0].lng, 'number');
});

test('extractLocality and zone assignment work on Jaipur addresses and coordinates', () => {
  assert.equal(
    extractLocality(
      'The Utopia, 1st Floor Plot. 190, Ram Gali, 1, Panchwati Cir, Raja Park, Jaipur, Rajasthan 302004, India',
      'Jaipur',
    ),
    'Raja Park',
  );
  assert.equal(
    extractLocality(
      'Plot no. 4, Durgadas Colony, C Scheme, Ashok Nagar, Jaipur, Jaipur Nagar Nigam Area, Rajasthan 302001, India',
      'Jaipur',
    ),
    'Ashok Nagar',
  );

  const zones = buildGrid({ south: 26.82, west: 75.70, north: 26.99, east: 75.88 }, 3);
  assert.equal(zones.length, 9);

  // Out-of-grid coordinates are excluded (returns null)
  const outsideId = assignZoneId({ lat: 10, lng: 10 }, zones, 'z5');
  assert.equal(outsideId, null);

  const zoneName = nameZoneFromPlaces(
    0,
    [
      { address: 'A, Raja Park, Jaipur, Rajasthan' },
      { address: 'B, Raja Park, Jaipur, Rajasthan' },
      { address: 'C, Pink City, Jaipur, Rajasthan' },
    ],
    'Jaipur',
  );
  assert.equal(zoneName, 'Raja Park');

  // Delhi addresses skip generic "New Delhi" / "South Delhi" wrapper to pick real locality
  assert.equal(
    extractLocality('Shop 12, Block B, Connaught Place, New Delhi, Delhi 110001, India', 'Delhi'),
    'Connaught Place',
  );
  assert.equal(
    extractLocality('Main Market, Hauz Khas, South Delhi, New Delhi, Delhi 110016, India', 'Delhi, Delhi, India'),
    'Hauz Khas',
  );

  // Duplicate zone names are disambiguated using unique localities or cardinal direction
  const dupZones = [
    { id: 'z1', name: 'New Delhi', center: { lat: 28.7, lng: 77.1 } },
    { id: 'z2', name: 'New Delhi', center: { lat: 28.6, lng: 77.2 } },
  ];
  const placesByZone = new Map([
    ['z1', [{ address: 'Block A, Rohini, New Delhi, Delhi 110085, India' }]],
    ['z2', [{ address: 'Block B, Connaught Place, New Delhi, Delhi 110001, India' }]],
  ]);
  const named = disambiguateZoneNames(dupZones, placesByZone, 'Delhi');
  assert.equal(named[0].name, 'Rohini');
  assert.equal(named[1].name, 'Connaught Place');
});

test('apiClient caches responses, enforces budget, blocks DEMO_MODE misses, and strips review PII', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wto-cache-'));
  const cache = new JsonFileCache(tmpDir);
  let networkCalls = 0;

  const mockFetch = async (url) => {
    networkCalls += 1;
    const isReviews = String(url).includes('/google_maps/reviews');
    const body = isReviews
      ? {
          topics: [],
          reviews_results: [
            {
              review_id: 'rev1',
              rating: 4,
              snippet: 'Great coffee',
              date: '1 week ago',
              user: { name: 'Secret Reviewer', link: 'https://google.com/user/123' },
              images: ['https://example.com/photo.jpg'],
              response: { response_from_owner_string: 'Thanks Secret Reviewer!' },
            },
          ],
          pagination: { next: 'https://api.scrapingdog.com/x?api_key=SECRET123' },
        }
      : { search_results: [{ title: 'Test Cafe', place_id: 'p1', data_id: 'd1' }] };

    return new Response(JSON.stringify(body), { status: 200 });
  };

  const client = createApiClient({
    cache,
    env: { SCRAPINGDOG_API_KEY: 'test-key', DEMO_MODE: false, CONCURRENCY: 2 },
    fetchImpl: mockFetch,
  });

  const budget = createScanBudget(20);
  const first = await client.mapsSearch({ query: 'cafe', ll: '@26.9,75.7,14z', page: 0 }, { scanBudget: budget });
  assert.equal(first.fromCache, false);
  assert.equal(budget.spent, 5);
  assert.equal(networkCalls, 1);

  const second = await client.mapsSearch({ query: 'cafe', ll: '@26.9,75.7,14z', page: 0 }, { scanBudget: budget });
  assert.equal(second.fromCache, true);
  assert.equal(budget.spent, 5);
  assert.equal(networkCalls, 1);

  const rev = await client.mapsReviews({ data_id: 'd1', language: 'en' }, { scanBudget: budget });
  assert.equal(budget.spent, 15);
  const item = rev.data.reviews_results[0];
  assert.equal(item.text, 'Great coffee');
  assert.equal(item.user, undefined);
  assert.equal(item.images, undefined);
  assert.equal(item.response, undefined);
  assert.ok(!JSON.stringify(rev.data).includes('SECRET123'));

  // Budget limit check (remaining 5 < 10 for reviews)
  await assert.rejects(
    () => client.mapsReviews({ data_id: 'd2' }, { scanBudget: budget }),
    CreditLimitError,
  );

  // DEMO_MODE=true throws DemoCacheMissError on uncached call without touching network
  const demoClient = createApiClient({
    cache,
    env: { SCRAPINGDOG_API_KEY: 'test-key', DEMO_MODE: true, CONCURRENCY: 2 },
    fetchImpl: mockFetch,
  });
  await assert.rejects(
    () => demoClient.mapsSearch({ query: 'dentist', ll: '@26.9,75.7,14z', page: 0 }),
    DemoCacheMissError,
  );
  assert.equal(networkCalls, 2);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('searchCities and geocodeLocation resolve local fallbacks and Open-Meteo results with caching', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wto-geo-'));
  const cache = new JsonFileCache(tmpDir);
  let remoteCalls = 0;

  const mockFetch = async (url) => {
    remoteCalls += 1;
    assert.ok(String(url).includes('geocoding-api.open-meteo.com'));
    return new Response(
      JSON.stringify({
        results: [
          {
            name: 'Shimla',
            latitude: 31.10442,
            longitude: 77.16662,
            feature_code: 'PPLA',
            country_code: 'IN',
            country: 'India',
            admin1: 'Himachal Pradesh',
            population: 171817,
          },
          {
            name: 'Shimla Airport',
            latitude: 31.0818,
            longitude: 77.068,
            feature_code: 'AIRP',
            country_code: 'IN',
            country: 'India',
            admin1: 'Himachal Pradesh',
          },
        ],
      }),
      { status: 200 },
    );
  };

  // Local fallback match works in DEMO_MODE with 0 remote calls
  const localResults = await searchCities('chen', {
    cache,
    env: { DEMO_MODE: true },
    fetchImpl: mockFetch,
  });
  assert.equal(localResults[0].name, 'Chennai');
  assert.equal(remoteCalls, 0);

  // Unknown city queries Open-Meteo, filters AIRP out when settlement exists, and caches
  const remoteResults = await searchCities('Shimla', {
    cache,
    env: { DEMO_MODE: false },
    fetchImpl: mockFetch,
  });
  assert.equal(remoteResults.length, 1);
  assert.equal(remoteResults[0].name, 'Shimla');
  assert.equal(remoteResults[0].displayName, 'Shimla, Himachal Pradesh, India');
  assert.equal(remoteCalls, 1);

  const geocoded = await geocodeLocation(
    { city: 'Shimla' },
    { cache, env: { DEMO_MODE: false }, fetchImpl: mockFetch },
  );
  assert.equal(geocoded.source, 'open-meteo');
  assert.equal(geocoded.center.lat, 31.10442);
  assert.equal(remoteCalls, 1);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
