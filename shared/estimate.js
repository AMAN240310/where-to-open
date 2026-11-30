export function calcBreakEvenPerDay(monthlyFixed, avgTicket, marginPct) {
  const fixed = Math.max(0, Number(monthlyFixed) || 0);
  const ticket = Number(avgTicket) || 0;
  const margin = Math.max(0.01, (Number(marginPct) || 0) / 100);
  if (ticket <= 0) return 0;
  return Math.max(0, Math.round(fixed / (ticket * margin * 30)));
}

/**
 * Computes upfront capital, monthly fixed costs, and low/base/high daily break-even
 * customer counts from editable cost assumptions and optional rent override.
 */
export function estimateCost(inputs = {}, lookedUpRentPerSqft = null) {
  const rentPerSqft =
    inputs.ownerRentPerSqft !== undefined &&
    inputs.ownerRentPerSqft !== null &&
    inputs.ownerRentPerSqft !== ''
      ? Math.max(0, Number(inputs.ownerRentPerSqft) || 0)
      : lookedUpRentPerSqft !== null && lookedUpRentPerSqft !== undefined
        ? Math.max(0, Number(lookedUpRentPerSqft) || 0)
        : Math.max(0, Number(inputs.monthlyRentPerSqft) || 0);

  const areaSqft = Math.max(0, Number(inputs.areaSqft) || 0);
  const depositMonths = Math.max(0, Number(inputs.depositMonths) || 0);
  const fitout = Math.max(0, Number(inputs.fitout) || 0);
  const equipment = Math.max(0, Number(inputs.equipment) || 0);
  const openingStock = Math.max(0, Number(inputs.openingStock) || 0);
  const licences = Math.max(0, Number(inputs.licences) || 0);
  const workingCapitalMonths = Math.max(0, Number(inputs.workingCapitalMonths) || 0);
  const staffMonthly = Math.max(0, Number(inputs.staffMonthly) || 0);
  const utilitiesMonthly = Math.max(0, Number(inputs.utilitiesMonthly) || 0);
  const avgTicket = Math.max(0, Number(inputs.avgTicket) || 0);
  const marginPct = Math.max(1, Math.min(100, Number(inputs.marginPct) || 50));

  const monthlyRent = Math.round(rentPerSqft * areaSqft);
  const monthlyFixed = Math.round(monthlyRent + staffMonthly + utilitiesMonthly);
  const deposit = Math.round(monthlyRent * depositMonths);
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

  return {
    rentPerSqft,
    monthlyRent,
    deposit,
    monthlyFixed,
    upfront,
    breakEven: {
      low: calcBreakEvenPerDay(lowFixed, avgTicket * 1.2, marginPct),
      base: calcBreakEvenPerDay(monthlyFixed, avgTicket, marginPct),
      high: calcBreakEvenPerDay(highFixed, avgTicket * 0.8, marginPct),
    },
  };
}
