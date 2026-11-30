import assert from 'node:assert/strict';
import test from 'node:test';
import { estimateCost } from '../estimate.js';

test('estimateCost computes monthlyFixed, upfront, and +/-20% breakEven range', () => {
  const res = estimateCost(
    {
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
    140, // looked-up rent overrides default
  );

  assert.equal(res.rentPerSqft, 140);
  assert.equal(res.monthlyRent, 84000);
  assert.equal(res.monthlyFixed, 181000);
  assert.equal(res.upfront, 1760000);
  assert.equal(res.breakEven.base, 29);
  assert.ok(res.breakEven.low < res.breakEven.base);
  assert.ok(res.breakEven.high > res.breakEven.base);
});

test('ownerRentPerSqft overrides looked-up rent', () => {
  const res = estimateCost(
    {
      monthlyRentPerSqft: 110,
      ownerRentPerSqft: 100,
      areaSqft: 500,
      depositMonths: 2,
      fitout: 0,
      equipment: 0,
      openingStock: 0,
      licences: 0,
      workingCapitalMonths: 1,
      staffMonthly: 40000,
      utilitiesMonthly: 10000,
      avgTicket: 250,
      marginPct: 50,
    },
    200,
  );
  assert.equal(res.rentPerSqft, 100);
  assert.equal(res.monthlyRent, 50000);
  assert.equal(res.monthlyFixed, 100000);
});
