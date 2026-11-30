import { z } from 'zod';
import { geocodeLocation } from './geocode.js';
import { llmJson, renderPrompt } from './llm.js';

export const CostDefaultsSchema = z.object({
  monthlyRentPerSqft: z.number().positive(),
  areaSqft: z.number().positive(),
  depositMonths: z.number().nonnegative(),
  fitout: z.number().nonnegative(),
  equipment: z.number().nonnegative(),
  openingStock: z.number().nonnegative(),
  licences: z.number().nonnegative(),
  workingCapitalMonths: z.number().nonnegative(),
  staffMonthly: z.number().nonnegative(),
  utilitiesMonthly: z.number().nonnegative(),
  avgTicket: z.number().positive(),
  marginPct: z.number().positive().max(100),
});

export const PlannerLlmOutputSchema = z.object({
  competitorQueries: z.array(z.string().min(1)).min(2).max(4),
  anchors: z
    .array(
      z.object({
        label: z.string().min(1),
        query: z.string().min(1),
        weight: z.number().min(0).max(1),
      }),
    )
    .length(2),
  costDefaults: CostDefaultsSchema,
});

export const DEFAULT_PLAN_TABLE = {
  cafe: {
    competitorQueries: ['cafe', 'coffee shop', 'specialty coffee'],
    anchors: [
      { label: 'colleges', query: 'college', weight: 0.55 },
      { label: 'offices', query: 'coworking space', weight: 0.45 },
    ],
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
  restaurant: {
    competitorQueries: ['restaurant', 'family restaurant', 'casual dining'],
    anchors: [
      { label: 'offices', query: 'corporate office', weight: 0.5 },
      { label: 'shopping', query: 'shopping mall', weight: 0.5 },
    ],
    costDefaults: {
      monthlyRentPerSqft: 120,
      areaSqft: 1100,
      depositMonths: 4,
      fitout: 900000,
      equipment: 650000,
      openingStock: 150000,
      licences: 60000,
      workingCapitalMonths: 3,
      staffMonthly: 140000,
      utilitiesMonthly: 45000,
      avgTicket: 650,
      marginPct: 60,
    },
  },
  dentist: {
    competitorQueries: ['dentist', 'dental clinic'],
    anchors: [
      { label: 'schools', query: 'school', weight: 0.45 },
      { label: 'apartments', query: 'residential society', weight: 0.55 },
    ],
    costDefaults: {
      monthlyRentPerSqft: 95,
      areaSqft: 750,
      depositMonths: 3,
      fitout: 650000,
      equipment: 900000,
      openingStock: 75000,
      licences: 50000,
      workingCapitalMonths: 3,
      staffMonthly: 85000,
      utilitiesMonthly: 25000,
      avgTicket: 900,
      marginPct: 72,
    },
  },
  'pet clinic': {
    competitorQueries: ['pet clinic', 'veterinary clinic', 'vet hospital'],
    anchors: [
      { label: 'parks', query: 'park', weight: 0.5 },
      { label: 'apartments', query: 'residential society', weight: 0.5 },
    ],
    costDefaults: {
      monthlyRentPerSqft: 90,
      areaSqft: 700,
      depositMonths: 3,
      fitout: 450000,
      equipment: 600000,
      openingStock: 120000,
      licences: 40000,
      workingCapitalMonths: 3,
      staffMonthly: 70000,
      utilitiesMonthly: 20000,
      avgTicket: 800,
      marginPct: 68,
    },
  },
  gym: {
    competitorQueries: ['gym', 'fitness center'],
    anchors: [
      { label: 'apartments', query: 'residential apartments', weight: 0.55 },
      { label: 'offices', query: 'IT park office', weight: 0.45 },
    ],
    costDefaults: {
      monthlyRentPerSqft: 75,
      areaSqft: 2000,
      depositMonths: 4,
      fitout: 800000,
      equipment: 1400000,
      openingStock: 50000,
      licences: 35000,
      workingCapitalMonths: 3,
      staffMonthly: 95000,
      utilitiesMonthly: 40000,
      avgTicket: 1800,
      marginPct: 75,
    },
  },
  pharmacy: {
    competitorQueries: ['pharmacy', 'medical store', 'chemist'],
    anchors: [
      { label: 'clinics', query: 'hospital clinic', weight: 0.65 },
      { label: 'apartments', query: 'residential colony', weight: 0.35 },
    ],
    costDefaults: {
      monthlyRentPerSqft: 115,
      areaSqft: 400,
      depositMonths: 3,
      fitout: 300000,
      equipment: 150000,
      openingStock: 450000,
      licences: 45000,
      workingCapitalMonths: 2,
      staffMonthly: 45000,
      utilitiesMonthly: 15000,
      avgTicket: 420,
      marginPct: 24,
    },
  },
};

function getDefaultTemplate(businessType) {
  const normalized = String(businessType || 'cafe')
    .trim()
    .toLowerCase();

  if (DEFAULT_PLAN_TABLE[normalized]) {
    return structuredClone(DEFAULT_PLAN_TABLE[normalized]);
  }
  for (const [key, template] of Object.entries(DEFAULT_PLAN_TABLE)) {
    if (normalized.includes(key) || key.includes(normalized)) {
      return structuredClone(template);
    }
  }

  return {
    competitorQueries: [businessType.trim(), `${businessType.trim()} shop`],
    anchors: [
      { label: 'offices', query: 'office complex', weight: 0.5 },
      { label: 'apartments', query: 'residential society', weight: 0.5 },
    ],
    costDefaults: structuredClone(DEFAULT_PLAN_TABLE.cafe.costDefaults),
  };
}

function normalizeAnchorWeights(anchors) {
  const sum = anchors.reduce((s, a) => s + Math.max(0, a.weight), 0);
  if (sum <= 0) {
    return anchors.map((a) => ({ ...a, weight: 0.5 }));
  }
  const first = Number((Math.max(0, anchors[0].weight) / sum).toFixed(2));
  const second = Number((1 - first).toFixed(2));
  return [
    { ...anchors[0], weight: first },
    { ...anchors[1], weight: second },
  ];
}

/**
 * Builds a search plan for { businessType, location } using Gemini llmJson,
 * falling back to DEFAULT_PLAN_TABLE on any error.
 */
export async function generatePlan(
  { businessType, location, city, pincode, center, bbox, gridSize = 3 },
  { geocodeFn = geocodeLocation, llmJsonFn = llmJson } = {},
) {
  const cleanBiz = String(businessType || '').trim();
  if (!cleanBiz) {
    throw new Error('businessType is required');
  }

  const locObj =
    typeof location === 'string'
      ? { city: location }
      : location && typeof location === 'object'
        ? location
        : { city, pincode, center, bbox };

  const geo = await geocodeFn({
    city: locObj.city ?? city,
    pincode: locObj.pincode ?? pincode,
    center: locObj.center ?? center,
    bbox: locObj.bbox ?? bbox,
  });

  let planBody;
  let source = 'llm';

  try {
    const prompt = await renderPrompt('planner.txt', {
      businessType: cleanBiz,
      city: geo.city,
    });
    const llmResult = await llmJsonFn(prompt, PlannerLlmOutputSchema);
    planBody = {
      competitorQueries: llmResult.competitorQueries.slice(0, 4),
      anchors: normalizeAnchorWeights(llmResult.anchors),
      costDefaults: llmResult.costDefaults,
    };
  } catch (err) {
    console.warn(`Planner LLM failed (${err.message}); using default plan table.`);
    planBody = getDefaultTemplate(cleanBiz);
    source = 'default';
  }

  return {
    businessType: cleanBiz,
    city: geo.city,
    center: geo.center,
    bbox: geo.bbox,
    gridSize: Math.max(2, Math.min(5, Number(gridSize) || 3)),
    competitorQueries: planBody.competitorQueries,
    anchors: planBody.anchors,
    costDefaults: planBody.costDefaults,
    source,
  };
}
