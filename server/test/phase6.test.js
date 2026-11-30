import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeMedian,
  evaluateRentConfidence,
  runCostLookup,
} from '../src/services/costLookup.js';

test('evaluateRentConfidence computes high/medium/low/none from commercial per-sqft median ±40%', () => {
  const snippets = [
    { id: 's1', title: 'A', domain: 'a.in', url: 'https://a.in', snippet: '100/sqft' },
    { id: 's2', title: 'B', domain: 'b.in', url: 'https://b.in', snippet: '120/sqft' },
    { id: 's3', title: 'C', domain: 'c.in', url: 'https://c.in', snippet: '130/sqft' },
    { id: 's4', title: 'D', domain: 'd.in', url: 'https://d.in', snippet: '400/sqft outlier' },
    { id: 's5', title: 'E', domain: 'e.in', url: 'https://e.in', snippet: 'residential 30/sqft' },
  ];

  // 3 consistent commercial per-sqft + 1 outlier + 1 residential
  const high = evaluateRentConfidence(
    [
      { snippetId: 's1', value: 100, unit: 'per_sqft_per_month', propertyType: 'commercial' },
      { snippetId: 's2', value: 120, unit: 'per_sqft_per_month', propertyType: 'commercial' },
      { snippetId: 's3', value: 130, unit: 'per_sqft_per_month', propertyType: 'commercial' },
      { snippetId: 's4', value: 400, unit: 'per_sqft_per_month', propertyType: 'commercial' },
      { snippetId: 's5', value: 30, unit: 'per_sqft_per_month', propertyType: 'residential' },
    ],
    snippets,
  );
  assert.equal(high.confidence, 'high');
  assert.equal(high.valuePerSqft, 120);

  // 2 figures -> medium
  const med = evaluateRentConfidence(
    [
      { snippetId: 's1', value: 100, unit: 'per_sqft_per_month', propertyType: 'commercial' },
      { snippetId: 's2', value: 120, unit: 'per_sqft_per_month', propertyType: 'commercial' },
    ],
    snippets,
  );
  assert.equal(med.confidence, 'medium');
  assert.equal(med.valuePerSqft, 110);

  // 1 figure -> low
  const low = evaluateRentConfidence(
    [{ snippetId: 's1', value: 100, unit: 'per_sqft_per_month', propertyType: 'commercial' }],
    snippets,
  );
  assert.equal(low.confidence, 'low');
  assert.equal(low.valuePerSqft, 100);

  // 0 commercial per-sqft figures -> none, null
  const none = evaluateRentConfidence(
    [{ snippetId: 's2', value: 40000, unit: 'total_per_month', propertyType: 'commercial' }],
    snippets,
  );
  assert.equal(none.confidence, 'none');
  assert.equal(none.valuePerSqft, null);
  assert.equal(computeMedian([10, 20, 30, 40]), 25);
});

test('runCostLookup queries Google + Brave snippets and returns cost contract per top zone', async () => {
  const fakeJob = {
    scanId: 'scan-cost',
    status: 'completed',
    plan: {
      city: 'Jaipur',
      costDefaults: {
        monthlyRentPerSqft: 110,
        areaSqft: 600,
        depositMonths: 3,
        fitout: 500000,
        equipment: 350000,
        openingStock: 80000,
        licences: 35000,
        workingCapitalMonths: 3,
        staffMonthly: 75000,
        utilitiesMonthly: 22000,
        avgTicket: 320,
        marginPct: 65,
      },
    },
    finalZones: [{ id: 'z5', name: 'Ashok Nagar' }],
  };

  const fakeApiClient = {
    async googleSearch() {
      return {
        data: {
          organic_results: [
            {
              title: 'Shop Rent Guide',
              displayed_link: 'https://shopsonrent.com › jaipur',
              link: 'https://shopsonrent.com/jaipur',
              snippet: 'Ashok Nagar shops rent around Rs 140 per sq ft per month.',
            },
          ],
        },
      };
    },
    async braveSearch() {
      return {
        data: {
          organic_results: [
            {
              title: 'Commercial Rates Jaipur',
              displayed_link: 'https://localnews.in › rates',
              link: 'https://localnews.in/rates',
              snippet: 'Commercial retail space in C Scheme Ashok Nagar averages INR 150 per sq ft.',
            },
          ],
        },
      };
    },
  };

  const fakeLlm = async () => ({
    figures: [
      { snippetId: 's1', value: 140, unit: 'per_sqft_per_month', propertyType: 'commercial', locality: 'Ashok Nagar' },
      { snippetId: 's2', value: 150, unit: 'per_sqft_per_month', propertyType: 'commercial', locality: 'Ashok Nagar' },
    ],
  });

  const res = await runCostLookup(
    { scanId: 'scan-cost' },
    {
      apiClient: fakeApiClient,
      llmJsonFn: fakeLlm,
      env: { MAX_CREDITS_PER_SCAN: 700 },
      getJobFn: () => fakeJob,
    },
  );

  const z5 = res.costsByZone.z5;
  assert.equal(z5.rent.valuePerSqft, 145);
  assert.equal(z5.rent.confidence, 'medium');
  assert.equal(z5.rent.sources.length, 2);
  assert.ok(z5.monthlyFixed > 0);
  assert.ok(z5.upfront > 0);
  assert.ok(z5.breakEven.low < z5.breakEven.base);
  assert.ok(z5.breakEven.high > z5.breakEven.base);
});
