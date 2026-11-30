import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { REPO_ROOT } from '../src/config/env.js';
import { isOpenLateHours, parseMapsPlaces } from '../src/services/mapsParser.js';
import { answerZoneQuestion } from '../src/services/qa.js';
import { subdivideZone } from '../src/services/scanPipeline.js';

test('isOpenLateHours detects late-closing venues from operating_hours and real fixture', () => {
  assert.equal(isOpenLateHours({ monday: '9 AM–10 PM', friday: '9 AM–10 PM' }), false);
  assert.equal(isOpenLateHours({ monday: '9 AM–11 PM' }), true);
  assert.equal(isOpenLateHours({ monday: '11:30 AM–12 AM' }), true);
  assert.equal(isOpenLateHours({ monday: 'Open 24 hours' }), true);
  assert.equal(isOpenLateHours(null), null);

  const raw = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'fixtures', 'raw', 'maps_cafe_page0.json'), 'utf8'),
  );
  const parsed = parseMapsPlaces(raw);
  assert.ok(parsed.some((p) => p.openLate !== null));
});

test('answerZoneQuestion answers from cached zone data with grounded fallback', async () => {
  const zones = [
    {
      id: 'z5',
      name: 'Ashok Nagar',
      score: 60,
      verdict: 'go',
      confidence: 'high',
      competitorCount: 18,
      avgRating: 4.4,
      totalReviews: 25000,
      openLateGap: true,
      openLateCount: 1,
      knownHoursCount: 10,
      reasons: ['Strong anchor demand'],
    },
    {
      id: 'z3',
      name: 'Amer',
      score: 15,
      verdict: 'avoid',
      confidence: 'low',
      competitorCount: 3,
      avgRating: 4.2,
      totalReviews: 900,
      openLateGap: false,
      reasons: ['Few anchors'],
    },
  ];

  const least = await answerZoneQuestion(
    { question: 'Which zone has the least competition?', zones },
    {
      llmJsonFn: async () => {
        throw new Error('offline');
      },
    },
  );
  assert.ok(least.answer.includes('Amer'));
  assert.deepEqual(least.citedZoneIds, ['z3']);

  const late = await answerZoneQuestion(
    { question: 'Where is there a late-night gap?', zones },
    {
      llmJsonFn: async () => {
        throw new Error('offline');
      },
    },
  );
  assert.ok(late.answer.includes('Ashok Nagar'));
  assert.deepEqual(late.citedZoneIds, ['z5']);

  const fit = await answerZoneQuestion(
    {
      question: 'can you find restaurant type which best fits in this like for #1 region',
      zones,
      places: [
        { zoneId: 'z5', category: 'Fast food restaurant', rating: 3.7, reviewCount: 200 },
        { zoneId: 'z5', category: 'Fast food restaurant', rating: 3.8, reviewCount: 150 },
        { zoneId: 'z5', category: 'Cafe', rating: 4.4, reviewCount: 500 },
      ],
      plan: { businessType: 'restaurant' },
    },
    {
      llmJsonFn: async () => {
        throw new Error('offline');
      },
    },
  );
  assert.ok(fit.answer.includes('Ashok Nagar'));
  assert.ok(fit.answer.includes('Fast food restaurant'));
  assert.ok(fit.answer.toLowerCase().includes('late-night'));
  assert.deepEqual(fit.citedZoneIds, ['z5']);
});

test('subdivideZone splits a capped zone into 4 sub-zones and re-scores', async () => {
  const job = {
    scanId: 'scan-sub',
    status: 'completed',
    plan: {
      city: 'Jaipur',
      competitorQueries: ['cafe'],
      anchors: [{ label: 'colleges', query: 'college', weight: 1 }],
    },
    finalZones: [
      {
        id: 'z5',
        name: 'Ashok Nagar',
        bounds: { south: 26.87, west: 75.76, north: 26.93, east: 75.82 },
        center: { lat: 26.9, lng: 75.79 },
        competitorCount: 60,
        avgRating: 4.5,
        totalReviews: 20000,
        lowRatedShare: 0.2,
        anchorCounts: { colleges: 15 },
        capped: true,
        score: 50,
        verdict: 'go',
        reasons: [],
        confidence: 'low',
      },
      {
        id: 'z1',
        name: 'Jhotwara',
        bounds: { south: 26.93, west: 75.7, north: 26.99, east: 75.76 },
        center: { lat: 26.96, lng: 75.73 },
        competitorCount: 10,
        avgRating: 4.4,
        totalReviews: 2000,
        lowRatedShare: 0.1,
        anchorCounts: { colleges: 4 },
        capped: false,
        score: 20,
        verdict: 'avoid',
        reasons: [],
        confidence: 'medium',
      },
    ],
    places: [],
  };

  const fakeApiClient = {
    async mapsSearch({ query }, { scanBudget }) {
      scanBudget.reserve(5);
      return {
        data: {
          search_results: [
            {
              title: `${query} spot`,
              place_id: `p-${Math.random()}`,
              data_id: `d-${Math.random()}`,
              rating: 4.3,
              reviews: 120,
              address: 'C Scheme, Ashok Nagar, Jaipur, Rajasthan',
              gps_coordinates: { latitude: 26.9, longitude: 75.79 },
            },
          ],
        },
      };
    },
  };

  const res = await subdivideZone(
    { scanId: 'scan-sub', zoneId: 'z5' },
    {
      apiClient: fakeApiClient,
      env: { MAX_CREDITS_PER_SCAN: 700 },
      getJobFn: () => job,
    },
  );

  assert.equal(res.subZones.length, 4);
  assert.equal(res.finalZones.length, 5); // 1 untouched + 4 sub-zones
  assert.equal(res.creditsSpent, 40); // 4 subcells * (1 comp + 1 anchor) * 5
});
