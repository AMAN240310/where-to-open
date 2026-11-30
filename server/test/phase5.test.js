import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { REPO_ROOT } from '../src/config/env.js';
import {
  runDeepCheck,
  selectTopZoneCompetitors,
  truncateReviewText,
} from '../src/services/deepcheck.js';

test('selectTopZoneCompetitors picks top 3 by reviewCount among rating < 4.3', () => {
  const places = [
    { placeId: 'p1', dataId: 'd1', zoneId: 'z1', rating: 4.8, reviewCount: 5000 },
    { placeId: 'p2', dataId: 'd2', zoneId: 'z1', rating: 4.1, reviewCount: 300 },
    { placeId: 'p3', dataId: 'd3', zoneId: 'z1', rating: 3.9, reviewCount: 900 },
    { placeId: 'p4', dataId: 'd4', zoneId: 'z1', rating: 4.2, reviewCount: 700 },
    { placeId: 'p5', dataId: 'd5', zoneId: 'z1', rating: 3.7, reviewCount: 150 },
    { placeId: 'p6', dataId: 'd6', zoneId: 'z2', rating: 3.5, reviewCount: 2000 },
  ];

  const chosen = selectTopZoneCompetitors(places, 'z1', 3);
  assert.deepEqual(
    chosen.map((p) => p.placeId),
    ['p3', 'p4', 'p2'],
  );
});

test('truncateReviewText cleans HTML breaks and truncates long reviews', () => {
  const txt = truncateReviewText('Hello<br><br>world ' + 'a'.repeat(500), 40);
  assert.ok(txt.length <= 40);
  assert.ok(txt.endsWith('…'));
  assert.ok(!txt.includes('<br>'));
});

test('runDeepCheck fetches Places/Reviews, grounds reviewIds, and merges per zone', async () => {
  const rawReviews = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'fixtures', 'raw', 'maps_reviews.json'), 'utf8'),
  );
  const fakeJob = {
    scanId: 'scan-1',
    status: 'completed',
    finalZones: [
      { id: 'z1', name: 'Ashok Nagar', competitorCount: 10, avgRating: 4.1, totalReviews: 2000 },
      { id: 'z2', name: 'Vaishali Nagar', competitorCount: 8, avgRating: 4.6, totalReviews: 1500 },
    ],
    places: [
      {
        placeId: 'p1',
        dataId: 'd1',
        name: 'Weak Spot Cafe',
        zoneId: 'z1',
        rating: 3.9,
        reviewCount: 420,
      },
      {
        placeId: 'p2',
        dataId: 'd2',
        name: 'Strong Cafe',
        zoneId: 'z2',
        rating: 4.7,
        reviewCount: 900,
      },
    ],
  };

  let placesCalls = 0;
  let reviewsCalls = 0;

  const fakeApiClient = {
    async mapsPlaces() {
      placesCalls += 1;
      return { data: { place_results: { title: 'Weak Spot Cafe' } } };
    },
    async mapsReviews() {
      reviewsCalls += 1;
      return {
        data: {
          reviews_results: rawReviews.reviews_results.slice(0, 5).map((r) => ({
            review_id: r.review_id,
            rating: r.rating,
            text: r.snippet,
          })),
          pagination: {},
        },
      };
    },
  };

  const fakeLlm = async (prompt) => {
    if (prompt.includes('Analyze the reviews below')) {
      return {
        complaints: [
          { theme: 'Slow service', reviewIds: ['r1', 'r999-hallucinated'] },
          { theme: 'Ungrounded theme', reviewIds: ['r999'] },
        ],
        strengths: [{ theme: 'Good ambience', reviewIds: ['r2'] }],
        priceMentions: [
          { text: '₹600', reviewId: 'r1' },
          { text: 'fake', reviewId: 'r999' },
        ],
      };
    }
    return {
      topComplaints: [{ theme: 'Slow service', placesAffected: 1 }],
      topStrengths: [{ theme: 'Good ambience', placesAffected: 1 }],
      positioning: 'Beat Slow service with counter pickup and fast prep.',
    };
  };

  const res = await runDeepCheck(
    { scanId: 'scan-1' },
    {
      apiClient: fakeApiClient,
      llmJsonFn: fakeLlm,
      env: { MAX_CREDITS_PER_SCAN: 700 },
      getJobFn: () => fakeJob,
    },
  );

  assert.equal(placesCalls, 1);
  assert.equal(reviewsCalls, 1); // pagination={} so 1 call
  assert.ok(res.insightsByZone.z1);
  const placeInsight = res.insightsByZone.z1.places[0];
  assert.deepEqual(placeInsight.complaints, [{ theme: 'Slow service', reviewIds: ['r1'] }]);
  assert.deepEqual(placeInsight.priceMentions, [{ text: '₹600', reviewId: 'r1' }]);
  assert.equal(res.insightsByZone.z2.places.length, 0); // rating 4.7 >= 4.3 skipped
});
