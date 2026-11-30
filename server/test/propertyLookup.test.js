import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPropertyEstimate,
  canonicalizeUrl,
  deduplicateComparables,
  extractCandidatesDeterministically,
  extractListingId,
  runPropertyLookup,
  validateAndNormalizeCandidates,
} from '../src/services/propertyLookup.js';
import { assignPlaceToZone } from '../src/services/mapsParser.js';
import { buildGrid } from '../src/services/grid.js';
import { subdivideZone } from '../src/services/scanPipeline.js';
import { buildAppliedZoneCost, calcBreakEvenPerDay } from '@where-to-open/shared/estimate.js';

function makeMemoryCache() {
  const store = new Map();
  return {
    async get(key) {
      return store.has(key) ? { hit: true, value: store.get(key) } : { hit: false };
    },
    async set(key, value) {
      store.set(key, value);
    },
  };
}
import { answerGroundedQuestion } from '@where-to-open/shared/qa.js';
import { buildReportPdf } from '../../client/src/utils/exportPdf.js';
import { applyLookupResultIfCurrent, lookupKey } from '../../client/src/utils/propertyState.js';

function makeCompletedJob() {
  const zones = buildGrid({ south: 26.85, west: 75.75, north: 26.94, east: 75.84 }, 3).map(
    (z, idx) => ({
      ...z,
      name: idx === 3 ? 'Vaishali Nagar' : `Zone ${idx + 1}`,
      score: 90 - idx * 8,
      verdict: idx < 3 ? 'go' : idx < 6 ? 'maybe' : 'avoid',
      confidence: 'high',
      competitorCount: 4 + idx,
      avgRating: 4.1,
      lowRatedShare: 0.25,
      totalReviews: 500,
      anchorCounts: { colleges: 4, offices: 3 },
      reasons: ['4 competitors, 7 anchors nearby'],
    }),
  );

  return {
    id: 'scan-prop-1',
    status: 'completed',
    plan: {
      city: 'Jaipur',
      businessType: 'Cafe',
      bbox: { south: 26.85, west: 75.75, north: 26.94, east: 75.84 },
      competitorQueries: ['cafe in Jaipur'],
      anchors: [{ label: 'colleges', query: 'college in Jaipur', weight: 1 }],
    },
    finalZones: zones,
    places: [],
    insightsByZone: {},
    costsByZone: {},
  };
}

test('runPropertyLookup validates required fields and rejects bad requests before external calls', async () => {
  const job = makeCompletedJob();
  let apiCalled = false;
  const apiClient = {
    async googleSearch() {
      apiCalled = true;
      return { data: { organic_results: [] } };
    },
    async braveSearch() {
      apiCalled = true;
      return { data: { organic_results: [] } };
    },
  };

  await assert.rejects(
    () =>
      runPropertyLookup(
        {
          scanId: '',
          zoneId: 'z4',
          transactionType: 'lease',
          premisesType: 'shop',
          targetAreaSqft: 600,
        },
        { apiClient, getJobFn: () => job },
      ),
    (err) => err.code === 'INVALID_PROPERTY_INPUT' && err.status === 400,
  );

  await assert.rejects(
    () =>
      runPropertyLookup(
        {
          scanId: 'scan-prop-1',
          zoneId: 'z4',
          transactionType: 'lease',
          premisesType: 'shop',
          targetAreaSqft: -100,
        },
        { apiClient, getJobFn: () => job },
      ),
    (err) => err.code === 'INVALID_PROPERTY_INPUT' && err.status === 400,
  );

  await assert.rejects(
    () =>
      runPropertyLookup(
        {
          scanId: 'missing-scan',
          zoneId: 'z4',
          transactionType: 'lease',
          premisesType: 'shop',
          targetAreaSqft: 600,
        },
        { apiClient, getJobFn: () => null },
      ),
    (err) => err.code === 'SCAN_NOT_FOUND' && err.status === 404,
  );

  assert.equal(apiCalled, false);
});

test('runPropertyLookup enforces configurable credit cap', async () => {
  const job = makeCompletedJob();
  const apiClient = {
    async googleSearch(_p, { scanBudget }) {
      scanBudget.reserve(5);
      return { data: { organic_results: [] } };
    },
    async braveSearch(_p, { scanBudget }) {
      scanBudget.reserve(5);
      return { data: { organic_results: [] } };
    },
  };

  await assert.rejects(
    () =>
      runPropertyLookup(
        {
          scanId: 'scan-prop-1',
          zoneId: 'z4',
          transactionType: 'lease',
          premisesType: 'shop',
          targetAreaSqft: 600,
        },
        {
          apiClient,
          cache: makeMemoryCache(),
          env: { MAX_CREDITS_PER_PROPERTY_LOOKUP: 4, MAX_CREDITS_PER_SCAN: 4 },
          getJobFn: () => job,
        },
      ),
    (err) => err.code === 'CREDIT_LIMIT_EXCEEDED',
  );
});

test('extracts and normalizes monthly lease, annual /12 rent, Indian lakh/crore sale prices, and rejects invalid/wrong-locality listings', () => {
  const snippets = [
    {
      id: 's1',
      title: 'Commercial shop for rent in Vaishali Nagar, Jaipur',
      domain: '99acres.com',
      url: 'https://www.99acres.com/shop-vaishali-id-123456?utm_source=google',
      canonicalUrl: canonicalizeUrl('https://www.99acres.com/shop-vaishali-id-123456?utm_source=google'),
      listingId: '123456',
      snippet: 'Ground floor commercial shop 600 sq ft carpet area for rent at Rs 72,000 per month. Security deposit Rs 2,16,000.',
      geoScope: 'locality',
    },
    {
      id: 's2',
      title: 'Retail showroom for lease in Vaishali Nagar Jaipur',
      domain: 'magicbricks.com',
      url: 'https://magicbricks.com/showroom-vaishali-spid-998877',
      canonicalUrl: 'https://magicbricks.com/showroom-vaishali-spid-998877',
      listingId: '998877',
      snippet: 'Carpet area 800 sqft shop for rent at Rs 12 lakh per year in Vaishali Nagar.',
      geoScope: 'locality',
    },
    {
      id: 's3',
      title: 'Shop for rent in Bandra West, Mumbai',
      domain: 'housing.com',
      url: 'https://housing.com/mumbai-shop-555555',
      canonicalUrl: 'https://housing.com/mumbai-shop-555555',
      listingId: '555555',
      snippet: '600 sq ft shop for rent at Rs 95,000/month in Bandra West, Mumbai.',
      geoScope: 'locality',
    },
    {
      id: 's4',
      title: 'Vaishali Nagar Rent Trends and Market Guide 2025',
      domain: 'blog.example.in',
      url: 'https://blog.example.in/vaishali-rent-trends',
      canonicalUrl: 'https://blog.example.in/vaishali-rent-trends',
      listingId: null,
      snippet: 'Average rent in Vaishali Nagar Jaipur ranges from Rs 80 to Rs 150 per sq ft.',
      geoScope: 'locality',
    },
    {
      id: 's5',
      title: '2 BHK Residential Apartment for rent in Vaishali Nagar Jaipur',
      domain: 'nobroker.in',
      url: 'https://nobroker.in/flat-777777',
      canonicalUrl: 'https://nobroker.in/flat-777777',
      listingId: '777777',
      snippet: '900 sq ft 2 BHK flat for rent at Rs 25,000 per month.',
      geoScope: 'locality',
    },
    {
      id: 's6',
      title: 'Commercial space for lease in Vaishali Nagar Jaipur',
      domain: 'olx.in',
      url: 'https://olx.in/shop-654321',
      canonicalUrl: 'https://olx.in/shop-654321',
      listingId: '654321',
      snippet: '650 sq ft space in Vaishali Nagar. Security deposit Rs 1,50,000.',
      geoScope: 'locality',
    },
  ];

  const rawLease = extractCandidatesDeterministically(snippets, {
    locality: 'Vaishali Nagar',
    city: 'Jaipur',
    transactionType: 'lease',
  });
  const { valid, rejected } = validateAndNormalizeCandidates(rawLease, snippets, {
    locality: 'Vaishali Nagar',
    city: 'Jaipur',
    transactionType: 'lease',
  });

  assert.equal(valid.length, 2);
  const byId = Object.fromEntries(valid.map((v) => [v.listingId, v]));
  assert.equal(byId['123456'].ratePerSqft, 120); // 72000 / 600
  assert.equal(byId['123456'].areaBasis, 'carpet');
  assert.equal(byId['123456'].floor, 'ground');
  assert.match(byId['123456'].depositText || '', /2,16,000/);

  // Annual rent 12 lakh / 12 = 100,000/mo -> 100000 / 800 = 125/sqft/mo
  assert.equal(byId['998877'].askingAmount, 100000);
  assert.equal(byId['998877'].ratePerSqft, 125);
  assert.equal(byId['998877'].rentPeriod, 'month');

  // Ensure wrong-city (s3), market summary (s4), residential (s5), and deposit-only (s6) never pass
  const validUrls = new Set(valid.map((v) => v.sourceUrl));
  assert.equal(validUrls.has('https://housing.com/mumbai-shop-555555'), false);
  assert.equal(validUrls.has('https://blog.example.in/vaishali-rent-trends'), false);
  assert.equal(validUrls.has('https://nobroker.in/flat-777777'), false);
  assert.equal(validUrls.has('https://olx.in/shop-654321'), false);
  assert.ok(rejected.length >= 1);

  // Also verify validateAndNormalizeCandidates rejects forged/LLM candidates for s4, s5, s6
  const forged = validateAndNormalizeCandidates(
    [
      { snippetId: 's4', askingAmount: 100, amountKind: 'per_sqft', area: 600, areaUnit: 'sqft' },
      { snippetId: 's5', askingAmount: 25000, amountKind: 'total', area: 900, areaUnit: 'sqft' },
      { snippetId: 's6', askingAmount: 150000, amountKind: 'total', area: 650, areaUnit: 'sqft' },
    ],
    snippets,
    { locality: 'Vaishali Nagar', city: 'Jaipur', transactionType: 'lease' },
  );
  assert.equal(forged.valid.length, 0);
  assert.equal(forged.rejected.length, 3);

  // Sale price parsing with Crore + Lakh
  const buySnippets = [
    {
      id: 'b1',
      title: 'Commercial showroom for sale in Vaishali Nagar Jaipur',
      domain: '99acres.com',
      url: 'https://99acres.com/buy-vaishali-spid-111222',
      canonicalUrl: 'https://99acres.com/buy-vaishali-spid-111222',
      listingId: '111222',
      snippet: '1,000 sq ft carpet area showroom for sale at Rs 1.5 Crore in Vaishali Nagar Jaipur.',
      geoScope: 'locality',
    },
    {
      id: 'b2',
      title: 'Office space for sale in Vaishali Nagar Jaipur',
      domain: 'magicbricks.com',
      url: 'https://magicbricks.com/buy-vaishali-id-333444',
      canonicalUrl: 'https://magicbricks.com/buy-vaishali-id-333444',
      listingId: '333444',
      snippet: '500 sq ft super built up office for sale at Rs 65 Lakh in Vaishali Nagar Jaipur.',
      geoScope: 'locality',
    },
  ];
  const rawBuy = extractCandidatesDeterministically(buySnippets, {
    locality: 'Vaishali Nagar',
    city: 'Jaipur',
    transactionType: 'buy',
  });
  const buyRes = validateAndNormalizeCandidates(rawBuy, buySnippets, {
    locality: 'Vaishali Nagar',
    city: 'Jaipur',
    transactionType: 'buy',
  });
  assert.equal(buyRes.valid.length, 2);
  assert.equal(buyRes.valid[0].askingAmount, 15000000);
  assert.equal(buyRes.valid[0].ratePerSqft, 15000);
  assert.equal(buyRes.valid[1].askingAmount, 6500000);
  assert.equal(buyRes.valid[1].ratePerSqft, 13000);
});

test('deduplicateComparables collapses canonical URLs, listing IDs, and cross-posted listings into single comparables', () => {
  const listings = [
    {
      sourceUrl: 'https://99acres.com/shop-a?utm_source=x',
      canonicalUrl: canonicalizeUrl('https://99acres.com/shop-a?utm_source=x'),
      listingId: extractListingId('https://99acres.com/shop-a-id-888999', ''),
      locality: 'Vaishali Nagar',
      premisesType: 'shop',
      areaSqft: 600,
      ratePerSqft: 120,
      areaBasis: 'carpet',
      floor: 'ground',
      sources: [{ url: 'https://99acres.com/shop-a', domain: '99acres.com', title: 'A', evidenceText: '600 sqft' }],
    },
    {
      sourceUrl: 'https://magicbricks.com/shop-vaishali-copy',
      canonicalUrl: 'https://magicbricks.com/shop-vaishali-copy',
      listingId: null,
      locality: 'Vaishali Nagar',
      premisesType: 'shop',
      areaSqft: 605, // within 2%
      ratePerSqft: 121, // within 2%
      areaBasis: 'unspecified',
      floor: 'ground',
      depositText: '3 months deposit',
      sources: [{ url: 'https://magicbricks.com/shop-vaishali-copy', domain: 'magicbricks.com', title: 'B', evidenceText: '605 sqft' }],
    },
    {
      sourceUrl: 'https://housing.com/other-shop',
      canonicalUrl: 'https://housing.com/other-shop',
      listingId: '444555',
      locality: 'Vaishali Nagar',
      premisesType: 'shop',
      areaSqft: 900,
      ratePerSqft: 140,
      areaBasis: 'carpet',
      floor: 'ground',
      sources: [{ url: 'https://housing.com/other-shop', domain: 'housing.com', title: 'C', evidenceText: '900 sqft' }],
    },
  ];

  const deduped = deduplicateComparables(listings);
  assert.equal(deduped.length, 2);
  assert.equal(deduped[0].sources.length, 2);
  assert.equal(deduped[0].depositText, '3 months deposit');
});

test('buildPropertyEstimate separates carpet vs super built-up and distinguishes sufficient vs limited vs none', () => {
  const carpetComps = [
    { premisesType: 'shop', areaSqft: 550, ratePerSqft: 110, areaBasis: 'carpet', floor: 'ground', geoScope: 'locality' },
    { premisesType: 'shop', areaSqft: 600, ratePerSqft: 125, areaBasis: 'carpet', floor: 'ground', geoScope: 'locality' },
    { premisesType: 'shop', areaSqft: 650, ratePerSqft: 140, areaBasis: 'carpet', floor: 'ground', geoScope: 'locality' },
  ];
  const sbuaComp = [
    { premisesType: 'shop', areaSqft: 600, ratePerSqft: 95, areaBasis: 'super_built_up', floor: 'ground', geoScope: 'locality' },
  ];

  const sufficient = buildPropertyEstimate([...carpetComps, ...sbuaComp], {
    targetAreaSqft: 600,
    premisesType: 'shop',
  });
  assert.equal(sufficient.evidenceState, 'sufficient');
  assert.equal(sufficient.conflictingAreaBases, true);
  assert.equal(sufficient.areaBasisUsed, 'carpet');
  assert.equal(sufficient.comparableCount, 3);
  assert.equal(sufficient.otherBasisComparables.length, 1);
  assert.equal(sufficient.medianRatePerSqft, 125);
  assert.equal(sufficient.estimatedTotal, 75000);

  const limited = buildPropertyEstimate(carpetComps.slice(0, 2), {
    targetAreaSqft: 600,
    premisesType: 'shop',
  });
  assert.equal(limited.evidenceState, 'limited');
  assert.equal(limited.comparableCount, 2);
  assert.equal(limited.medianRatePerSqft, null);
  assert.equal(limited.estimatedTotal, null);

  const none = buildPropertyEstimate([], { targetAreaSqft: 600, premisesType: 'shop' });
  assert.equal(none.evidenceState, 'none');
  assert.equal(none.estimatedTotal, null);
});

test('runPropertyLookup supports non-top-3 zone, labels city fallback low confidence, and uses cache on repeat', async () => {
  const job = makeCompletedJob();
  let calls = 0;
  const apiClient = {
    async googleSearch(params, { scanBudget }) {
      calls += 1;
      scanBudget.reserve(5);
      // City fallback returns 3 comparable shops in Jaipur when locality results are empty
      if (!String(params.query).includes('Vaishali Nagar')) {
        return {
          data: {
            organic_results: [
              {
                title: 'Shop for rent in Jaipur',
                link: 'https://99acres.com/jaipur-shop-id-100001',
                snippet: '500 sq ft carpet commercial shop for rent at Rs 50,000 per month in Jaipur.',
              },
              {
                title: 'Retail shop for rent in Jaipur',
                link: 'https://magicbricks.com/jaipur-shop-id-100002',
                snippet: '600 sq ft carpet shop for rent at Rs 66,000/month in Jaipur.',
              },
              {
                title: 'Commercial showroom for rent in Jaipur',
                link: 'https://housing.com/jaipur-shop-id-100003',
                snippet: '700 sq ft carpet retail shop for rent at Rs 84,000 per month in Jaipur.',
              },
            ],
          },
        };
      }
      return { data: { organic_results: [] } };
    },
    async braveSearch(_params, { scanBudget }) {
      calls += 1;
      scanBudget.reserve(5);
      return { data: { organic_results: [] } };
    },
  };

  const cache = makeMemoryCache();
  const req = {
    scanId: 'scan-prop-1',
    zoneId: 'z4', // Outside top 3 (ranked 4th, 'maybe')
    transactionType: 'lease',
    premisesType: 'shop',
    targetAreaSqft: 600,
  };

  const llmJsonFn = async () => {
    throw new Error('use deterministic extractor in offline unit test');
  };

  const first = await runPropertyLookup(req, { apiClient, llmJsonFn, cache, getJobFn: () => job });
  assert.equal(first.zoneId, 'z4');
  assert.equal(first.evidenceState, 'sufficient');
  assert.equal(first.geoFallbackUsed, true);
  assert.equal(first.confidence, 'low');
  assert.equal(first.medianRatePerSqft, 110);
  assert.equal(first.creditsSpent, 15);
  assert.equal(first.fromCache, false);

  const prevCalls = calls;
  const second = await runPropertyLookup(req, { apiClient, llmJsonFn, cache, getJobFn: () => job });
  assert.equal(second.fromCache, true);
  assert.equal(second.creditsSpent, 0);
  assert.equal(calls, prevCalls);
});

test('quote parity across buildAppliedZoneCost, exportPdf, and Grounded Q&A, plus stale lookup protection', () => {
  const job = makeCompletedJob();
  const z1 = job.finalZones[0];
  const appliedLease = buildAppliedZoneCost({
    zoneId: z1.id,
    costDefaults: {
      areaSqft: 600,
      staffMonthly: 60000,
      utilitiesMonthly: 20000,
      fitout: 500000,
      equipment: 400000,
      openingStock: 100000,
      licences: 20000,
      depositMonths: 3,
      workingCapitalMonths: 2,
      avgTicket: 300,
      marginPct: 50,
      operatingDays: 26,
    },
    quoteOverrides: { ownerMonthlyRent: 90000 },
    transactionType: 'lease',
  });

  assert.equal(appliedLease.appliedMonthlyRent, 90000);
  assert.equal(appliedLease.breakEven.base, calcBreakEvenPerDay(170000, 300, 50, 26));

  const costsByZone = { [z1.id]: appliedLease };
  const qaRes = answerGroundedQuestion({
    question: `What is the rent and break-even for ${z1.name}?`,
    zones: job.finalZones,
    places: [],
    insights: {},
    costs: costsByZone,
    businessType: 'Cafe',
  });
  assert.match(qaRes.answer, /90,000/);
  assert.match(qaRes.answer, new RegExp(String(appliedLease.breakEven.base)));

  const doc = buildReportPdf({
    plan: job.plan,
    rankedZones: job.finalZones,
    insightsByZone: {},
    costsByZone,
    focusZoneId: z1.id,
  });
  assert.ok(doc && typeof doc.save === 'function');

  // Stale lookup race protection when user switches zone or tab mid-flight
  const key = lookupKey('z4', 'lease');
  const latest = { [key]: 2 };
  const staleRes = applyLookupResultIfCurrent({
    requestId: 1,
    key,
    latestRequestIdByKey: latest,
    result: { medianRatePerSqft: 999 },
    prevLookups: {},
    prevErrors: {},
    prevLoading: { [key]: true },
  });
  assert.equal(staleRes.applied, false);
  assert.equal(staleRes.lookups[key], undefined);
});

test('assignPlaceToZone marks missing coordinates explicitly and subdivideZone never steals out-of-parent places', async () => {
  const zones = buildGrid({ south: 26.82, west: 75.70, north: 26.99, east: 75.88 }, 3);
  const missing = assignPlaceToZone(
    { name: 'No GPS Cafe', lat: null, lng: null },
    zones,
    'z5',
    { allowMissingCoordinates: true },
  );
  assert.equal(missing.excluded, false);
  assert.equal(missing.coordinatesMissing, true);
  assert.equal(missing.zoneId, 'z5');

  const outsideStudy = assignPlaceToZone(
    { name: 'Far Away Cafe', lat: 25.0, lng: 74.0 },
    zones,
    'z5',
  );
  assert.equal(outsideStudy.excluded, true);
  assert.equal(outsideStudy.zoneId, null);

  // Subdivide z5; mock search returning a competitor well outside z5 bounds + one inside z5
  const parentZone = zones.find((z) => z.id === 'z5');
  const insideLat = (parentZone.bounds.south + parentZone.bounds.north) / 2;
  const insideLng = (parentZone.bounds.west + parentZone.bounds.east) / 2;

  const job = {
    id: 'sub-test-1',
    status: 'completed',
    plan: {
      city: 'Jaipur',
      competitorQueries: ['cafe'],
      anchors: [{ label: 'offices', query: 'office', weight: 1 }],
    },
    finalZones: zones.map((z) => ({
      ...z,
      score: 50,
      verdict: 'maybe',
      confidence: 'low',
      competitorCount: 0,
      avgRating: 0,
      lowRatedShare: 0,
      totalReviews: 0,
      anchorCounts: { offices: 1 },
      reasons: [],
    })),
    places: [],
    insightsByZone: {},
    costsByZone: {},
    progress: { creditsSpent: 0 },
  };

  const apiClient = {
    async mapsSearch(_params, { scanBudget }) {
      scanBudget.reserve(1);
      return {
        data: {
          search_results: [
            {
              place_id: 'inside-1',
              title: 'Inside Parent Cafe',
              rating: 4.4,
              reviews: 40,
              gps_coordinates: { latitude: insideLat, longitude: insideLng },
            },
            {
              place_id: 'outside-parent-1',
              title: 'Outside Parent Zone Cafe',
              rating: 4.1,
              reviews: 20,
              gps_coordinates: { latitude: 26.825, longitude: 75.705 }, // Inside z1, OUTSIDE z5!
            },
          ],
        },
      };
    },
  };

  const res = await subdivideZone(
    { scanId: 'sub-test-1', zoneId: 'z5' },
    { apiClient, env: { MAX_CREDITS_PER_SCAN: 700 }, getJobFn: () => job },
  );

  const assignedSubIds = new Set(res.places.map((p) => p.placeId));
  assert.equal(assignedSubIds.has('inside-1'), true);
  assert.equal(assignedSubIds.has('outside-parent-1'), false);
});
