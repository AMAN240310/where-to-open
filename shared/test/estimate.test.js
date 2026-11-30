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
  assert.equal(res.breakEven.base, 30);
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


test('estimateCost rounds break-even UP, honors operatingDays, and marks break-even unavailable when contribution <= 0', () => {
  const roundedUp = estimateCost(
    {
      areaSqft: 500,
      ownerMonthlyRent: 60000,
      staffMonthly: 40000,
      utilitiesMonthly: 10000,
      avgTicket: 250,
      marginPct: 40, // ₹100 contribution per customer
      operatingDays: 25,
    },
    null,
  );
  assert.equal(roundedUp.priceSource, 'owner_quote');
  assert.equal(roundedUp.rentPerSqft, 120);
  assert.equal(roundedUp.monthlyRent, 60000);
  assert.equal(roundedUp.monthlyFixed, 110000);
  // 110000 / (100 * 25) = 44 exact; test fractional rounding up next:
  assert.equal(roundedUp.operatingDays, 25);
  assert.equal(roundedUp.breakEven.base, 44);
  assert.equal(roundedUp.breakEven.unavailable, false);

  const ceilCheck = estimateCost(
    {
      areaSqft: 500,
      ownerMonthlyRent: 60001,
      staffMonthly: 40000,
      utilitiesMonthly: 10000,
      avgTicket: 250,
      marginPct: 40,
      operatingDays: 25,
    },
    null,
  );
  // 110001 / 2500 = 44.0004 -> Math.ceil = 45
  assert.equal(ceilCheck.breakEven.base, 45);

  const zeroMargin = estimateCost({
    areaSqft: 500,
    ownerMonthlyRent: 50000,
    avgTicket: 250,
    marginPct: 0,
    operatingDays: 26,
  });
  assert.equal(zeroMargin.breakEven.base, null);
  assert.equal(zeroMargin.breakEven.unavailable, true);

  const zeroTicket = estimateCost({
    areaSqft: 500,
    ownerMonthlyRent: 50000,
    avgTicket: 0,
    marginPct: 50,
  });
  assert.equal(zeroTicket.breakEven.base, null);
  assert.equal(zeroTicket.breakEven.unavailable, true);
});

test('estimateCost in buy mode keeps purchase price, closing costs, and financing separate from monthly operating rent', () => {
  const buy = estimateCost(
    {
      areaSqft: 800,
      ownerPurchasePrice: 12000000,
      closingCostsPct: 7,
      useFinancing: true,
      downPaymentPct: 25,
      loanInterestPct: 10,
      loanTenureYears: 10,
      staffMonthly: 50000,
      utilitiesMonthly: 15000,
      fitout: 400000,
      equipment: 300000,
      openingStock: 100000,
      licences: 20000,
      workingCapitalMonths: 2,
      avgTicket: 500,
      marginPct: 50,
      operatingDays: 30,
    },
    10000,
    { transactionType: 'buy' },
  );

  assert.equal(buy.transactionType, 'buy');
  assert.equal(buy.priceSource, 'owner_quote');
  assert.equal(buy.purchasePrice, 12000000);
  assert.equal(buy.pricePerSqft, 15000);
  assert.equal(buy.closingCosts, 840000);
  assert.equal(buy.downPayment, 3000000);
  assert.equal(buy.loanAmount, 9000000);
  assert.ok(buy.monthlyFinancing > 0);
  // Monthly operating rent must stay 0 in Buy mode
  assert.equal(buy.monthlyRent, 0);
  assert.equal(buy.monthlyFixed, 65000);
  // Break-even uses monthlyFixed (65,000), not purchase EMI or purchase price
  assert.equal(buy.breakEven.base, Math.ceil(65000 / (250 * 30)));
});
