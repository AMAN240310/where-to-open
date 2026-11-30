function calcMonthlyLoanEmi(principal, annualRatePct, tenureYears) {
  const p = Math.max(0, Number(principal) || 0);
  const years = Math.max(0, Number(tenureYears) || 0);
  if (p <= 0 || years <= 0) return 0;
  const n = Math.round(years * 12);
  const r = Math.max(0, Number(annualRatePct) || 0) / 100 / 12;
  if (r === 0) return Math.round(p / n);
  const factor = (1 + r) ** n;
  return Math.round((p * r * factor) / (factor - 1));
}

/**
 * Computes daily break-even customer target (rounded UP to whole customers).
 * Returns null when contribution per customer or operatingDays is zero/invalid.
 */
export function calcBreakEvenPerDay(monthlyFixed, avgTicket, marginPct, operatingDays = 30) {
  const fixed = Math.max(0, Number(monthlyFixed) || 0);
  const ticket = Number(avgTicket);
  const margin = Number(marginPct);
  const days = Number(operatingDays);

  if (!Number.isFinite(ticket) || ticket <= 0) return null;
  if (!Number.isFinite(margin) || margin <= 0 || margin > 100) return null;
  if (!Number.isFinite(days) || days <= 0 || days > 31) return null;

  const contributionPerCustomer = ticket * (margin / 100);
  if (!Number.isFinite(contributionPerCustomer) || contributionPerCustomer <= 0) return null;
  if (fixed === 0) return 0;

  return Math.ceil(fixed / (contributionPerCustomer * days));
}

function hasInput(val) {
  return val !== undefined && val !== null && val !== '';
}

/**
 * Computes upfront capital, monthly operating costs, optional purchase/financing
 * metrics, and low/base/high daily break-even customer counts (rounded up).
 */
export function estimateCost(
  inputs = {},
  lookedUpRatePerSqft = null,
  { transactionType: optTxType } = {},
) {
  const transactionType =
    optTxType || inputs.transactionType || 'lease';

  const areaSqft = Math.max(0, Number(inputs.areaSqft) || 0);
  const depositMonths = Math.max(0, Number(inputs.depositMonths) || 0);
  const fitout = Math.max(0, Number(inputs.fitout) || 0);
  const equipment = Math.max(0, Number(inputs.equipment) || 0);
  const openingStock = Math.max(0, Number(inputs.openingStock) || 0);
  const licences = Math.max(0, Number(inputs.licences) || 0);
  const workingCapitalMonths = Math.max(0, Number(inputs.workingCapitalMonths) || 0);
  const staffMonthly = Math.max(0, Number(inputs.staffMonthly) || 0);
  const utilitiesMonthly = Math.max(0, Number(inputs.utilitiesMonthly) || 0);

  const avgTicket = Number(inputs.avgTicket);
  const marginPct = hasInput(inputs.marginPct) ? Number(inputs.marginPct) : 50;
  const operatingDays = hasInput(inputs.operatingDays) ? Number(inputs.operatingDays) : 30;

  if (transactionType === 'buy') {
    let pricePerSqft = 0;
    let purchasePrice = 0;
    let priceSource = 'quote_needed';

    if (hasInput(inputs.ownerPurchasePrice)) {
      purchasePrice = Math.max(0, Math.round(Number(inputs.ownerPurchasePrice) || 0));
      pricePerSqft = areaSqft > 0 ? Math.round(purchasePrice / areaSqft) : 0;
      priceSource = 'owner_quote';
    } else if (lookedUpRatePerSqft !== null && lookedUpRatePerSqft !== undefined) {
      pricePerSqft = Math.max(0, Number(lookedUpRatePerSqft) || 0);
      purchasePrice = Math.round(pricePerSqft * areaSqft);
      priceSource = 'comparable_estimate';
    } else if (hasInput(inputs.purchasePricePerSqft) && Number(inputs.purchasePricePerSqft) > 0) {
      pricePerSqft = Math.max(0, Number(inputs.purchasePricePerSqft) || 0);
      purchasePrice = Math.round(pricePerSqft * areaSqft);
      priceSource = 'baseline_assumption';
    }

    const closingCostsPct = Math.max(0, Number(inputs.closingCostsPct) || 0);
    const closingCosts = hasInput(inputs.closingCosts)
      ? Math.max(0, Math.round(Number(inputs.closingCosts) || 0))
      : Math.round(purchasePrice * (closingCostsPct / 100));

    const useFinancing = Boolean(inputs.useFinancing);
    const downPaymentPct = hasInput(inputs.downPaymentPct)
      ? Math.max(0, Math.min(100, Number(inputs.downPaymentPct) || 0))
      : 100;
    const loanInterestPct = Math.max(0, Number(inputs.loanInterestPct) || 0);
    const loanTenureYears = Math.max(0, Number(inputs.loanTenureYears) || 0);

    const downPayment = useFinancing
      ? Math.round(purchasePrice * (downPaymentPct / 100))
      : purchasePrice;
    const loanAmount = useFinancing ? Math.max(0, purchasePrice - downPayment) : 0;
    const monthlyFinancing = useFinancing
      ? calcMonthlyLoanEmi(loanAmount, loanInterestPct, loanTenureYears)
      : 0;

    // Purchase amount & financing stay strictly separate from monthly operating rent
    const monthlyRent = 0;
    const monthlyFixed = Math.round(staffMonthly + utilitiesMonthly);
    const upfront = Math.round(
      downPayment +
        closingCosts +
        fitout +
        equipment +
        openingStock +
        licences +
        workingCapitalMonths * monthlyFixed,
    );

    const base = calcBreakEvenPerDay(monthlyFixed, avgTicket, marginPct, operatingDays);
    const low = calcBreakEvenPerDay(monthlyFixed, avgTicket * 1.2, marginPct, operatingDays);
    const high = calcBreakEvenPerDay(monthlyFixed, avgTicket * 0.8, marginPct, operatingDays);

    return {
      transactionType: 'buy',
      priceSource,
      rentPerSqft: 0,
      monthlyRent,
      deposit: 0,
      pricePerSqft,
      purchasePrice,
      closingCosts,
      downPayment,
      loanAmount,
      monthlyFinancing,
      monthlyFixed,
      upfront,
      operatingDays,
      breakEven: {
        low,
        base,
        high,
        unavailable: base === null,
      },
    };
  }

  // Lease mode
  let rentPerSqft = 0;
  let monthlyRent = 0;
  let priceSource = 'baseline_assumption';

  if (hasInput(inputs.ownerMonthlyRent)) {
    monthlyRent = Math.max(0, Math.round(Number(inputs.ownerMonthlyRent) || 0));
    rentPerSqft = areaSqft > 0 ? Math.round(monthlyRent / areaSqft) : 0;
    priceSource = 'owner_quote';
  } else if (hasInput(inputs.ownerRentPerSqft)) {
    rentPerSqft = Math.max(0, Number(inputs.ownerRentPerSqft) || 0);
    monthlyRent = Math.round(rentPerSqft * areaSqft);
    priceSource = 'owner_quote';
  } else if (lookedUpRatePerSqft !== null && lookedUpRatePerSqft !== undefined) {
    rentPerSqft = Math.max(0, Number(lookedUpRatePerSqft) || 0);
    monthlyRent = Math.round(rentPerSqft * areaSqft);
    priceSource = 'comparable_estimate';
  } else {
    rentPerSqft = Math.max(0, Number(inputs.monthlyRentPerSqft) || 0);
    monthlyRent = Math.round(rentPerSqft * areaSqft);
    priceSource = 'baseline_assumption';
  }

  const monthlyFixed = Math.round(monthlyRent + staffMonthly + utilitiesMonthly);
  const deposit = hasInput(inputs.ownerDepositAmount)
    ? Math.max(0, Math.round(Number(inputs.ownerDepositAmount) || 0))
    : Math.round(monthlyRent * depositMonths);

  const upfront = Math.round(
    deposit +
      fitout +
      equipment +
      openingStock +
      licences +
      workingCapitalMonths * monthlyFixed,
  );

  // Low/base/high: vary rent and avgTicket by ±20%
  const lowFixed = monthlyRent * 0.8 + staffMonthly + utilitiesMonthly;
  const highFixed = monthlyRent * 1.2 + staffMonthly + utilitiesMonthly;

  const base = calcBreakEvenPerDay(monthlyFixed, avgTicket, marginPct, operatingDays);
  const low = calcBreakEvenPerDay(lowFixed, avgTicket * 1.2, marginPct, operatingDays);
  const high = calcBreakEvenPerDay(highFixed, avgTicket * 0.8, marginPct, operatingDays);

  return {
    transactionType: 'lease',
    priceSource,
    rentPerSqft,
    monthlyRent,
    deposit,
    pricePerSqft: 0,
    purchasePrice: 0,
    closingCosts: 0,
    downPayment: 0,
    loanAmount: 0,
    monthlyFinancing: 0,
    monthlyFixed,
    upfront,
    operatingDays,
    breakEven: {
      low,
      base,
      high,
      unavailable: base === null,
    },
  };
}

/**
 * Builds the single unified applied-cost record for a zone, shared across
 * ZoneDetailPanel, PDF export, and Grounded Q&A.
 */
export function buildAppliedZoneCost({
  zoneId,
  costDefaults = {},
  legacyCost = null,
  propertyLookup = null,
  transactionType = 'lease',
  costOverrides = {},
  quoteOverrides = {},
} = {}) {
  const mergedInputs = {
    ...costDefaults,
    ...costOverrides,
    ...quoteOverrides,
    transactionType,
  };

  let lookedUpRate = null;
  if (
    propertyLookup &&
    propertyLookup.evidenceState === 'sufficient' &&
    typeof propertyLookup.medianRatePerSqft === 'number' &&
    propertyLookup.medianRatePerSqft > 0
  ) {
    lookedUpRate = propertyLookup.medianRatePerSqft;
  } else if (
    transactionType === 'lease' &&
    typeof legacyCost?.rent?.valuePerSqft === 'number' &&
    legacyCost.rent.valuePerSqft > 0
  ) {
    lookedUpRate = legacyCost.rent.valuePerSqft;
  }

  const est = estimateCost(mergedInputs, lookedUpRate, { transactionType });

  const comparableSources = (propertyLookup?.comparables || []).map((c) => ({
    title: c.title || `${c.premisesType} in ${c.locality}`,
    domain: c.domain || 'listing',
    url: c.sourceUrl || c.url || '',
    snippet: c.evidenceText || '',
  }));

  const sources =
    comparableSources.length > 0
      ? comparableSources
      : legacyCost?.rent?.sources || [];

  return {
    zoneId,
    transactionType,
    priceSource: est.priceSource,
    rent: {
      valuePerSqft: est.rentPerSqft,
      unit: 'per_sqft_per_month',
      sources,
      confidence: propertyLookup?.confidence || legacyCost?.rent?.confidence || 'none',
      note:
        propertyLookup?.evidenceState === 'limited'
          ? 'Limited asking-price evidence (1–2 comparables); enter your actual quote to refine.'
          : propertyLookup?.evidenceState === 'none'
            ? 'No closely matched comparable listings found; quote needed.'
            : legacyCost?.rent?.note || '',
    },
    property: propertyLookup || null,
    appliedMonthlyRent: est.monthlyRent,
    appliedPurchasePrice: est.purchasePrice,
    rentPerSqft: est.rentPerSqft,
    pricePerSqft: est.pricePerSqft,
    closingCosts: est.closingCosts,
    downPayment: est.downPayment,
    loanAmount: est.loanAmount,
    monthlyFinancing: est.monthlyFinancing,
    deposit: est.deposit,
    monthlyFixed: est.monthlyFixed,
    upfront: est.upfront,
    operatingDays: est.operatingDays,
    breakEven: est.breakEven,
    inputs: mergedInputs,
  };
}
