import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEFAULT_WEIGHTS, rankNormalize, score } from '../score.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ZONES_FIXTURE_PATH = path.resolve(
  __dirname,
  '../../fixtures/contracts/zone.json',
);

function loadZonesFixture() {
  return JSON.parse(fs.readFileSync(ZONES_FIXTURE_PATH, 'utf8'));
}

test('rankNormalize handles ties, zero arrays, and distinct ranks', () => {
  assert.deepEqual(rankNormalize([0, 0, 0], 100), [0, 0, 0]);
  assert.deepEqual(rankNormalize([5, 5, 5], 100), [50, 50, 50]);
  assert.deepEqual(rankNormalize([10, 20, 30], 100), [0, 50, 100]);
  assert.deepEqual(rankNormalize([10, 20, 20, 30], 1), [0, 0.5, 0.5, 1]);
});

test('score ranks fixture zones into go / maybe / avoid thirds with template reasons', () => {
  const input = loadZonesFixture();
  const snapshot = structuredClone(input);

  const ranked = score(input);
  assert.deepEqual(input, snapshot, 'score() must not mutate input zones');
  assert.equal(ranked.length, 9);

  // Sorted descending by score
  for (let i = 1; i < ranked.length; i += 1) {
    assert.ok(ranked[i - 1].score >= ranked[i].score);
  }

  // Top third go, middle maybe, bottom avoid
  assert.deepEqual(
    ranked.slice(0, 3).map((z) => z.verdict),
    ['go', 'go', 'go'],
  );
  assert.deepEqual(
    ranked.slice(3, 6).map((z) => z.verdict),
    ['maybe', 'maybe', 'maybe'],
  );
  assert.deepEqual(
    ranked.slice(6, 9).map((z) => z.verdict),
    ['avoid', 'avoid', 'avoid'],
  );

  // Template reasons include real counts
  const top = ranked[0];
  assert.ok(top.reasons.some((r) => r.includes('colleges and offices nearby')));
  assert.ok(top.reasons.some((r) => r.includes('competitors')));
});

test('near-zero anchorDemand always forces avoid even with high review demand', () => {
  const zones = [
    {
      id: 'z1',
      name: 'No Anchors High Reviews',
      bounds: { south: 0, west: 0, north: 1, east: 1 },
      center: { lat: 0.5, lng: 0.5 },
      competitorCount: 4,
      avgRating: 3.8,
      totalReviews: 90000,
      lowRatedShare: 0.5,
      anchorCounts: { colleges: 0, offices: 0 },
      capped: false,
    },
    {
      id: 'z2',
      name: 'Balanced',
      bounds: { south: 0, west: 1, north: 1, east: 2 },
      center: { lat: 0.5, lng: 1.5 },
      competitorCount: 6,
      avgRating: 4.3,
      totalReviews: 1200,
      lowRatedShare: 0.2,
      anchorCounts: { colleges: 8, offices: 4 },
      capped: false,
    },
    {
      id: 'z3',
      name: 'Strong',
      bounds: { south: 0, west: 2, north: 1, east: 3 },
      center: { lat: 0.5, lng: 2.5 },
      competitorCount: 18,
      avgRating: 4.1,
      totalReviews: 8000,
      lowRatedShare: 0.3,
      anchorCounts: { colleges: 15, offices: 12 },
      capped: false,
    },
  ];

  const ranked = score(zones, {
    ...DEFAULT_WEIGHTS,
    anchorDemandWeight: 0.1,
    provenDemandWeight: 0.9,
  });

  const noAnchor = ranked.find((z) => z.id === 'z1');
  assert.equal(noAnchor.verdict, 'avoid');
  assert.equal(noAnchor.confidence, 'low'); // < 5 competitors
});

test('confidence is low when capped or <5 results, high when >=15 & >=500 reviews, else medium', () => {
  const zones = loadZonesFixture();
  const ranked = score(zones);
  const byId = new Map(ranked.map((z) => [z.id, z]));

  assert.equal(byId.get('z5').confidence, 'high'); // 18 competitors, 25990 reviews, uncapped
  assert.equal(byId.get('z6').confidence, 'low'); // capped: true
  assert.equal(byId.get('z3').confidence, 'low'); // 3 competitors (< 5)
  assert.equal(byId.get('z8').confidence, 'medium'); // 14 competitors (< 15), uncapped
});

test('custom weights re-rank zones deterministically', () => {
  const zones = loadZonesFixture();
  const byAnchors = score(zones, {
    anchorDemandWeight: 0.95,
    provenDemandWeight: 0.05,
    competitionPenalty: 0.1,
  });
  const byLowComp = score(zones, {
    anchorDemandWeight: 0.3,
    provenDemandWeight: 0.7,
    competitionPenalty: 0.85,
  });
  assert.notDeepEqual(
    byAnchors.map((z) => z.id),
    byLowComp.map((z) => z.id),
  );
});


test('score does not force a zone with real anchor evidence to avoid solely due to last relative anchor rank', () => {
  const zones = [
    {
      id: 'z1',
      name: 'Zone 1',
      competitorCount: 5,
      avgRating: 4.0,
      lowRatedShare: 0.4,
      totalReviews: 1200,
      anchorCounts: { colleges: 12, offices: 10 }, // 22 anchors (highest)
    },
    {
      id: 'z2',
      name: 'Zone 2',
      competitorCount: 20,
      avgRating: 4.5,
      lowRatedShare: 0.05,
      totalReviews: 200,
      anchorCounts: { colleges: 8, offices: 5 }, // 13 anchors (middle)
    },
    {
      id: 'z3',
      name: 'Zone 3',
      competitorCount: 1,
      avgRating: 3.7,
      lowRatedShare: 1.0,
      totalReviews: 2500,
      anchorCounts: { colleges: 6, offices: 4 }, // 10 anchors (lowest rank, yet strong real anchor evidence)
    },
  ];

  const ranked = score(zones);
  const z3 = ranked.find((z) => z.id === 'z3');
  assert.ok(z3, 'z3 must exist in ranked results');
  assert.notEqual(z3.verdict, 'avoid');
});
