import { z } from 'zod';
import { getSizeBand } from '@where-to-open/shared/property.js';
import { getEnv } from '../config/env.js';
import { defaultCache, hashKey } from '../infra/cache.js';
import { createApiClient, createScanBudget } from './apiClient.js';
import { computeMedian } from './costLookup.js';
import { llmJson, renderPrompt } from './llm.js';
import { getScanJob } from './scanPipeline.js';

export const PropertyLookupInputSchema = z.object({
  scanId: z.string().trim().min(1, 'scanId is required'),
  zoneId: z.string().trim().min(1, 'zoneId is required'),
  transactionType: z.enum(['lease', 'buy']),
  premisesType: z.string().trim().min(1, 'premisesType is required'),
  customPremisesLabel: z.string().trim().max(80).optional().default(''),
  targetAreaSqft: z.coerce.number().positive('targetAreaSqft must be greater than 0'),
  floorPreference: z
    .enum(['any', 'ground', 'upper', 'basement'])
    .optional()
    .default('any'),
  areaBasisPreference: z
    .enum(['any', 'carpet', 'super_built_up'])
    .optional()
    .default('any'),
});

export const PropertyExtractSchema = z.object({
  candidates: z
    .array(
      z.object({
        snippetId: z.string().min(1),
        locality: z.string().nullable().optional(),
        city: z.string().nullable().optional(),
        transactionType: z.enum(['lease', 'buy', 'unclear']).default('unclear'),
        premisesType: z
          .enum(['shop', 'office', 'clinic', 'production', 'warehouse', 'other'])
          .default('other'),
        askingAmount: z.number().positive(),
        currency: z.string().default('INR'),
        amountKind: z.enum(['per_sqft', 'total', 'unclear']).default('unclear'),
        rentPeriod: z.enum(['month', 'year', 'one_time', 'unclear']).default('unclear'),
        depositText: z.string().nullable().optional(),
        maintenanceText: z.string().nullable().optional(),
        area: z.number().positive(),
        areaUnit: z.enum(['sqft', 'sqm', 'sqyd', 'unclear']).default('sqft'),
        areaBasis: z
          .enum(['carpet', 'super_built_up', 'built_up', 'unspecified'])
          .default('unspecified'),
        floor: z.string().nullable().optional(),
        listingDate: z.string().nullable().optional(),
        isMarketSummary: z.boolean().optional().default(false),
        isResidential: z.boolean().optional().default(false),
        evidenceText: z.string().default(''),
      }),
    )
    .default([]),
});

const KNOWN_INDIAN_CITIES = [
  'jaipur',
  'delhi',
  'new delhi',
  'mumbai',
  'bengaluru',
  'bangalore',
  'chennai',
  'kolkata',
  'pune',
  'hyderabad',
  'ahmedabad',
  'surat',
  'chandigarh',
  'indore',
  'bhopal',
  'lucknow',
  'kochi',
  'nagpur',
  'noida',
  'gurugram',
  'gurgaon',
  'udaipur',
  'jodhpur',
];

const RESIDENTIAL_REGEX =
  /\b(\d\s*bhk|bhk|flat|apartment|residential|paying guest|\bpg\b|hostel|villa|bungalow|independent house|row house)\b/i;

const MARKET_SUMMARY_REGEX =
  /\b(rent trends|price trends|market overview|market guide|average rent|average price|rates range from|prices range from|commercial rent index)\b/i;

const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'gclid',
  'fbclid',
  'ref',
  'src',
  'source',
]);

export function canonicalizeUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s.startsWith('http') ? s : `https://${s}`);
    u.protocol = 'https:';
    u.hostname = u.hostname.replace(/^www\./i, '').toLowerCase();
    u.hash = '';
    for (const key of Array.from(u.searchParams.keys())) {
      if (TRACKING_PARAMS.has(key.toLowerCase())) {
        u.searchParams.delete(key);
      }
    }
    u.searchParams.sort();
    const pathname = u.pathname.replace(/\/+$/, '') || '/';
    const qs = u.searchParams.toString();
    return `${u.protocol}//${u.hostname}${pathname}${qs ? `?${qs}` : ''}`;
  } catch {
    return s.toLowerCase();
  }
}

export function extractListingId(rawUrl = '', text = '') {
  const combined = `${rawUrl} ${text}`;
  const patterns = [
    /[?&](?:id|pid|propid|listing_id|spid)=([a-z0-9_-]{4,})/i,
    /\b(?:listing\s*id|prop(?:erty)?\s*id|id)\s*[:#-]?\s*([a-z0-9]{5,})/i,
    /-(?:id|pid|spid)-?([a-z0-9]{5,})(?:[./?#]|$)/i,
    /\/([a-z]{1,4}\d{5,})(?:[/?#.]|$)/i,
    /-(\d{6,})(?:\.html|\/|\?|$)/i,
  ];
  for (const re of patterns) {
    const m = combined.match(re);
    if (m?.[1]) return m[1].toLowerCase();
  }
  return null;
}

function extractDomain(link, displayedLink) {
  for (const candidate of [displayedLink, link]) {
    if (!candidate) continue;
    try {
      const cleaned = String(candidate).split('›')[0].trim();
      const withProto = cleaned.startsWith('http') ? cleaned : `https://${cleaned}`;
      const host = new URL(withProto).hostname.replace(/^www\./, '').toLowerCase();
      if (host && host !== 'google.com') return host;
    } catch {
      // ignore
    }
  }
  return 'unknown';
}

function collectPropertySnippets(searchPayloads, geoScope = 'locality') {
  const seen = new Set();
  const snippets = [];

  for (const payload of searchPayloads) {
    const results = Array.isArray(payload?.organic_results) ? payload.organic_results : [];
    for (const item of results) {
      const title = String(item.title || '').trim();
      const snippet = String(item.snippet || '').trim();
      const url = String(item.link || '').trim();
      if (!title && !snippet) continue;
      const canonicalUrl = canonicalizeUrl(url);
      const dedupeKey = canonicalUrl || `${title.toLowerCase()}::${snippet.slice(0, 60).toLowerCase()}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      snippets.push({
        id: `s${snippets.length + 1}`,
        title,
        domain: extractDomain(url, item.displayed_link),
        url,
        canonicalUrl,
        listingId: extractListingId(url, `${title} ${snippet}`),
        snippet,
        listingDate: item.date || null,
        geoScope,
      });
      if (snippets.length >= 18) return snippets;
    }
  }
  return snippets;
}

export function normalizePremisesType(rawType = '') {
  const s = String(rawType || '').toLowerCase();
  if (/(clinic|medical|dental|hospital|diagnostic|pathology|vet)/.test(s)) return 'clinic';
  if (/(warehouse|godown|storage|logistics|dark store)/.test(s)) return 'warehouse';
  if (/(production|industrial|shed|factory|kitchen|manufactur|workshop)/.test(s)) return 'production';
  if (/(office|corporate|coworking|it space|commercial office)/.test(s)) return 'office';
  if (/(shop|retail|showroom|store|cafe|restaurant|outlet|commercial space)/.test(s)) return 'shop';
  return 'other';
}

function normalizeFloor(rawFloor, text = '') {
  const combined = `${rawFloor || ''} ${text || ''}`.toLowerCase();
  if (/\bground\s*floor\b|\bgf\b|\bground\b/.test(combined)) return 'ground';
  if (/\bbasement\b|\blower\s*ground\b/.test(combined)) return 'basement';
  if (/\b(1st|first|2nd|second|3rd|third|4th|fourth|upper)\s*floor\b/.test(combined)) {
    return 'upper';
  }
  return rawFloor ? String(rawFloor).trim().toLowerCase() : null;
}

function detectAreaBasis(text = '') {
  const s = String(text || '').toLowerCase();
  if (/\bsuper\s*built[-\s]*up\b|\bsbua\b/.test(s)) return 'super_built_up';
  if (/\bcarpet\s*(?:area)?\b/.test(s)) return 'carpet';
  if (/\bbuilt[-\s]*up\b|\bbua\b/.test(s)) return 'built_up';
  return 'unspecified';
}

function parseIndianMoneyToken(rawNum, suffix = '') {
  const num = Number(String(rawNum).replace(/,/g, ''));
  if (!Number.isFinite(num) || num <= 0) return null;
  const suf = String(suffix || '').toLowerCase().trim();
  if (/^(cr|crore|crores)$/.test(suf)) return num * 10000000;
  if (/^(l|lac|lacs|lakh|lakhs)$/.test(suf)) return num * 100000;
  if (/^k$/.test(suf)) return num * 1000;
  return num;
}

function convertAreaToSqft(area, unit = 'sqft') {
  const val = Number(area);
  if (!Number.isFinite(val) || val <= 0) return null;
  if (unit === 'sqm') return val * 10.7639;
  if (unit === 'sqyd') return val * 9;
  return val;
}

function extractAreasFromText(text) {
  const matches = [];
  const re =
    /(\d+(?:,\d{3})*(?:\.\d+)?)\s*(sq\.?\s*ft|sqft|square\s*feet|sq\.?\s*m|sqm|square\s*meters?|sq\.?\s*yd|sqyd|square\s*yards?)\b/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    const rawNum = Number(m[1].replace(/,/g, ''));
    const unitToken = m[2].toLowerCase().replace(/\s+/g, '');
    let unit = 'sqft';
    if (unitToken.includes('m') && !unitToken.includes('yd')) unit = 'sqm';
    else if (unitToken.includes('yd')) unit = 'sqyd';
    const sqft = convertAreaToSqft(rawNum, unit);
    if (sqft && sqft >= 30 && sqft <= 500000) {
      matches.push({ rawArea: rawNum, unit, sqft: Math.round(sqft), index: m.index });
    }
  }
  return matches;
}

function extractPricesFromText(text) {
  const matches = [];
  const re =
    /(?:(?:₹|rs\.?|inr)\s*)(\d+(?:,\d{2,3})*(?:\.\d+)?)\s*(cr|crores?|lac|lacs|lakhs?|l|k)?\s*(?:\/\s*(sq\.?\s*ft|sqft|month|mo|annum|year|yr)|per\s+(sq\.?\s*ft|sqft|month|annum|year)|p\.?\s*(m|a)\.?)?/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    const amount = parseIndianMoneyToken(m[1], m[2]);
    if (!amount) continue;
    const contextBefore = text.slice(Math.max(0, m.index - 32), m.index).toLowerCase();
    const contextAfter = text.slice(m.index, Math.min(text.length, m.index + m[0].length + 28)).toLowerCase();
    const unitHint = (m[3] || m[4] || m[5] || '').toLowerCase();

    const isDeposit = /\b(deposit|security\s*deposit|advance|token|booking)\b/.test(contextBefore);
    const isMaintenance = /\b(maintenance|maint\.?)\b/.test(contextBefore);
    const isPerSqft = /sq\.?\s*ft|sqft/.test(unitHint) || /\bper\s*sq\.?\s*ft\b/.test(contextAfter);
    const isAnnual =
      /\b(annum|year|yr|annual|p\.?\s*a\.?|yearly)\b/.test(unitHint) ||
      /\/\s*(?:year|yr|annum)\b|\bp\.?\s*a\.?\b|\bper\s+(?:year|annum)\b/i.test(contextAfter);
    const isMonthly =
      /\b(month|mo|m|monthly|p\.?\s*m\.?)\b/.test(unitHint) ||
      /\/\s*(?:mo|month)\b|\bper\s+month\b|\bp\.?\s*m\.?\b/i.test(contextAfter);

    matches.push({
      amount,
      isDeposit,
      isMaintenance,
      isPerSqft,
      rentPeriod: isAnnual ? 'year' : isMonthly ? 'month' : 'unclear',
      rawMatch: m[0],
      index: m.index,
    });
  }
  return matches;
}

function extractDepositAndMaintenance(text) {
  let depositText = null;
  let maintenanceText = null;
  const depMatch = text.match(
    /(?:security\s+)?deposit\s*(?:of|:|-)?\s*((?:₹|rs\.?|inr)?\s*[\d,.]+\s*(?:cr|crores?|lac|lacs|lakhs?|l|k|months?)?)/i,
  );
  if (depMatch?.[1]) depositText = depMatch[1].trim();
  const maintMatch = text.match(
    /maintenance\s*(?:of|:|-)?\s*((?:₹|rs\.?|inr)?\s*[\d,.]+\s*(?:k|\/\s*mo(?:nth)?|\/\s*sq\.?\s*ft)?)/i,
  );
  if (maintMatch?.[1]) maintenanceText = maintMatch[1].trim();
  return { depositText, maintenanceText };
}

function detectExplicitTransaction(text) {
  const s = String(text || '').toLowerCase();
  const hasLease = /\b(for rent|on rent|to let|for lease|monthly rent|per month|\/month|\/mo|p\.m\.|per annum|\/year)\b/.test(s);
  const hasBuy = /\b(for sale|resale|freehold|to buy|asking price|sale price)\b/.test(s);
  if (hasLease && !hasBuy) return 'lease';
  if (hasBuy && !hasLease) return 'buy';
  return 'unclear';
}

function checkLocalityAndCityMatch(text, targetLocality, targetCity, geoScope) {
  const low = String(text || '').toLowerCase();
  const cityToken = String(targetCity || '').split(',')[0].trim().toLowerCase();
  const normCity = cityToken === 'bangalore' ? 'bengaluru' : cityToken;

  // Reject if another major city is explicitly named while our target city is NOT
  const mentionsTargetCity = normCity ? low.includes(normCity) || (normCity === 'bengaluru' && low.includes('bangalore')) : false;
  for (const otherCity of KNOWN_INDIAN_CITIES) {
    if (otherCity === normCity) continue;
    if (normCity === 'delhi' && otherCity === 'new delhi') continue;
    if (normCity === 'new delhi' && otherCity === 'delhi') continue;
    if (new RegExp(`\\b${otherCity}\\b`, 'i').test(low) && !mentionsTargetCity) {
      return { ok: false, reason: `wrong_city:${otherCity}` };
    }
  }

  if (geoScope === 'city_fallback') {
    return { ok: true };
  }

  const locClean = String(targetLocality || '')
    .replace(/\((?:NW|NE|SW|SE|N|S|E|W|Central|z\d+[^)]*)\)/gi, '')
    .trim()
    .toLowerCase();

  if (!locClean || /^zone\s+\d+$/i.test(locClean)) {
    return { ok: true };
  }

  // Build key locality tokens (ignore generic words)
  const locTokens = locClean
    .split(/[\s,/]+/)
    .filter((w) => w.length >= 3 && !['nagar', 'colony', 'road', 'marg', 'sector', 'phase', 'new', 'south', 'north', 'east', 'west'].includes(w));

  const matchesTargetLoc =
    low.includes(locClean) ||
    (locTokens.length > 0 && locTokens.every((t) => low.includes(t)));

  if (!matchesTargetLoc) {
    // Reject if the text clearly refers to a different specific locality
    return { ok: false, reason: 'wrong_locality' };
  }

  return { ok: true };
}

function isAmbiguousPair(fullText, parsedAreas, parsedPrices) {
  if (MARKET_SUMMARY_REGEX.test(fullText)) return true;
  if (/\d+(?:,\d{3})*\s*[-–to]+\s*\d+(?:,\d{3})*\s*(?:sq\.?\s*ft|sqft)/i.test(fullText)) {
    return true;
  }
  if (/(?:₹|rs\.?|inr)\s*[\d,.]+\s*[-–to]+\s*(?:₹|rs\.?|inr)?\s*[\d,.]+/i.test(fullText)) {
    return true;
  }
  const nonDepositPrices = parsedPrices.filter((p) => !p.isDeposit && !p.isMaintenance);
  if (parsedAreas.length > 1) {
    const distinctSqft = new Set(parsedAreas.map((a) => a.sqft));
    if (distinctSqft.size > 1 && nonDepositPrices.length > 1) {
      return true;
    }
  }
  return false;
}

/**
 * Deterministic fallback extractor when LLM is unavailable or for verification.
 */
export function extractCandidatesDeterministically(snippets, context) {
  const candidates = [];
  for (const s of snippets) {
    const fullText = `${s.title}. ${s.snippet}`;
    if (RESIDENTIAL_REGEX.test(fullText)) continue;
    if (MARKET_SUMMARY_REGEX.test(fullText)) continue;

    const areas = extractAreasFromText(fullText);
    const prices = extractPricesFromText(fullText);
    const nonDepositPrices = prices.filter((p) => !p.isDeposit && !p.isMaintenance);
    if (areas.length === 0 || nonDepositPrices.length === 0) continue;
    if (isAmbiguousPair(fullText, areas, prices)) continue;

    const area = areas[0];
    const price = nonDepositPrices[0];
    const { depositText, maintenanceText } = extractDepositAndMaintenance(fullText);
    const tx = detectExplicitTransaction(fullText);

    candidates.push({
      snippetId: s.id,
      locality: null,
      city: null,
      transactionType: tx,
      premisesType: normalizePremisesType(fullText),
      askingAmount: price.amount,
      currency: 'INR',
      amountKind: price.isPerSqft ? 'per_sqft' : 'total',
      rentPeriod:
        price.rentPeriod !== 'unclear'
          ? price.rentPeriod
          : context.transactionType === 'buy' && !price.isPerSqft
            ? 'one_time'
            : 'unclear',
      depositText,
      maintenanceText,
      area: area.rawArea,
      areaUnit: area.unit,
      areaBasis: detectAreaBasis(fullText),
      floor: normalizeFloor(null, fullText),
      listingDate: s.listingDate || null,
      isMarketSummary: false,
      isResidential: false,
      evidenceText: s.snippet || s.title,
    });
  }
  return candidates;
}

/**
 * Validates and normalizes candidate properties deterministically in code.
 */
export function validateAndNormalizeCandidates(
  rawCandidates,
  snippets,
  { locality, city, transactionType },
) {
  const snippetById = new Map(snippets.map((s) => [s.id, s]));
  const valid = [];
  const rejected = [];

  for (const cand of rawCandidates || []) {
    const snip = snippetById.get(cand.snippetId);
    if (!snip) {
      rejected.push({ reason: 'missing_snippet', cand });
      continue;
    }

    const fullText = `${snip.title}. ${snip.snippet}`;
    if (cand.isMarketSummary || cand.isResidential || RESIDENTIAL_REGEX.test(fullText)) {
      rejected.push({ reason: 'residential_or_summary', snippetId: snip.id });
      continue;
    }

    const parsedAreas = extractAreasFromText(fullText);
    const parsedPrices = extractPricesFromText(fullText);
    if (isAmbiguousPair(fullText, parsedAreas, parsedPrices)) {
      rejected.push({ reason: 'ambiguous_price_area_pair', snippetId: snip.id });
      continue;
    }

    // Require that both price and area exist in the snippet evidence
    if (parsedAreas.length === 0 || parsedPrices.length === 0) {
      rejected.push({ reason: 'missing_price_or_area_evidence', snippetId: snip.id });
      continue;
    }

    const nonDepositPrices = parsedPrices.filter((p) => !p.isDeposit && !p.isMaintenance);
    if (nonDepositPrices.length === 0) {
      rejected.push({ reason: 'deposit_presented_as_rent', snippetId: snip.id });
      continue;
    }

    // Reject if the candidate's askingAmount matches a deposit-only figure
    const matchedDepositOnly = parsedPrices.some(
      (p) => p.isDeposit && Math.abs(p.amount - cand.askingAmount) <= 1,
    );
    if (matchedDepositOnly && !nonDepositPrices.some((p) => Math.abs(p.amount - cand.askingAmount) <= 1)) {
      rejected.push({ reason: 'deposit_presented_as_rent', snippetId: snip.id });
      continue;
    }

    // Check transaction type alignment
    const detectedTx = detectExplicitTransaction(fullText);
    if (
      (cand.transactionType && cand.transactionType !== 'unclear' && cand.transactionType !== transactionType) ||
      (detectedTx !== 'unclear' && detectedTx !== transactionType)
    ) {
      rejected.push({ reason: 'transaction_mismatch', snippetId: snip.id });
      continue;
    }

    // Locality & City match check strictly against grounded snippet evidence (+ LLM locality if consistent)
    const locCheck = checkLocalityAndCityMatch(
      fullText,
      locality,
      city,
      snip.geoScope,
    );
    if (!locCheck.ok) {
      rejected.push({ reason: locCheck.reason, snippetId: snip.id });
      continue;
    }

    // Normalize area to sqft
    const areaSqft = convertAreaToSqft(cand.area, cand.areaUnit);
    if (!areaSqft || areaSqft < 30) {
      rejected.push({ reason: 'invalid_area', snippetId: snip.id });
      continue;
    }

    // Normalize asking amount & rate per sqft
    let amount = Number(cand.askingAmount);
    if (!Number.isFinite(amount) || amount <= 0) continue;

    let amountKind = cand.amountKind;
    if (amountKind === 'unclear') {
      const pMatch = nonDepositPrices.find((p) => Math.abs(p.amount - amount) <= 1) || nonDepositPrices[0];
      amountKind = pMatch?.isPerSqft ? 'per_sqft' : 'total';
    }

    let rentPeriod = cand.rentPeriod;
    if (transactionType === 'lease') {
      const hasAnnualSignal =
        rentPeriod === 'year' ||
        /\/\s*(?:year|yr|annum)\b|\bp\.?\s*a\.?\b|\bper\s+(?:year|annum)\b|\bannual\b/i.test(fullText);
      if (hasAnnualSignal) {
        amount = amount / 12;
        rentPeriod = 'month';
      } else if (rentPeriod === 'unclear') {
        rentPeriod = 'month';
      }
      // Guard: in lease mode, huge Crore total asks without monthly indicator are likely sale prices
      if (amountKind === 'total' && amount >= 2500000 && !/\/\s*(?:mo|month)|\bper\s+month\b/i.test(fullText)) {
        rejected.push({ reason: 'likely_sale_price_in_lease', snippetId: snip.id });
        continue;
      }
    } else {
      // Buy mode: reject small monthly-like figures unless explicitly per_sqft
      if (amountKind === 'total' && amount < 200000) {
        rejected.push({ reason: 'likely_rent_in_buy', snippetId: snip.id });
        continue;
      }
      rentPeriod = 'one_time';
    }

    const ratePerSqft =
      amountKind === 'per_sqft' ? amount : amount / areaSqft;
    const askingTotal =
      amountKind === 'per_sqft' ? amount * areaSqft : amount;

    // Sanity bounds on rate per sqft
    if (transactionType === 'lease' && (ratePerSqft < 8 || ratePerSqft > 5000)) {
      rejected.push({ reason: 'implausible_lease_rate', snippetId: snip.id });
      continue;
    }
    if (transactionType === 'buy' && (ratePerSqft < 500 || ratePerSqft > 250000)) {
      rejected.push({ reason: 'implausible_sale_rate', snippetId: snip.id });
      continue;
    }

    const extra = extractDepositAndMaintenance(fullText);
    const areaBasis =
      cand.areaBasis && cand.areaBasis !== 'unspecified'
        ? cand.areaBasis
        : detectAreaBasis(fullText);

    valid.push({
      sourceUrl: snip.url,
      canonicalUrl: snip.canonicalUrl,
      listingId: snip.listingId,
      domain: snip.domain,
      title: snip.title,
      locality: cand.locality || (snip.geoScope === 'city_fallback' ? `${city} (city fallback)` : locality),
      transactionType,
      premisesType:
        cand.premisesType && cand.premisesType !== 'other'
          ? cand.premisesType
          : normalizePremisesType(fullText),
      askingAmount: Math.round(askingTotal),
      ratePerSqft: Math.round(ratePerSqft),
      currency: cand.currency || 'INR',
      rentPeriod,
      depositText: cand.depositText || extra.depositText || null,
      maintenanceText: cand.maintenanceText || extra.maintenanceText || null,
      areaSqft: Math.round(areaSqft),
      areaUnit: 'sqft',
      areaBasis,
      floor: normalizeFloor(cand.floor, fullText),
      listingDate: cand.listingDate || snip.listingDate || null,
      evidenceText: cand.evidenceText || snip.snippet || snip.title,
      geoScope: snip.geoScope || 'locality',
      sources: [
        {
          url: snip.url,
          domain: snip.domain,
          title: snip.title,
          evidenceText: cand.evidenceText || snip.snippet || snip.title,
        },
      ],
    });
  }

  return { valid, rejected };
}

/**
 * Deduplicates comparables by canonical URL, listing ID, or clear cross-post match.
 */
export function deduplicateComparables(listings) {
  const deduped = [];

  for (const item of listings || []) {
    const match = deduped.find((existing) => {
      if (item.canonicalUrl && existing.canonicalUrl && item.canonicalUrl === existing.canonicalUrl) {
        return true;
      }
      if (item.listingId && existing.listingId && item.listingId === existing.listingId) {
        return true;
      }
      // Cross-post match: same locality + premisesType + area ±2% + rate ±2% + compatible floor & basis
      const sameLoc =
        String(existing.locality || '').toLowerCase() ===
        String(item.locality || '').toLowerCase();
      const sameType = existing.premisesType === item.premisesType;
      const areaDiff =
        Math.abs(existing.areaSqft - item.areaSqft) / Math.max(1, existing.areaSqft);
      const rateDiff =
        Math.abs(existing.ratePerSqft - item.ratePerSqft) / Math.max(1, existing.ratePerSqft);
      const floorOk = !existing.floor || !item.floor || existing.floor === item.floor;
      const basisOk =
        existing.areaBasis === 'unspecified' ||
        item.areaBasis === 'unspecified' ||
        existing.areaBasis === item.areaBasis;

      return sameLoc && sameType && areaDiff <= 0.02 && rateDiff <= 0.02 && floorOk && basisOk;
    });

    if (match) {
      const knownUrls = new Set(match.sources.map((s) => canonicalizeUrl(s.url)));
      for (const src of item.sources || []) {
        if (!knownUrls.has(canonicalizeUrl(src.url))) {
          match.sources.push(src);
        }
      }
      if (!match.depositText && item.depositText) match.depositText = item.depositText;
      if (!match.maintenanceText && item.maintenanceText) {
        match.maintenanceText = item.maintenanceText;
      }
      if (!match.floor && item.floor) match.floor = item.floor;
      if (!match.listingDate && item.listingDate) match.listingDate = item.listingDate;
      if (match.areaBasis === 'unspecified' && item.areaBasis !== 'unspecified') {
        match.areaBasis = item.areaBasis;
      }
    } else {
      deduped.push({ ...item, sources: [...(item.sources || [])] });
    }
  }

  return deduped;
}

/**
 * Separates incompatible area bases (carpet vs super_built_up), filters like-for-like
 * premises/size/floor, and computes median/range only when >= 3 comparables exist.
 */
export function buildPropertyEstimate(
  comparables,
  { targetAreaSqft, premisesType, floorPreference = 'any', areaBasisPreference = 'any' },
) {
  const normTargetType = normalizePremisesType(premisesType);

  // 1. Premises match (prefer exact premisesType if available)
  const typeMatched =
    normTargetType === 'other'
      ? comparables
      : comparables.filter((c) => c.premisesType === normTargetType || c.premisesType === 'other');
  const poolAfterType = typeMatched.length > 0 ? typeMatched : comparables;

  // 2. Size band match (0.35x to 3x target area)
  const sizeMatched = poolAfterType.filter(
    (c) => c.areaSqft >= targetAreaSqft * 0.35 && c.areaSqft <= targetAreaSqft * 3.0,
  );
  const poolAfterSize = sizeMatched.length > 0 ? sizeMatched : poolAfterType;

  // 3. Floor preference filter (when requested)
  let floorMatchedOnly = poolAfterSize;
  let floorFallbackUsed = false;
  if (floorPreference && floorPreference !== 'any') {
    const exactFloor = poolAfterSize.filter((c) => c.floor === floorPreference);
    if (exactFloor.length >= 1) {
      floorMatchedOnly = exactFloor;
    } else {
      floorFallbackUsed = true;
    }
  }

  // 4. Separate carpet vs super_built_up so incompatible area bases are never mixed
  const carpetGroup = floorMatchedOnly.filter((c) => c.areaBasis === 'carpet');
  const sbuaGroup = floorMatchedOnly.filter((c) => c.areaBasis === 'super_built_up');
  const builtUpGroup = floorMatchedOnly.filter((c) => c.areaBasis === 'built_up');
  const unspecGroup = floorMatchedOnly.filter((c) => c.areaBasis === 'unspecified');

  const conflictingAreaBases = carpetGroup.length > 0 && sbuaGroup.length > 0;
  let activePool = floorMatchedOnly;
  let areaBasisUsed = areaBasisPreference;

  if (areaBasisPreference === 'carpet') {
    activePool = carpetGroup;
    areaBasisUsed = 'carpet';
  } else if (areaBasisPreference === 'super_built_up') {
    activePool = sbuaGroup;
    areaBasisUsed = 'super_built_up';
  } else if (conflictingAreaBases) {
    // Never pool carpet and super built-up together: pick the larger explicit group
    if (carpetGroup.length >= sbuaGroup.length) {
      activePool = carpetGroup;
      areaBasisUsed = 'carpet';
    } else {
      activePool = sbuaGroup;
      areaBasisUsed = 'super_built_up';
    }
  } else if (carpetGroup.length > 0 && unspecGroup.length === 0 && builtUpGroup.length === 0) {
    areaBasisUsed = 'carpet';
  } else if (sbuaGroup.length > 0 && unspecGroup.length === 0 && builtUpGroup.length === 0) {
    areaBasisUsed = 'super_built_up';
  } else {
    areaBasisUsed = 'mixed_or_unspecified';
  }

  const otherBasisComparables = floorMatchedOnly.filter((c) => !activePool.includes(c));
  const usedCityFallback = activePool.some((c) => c.geoScope === 'city_fallback');

  const count = activePool.length;
  if (count >= 3) {
    const rates = activePool.map((c) => c.ratePerSqft);
    const medianRatePerSqft = Math.round(computeMedian(rates));
    const minRate = Math.min(...rates);
    const maxRate = Math.max(...rates);

    const consistent = rates.filter(
      (r) => Math.abs(r - medianRatePerSqft) <= 0.35 * medianRatePerSqft,
    );
    const confidence =
      usedCityFallback
        ? 'low'
        : consistent.length >= 3
          ? 'high'
          : 'medium';

    return {
      evidenceState: 'sufficient',
      confidence,
      comparableCount: count,
      medianRatePerSqft,
      rangeRatePerSqft: { min: minRate, max: maxRate },
      estimatedTotal: Math.round(medianRatePerSqft * targetAreaSqft),
      estimatedRange: {
        min: Math.round(minRate * targetAreaSqft),
        max: Math.round(maxRate * targetAreaSqft),
      },
      areaBasisUsed,
      conflictingAreaBases,
      floorFallbackUsed,
      geoFallbackUsed: usedCityFallback,
      comparables: activePool,
      otherBasisComparables,
    };
  }

  if (count >= 1) {
    return {
      evidenceState: 'limited',
      confidence: 'low',
      comparableCount: count,
      medianRatePerSqft: null,
      rangeRatePerSqft: null,
      estimatedTotal: null,
      estimatedRange: null,
      areaBasisUsed,
      conflictingAreaBases,
      floorFallbackUsed,
      geoFallbackUsed: usedCityFallback,
      comparables: activePool,
      otherBasisComparables,
    };
  }

  return {
    evidenceState: 'none',
    confidence: 'none',
    comparableCount: 0,
    medianRatePerSqft: null,
    rangeRatePerSqft: null,
    estimatedTotal: null,
    estimatedRange: null,
    areaBasisUsed,
    conflictingAreaBases,
    floorFallbackUsed,
    geoFallbackUsed: usedCityFallback,
    comparables: [],
    otherBasisComparables,
  };
}

function buildQueriesForLookup({
  locality,
  city,
  premisesType,
  customPremisesLabel,
  transactionType,
  targetAreaSqft,
  floorPreference,
}) {
  const typePhrases = {
    shop: 'commercial shop',
    office: 'office space',
    clinic: 'clinic commercial space',
    production: 'industrial shed production unit',
    warehouse: 'warehouse godown',
    custom: customPremisesLabel || 'commercial property',
  };
  const normKey = normalizePremisesType(premisesType);
  const premisePhrase =
    premisesType === 'custom' && customPremisesLabel
      ? customPremisesLabel
      : typePhrases[normKey] || premisesType;
  const intentPhrase = transactionType === 'buy' ? 'for sale' : 'for rent';
  const floorToken =
    floorPreference && floorPreference !== 'any' ? `${floorPreference} floor ` : '';
  const areaToken = `${Math.round(targetAreaSqft)} sq ft`;

  return {
    localityQueries: [
      {
        fn: 'googleSearch',
        params: {
          query: `${premisePhrase} ${intentPhrase} ${floorToken}${locality} ${city} sq ft`,
          results: 10,
          country: 'in',
          domain: 'google.co.in',
          page: 0,
        },
      },
      {
        fn: 'braveSearch',
        params: {
          query: `${premisePhrase} ${intentPhrase} ${areaToken} ${locality} ${city}`,
          country: 'in',
          lang: 'en',
        },
      },
    ],
    cityFallbackQuery: {
      fn: 'googleSearch',
      params: {
        query: `${premisePhrase} ${intentPhrase} ${floorToken}${city} sq ft`,
        results: 10,
        country: 'in',
        domain: 'google.co.in',
        page: 0,
      },
    },
  };
}

/**
 * Runs an on-demand Commercial Property Prices lookup for any selected zone.
 */
export async function runPropertyLookup(
  rawInput,
  {
    apiClient = createApiClient(),
    llmJsonFn = llmJson,
    cache = defaultCache,
    env = getEnv(),
    getJobFn = getScanJob,
  } = {},
) {
  const parsedInput = PropertyLookupInputSchema.safeParse(rawInput);
  if (!parsedInput.success) {
    const err = new Error(parsedInput.error.issues[0]?.message || 'Invalid property lookup request');
    err.code = 'INVALID_PROPERTY_INPUT';
    err.status = 400;
    throw err;
  }

  const input = parsedInput.data;
  const job = getJobFn(input.scanId);
  if (!job) {
    const err = new Error('Scan not found');
    err.code = 'SCAN_NOT_FOUND';
    err.status = 404;
    throw err;
  }
  if (job.status !== 'completed') {
    const err = new Error('Scan must complete before looking up property prices');
    err.code = 'SCAN_NOT_COMPLETED';
    err.status = 400;
    throw err;
  }

  const zone = (job.finalZones || []).find((z) => z.id === input.zoneId);
  if (!zone) {
    const err = new Error('Zone not found in scan');
    err.code = 'ZONE_NOT_FOUND';
    err.status = 404;
    throw err;
  }

  const city = job.plan?.city || '';
  const sizeBand = getSizeBand(input.targetAreaSqft);
  const cachePayload = {
    locality: String(zone.name || '').toLowerCase(),
    city: String(city).toLowerCase(),
    bounds: zone.bounds || null,
    transactionType: input.transactionType,
    premisesType: normalizePremisesType(input.premisesType),
    customPremisesLabel: String(input.customPremisesLabel || '').toLowerCase(),
    targetAreaSqft: Math.round(input.targetAreaSqft),
    sizeBand,
    floorPreference: input.floorPreference,
    areaBasisPreference: input.areaBasisPreference,
  };
  const lookupCacheKey = hashKey('property-lookup-v1', cachePayload);
  const cached = await cache.get(lookupCacheKey);
  if (cached.hit) {
    return {
      ...cached.value,
      fromCache: true,
      creditsSpent: 0,
    };
  }

  const budgetMax = env.MAX_CREDITS_PER_PROPERTY_LOOKUP ?? env.MAX_CREDITS_PER_SCAN ?? 700;
  const scanBudget = createScanBudget(budgetMax);
  const { localityQueries, cityFallbackQuery } = buildQueriesForLookup({
    locality: zone.name,
    city,
    premisesType: input.premisesType,
    customPremisesLabel: input.customPremisesLabel,
    transactionType: input.transactionType,
    targetAreaSqft: input.targetAreaSqft,
    floorPreference: input.floorPreference,
  });

  const warnings = [];
  const localityPayloads = [];
  for (const q of localityQueries) {
    try {
      const res = await apiClient[q.fn](q.params, { scanBudget });
      localityPayloads.push(res.data);
    } catch (err) {
      if (err.code === 'DEMO_CACHE_MISS' || err.code === 'CREDIT_LIMIT_EXCEEDED') {
        throw err;
      }
      warnings.push(`Search failed: ${err.message}`);
    }
  }

  async function processSnippets(snippets, geoScope) {
    if (snippets.length === 0) return [];
    let rawCandidates = [];
    try {
      const prompt = await renderPrompt('property_extract.txt', {
        locality: zone.name,
        city,
        transactionType: input.transactionType,
        premisesType:
          input.premisesType === 'custom' && input.customPremisesLabel
            ? input.customPremisesLabel
            : input.premisesType,
        snippetsJson: JSON.stringify(
          snippets.map(({ id, title, domain, snippet }) => ({
            id,
            title,
            domain,
            snippet,
          })),
        ),
      });
      const llmRes = await llmJsonFn(prompt, PropertyExtractSchema);
      rawCandidates = llmRes.candidates || [];
    } catch (err) {
      if (err.code === 'DEMO_CACHE_MISS') throw err;
      rawCandidates = extractCandidatesDeterministically(snippets, {
        locality: zone.name,
        city,
        transactionType: input.transactionType,
      });
      if (rawCandidates.length === 0) {
        warnings.push(`Extractor fallback used (${err.message})`);
      }
    }

    // If LLM returned nothing valid, still try deterministic extraction on grounded snippets
    let { valid } = validateAndNormalizeCandidates(rawCandidates, snippets, {
      locality: zone.name,
      city,
      transactionType: input.transactionType,
    });
    if (valid.length === 0 && rawCandidates.length > 0) {
      const fallbackRaw = extractCandidatesDeterministically(snippets, {
        locality: zone.name,
        city,
        transactionType: input.transactionType,
      });
      if (fallbackRaw.length > 0) {
        valid = validateAndNormalizeCandidates(fallbackRaw, snippets, {
          locality: zone.name,
          city,
          transactionType: input.transactionType,
        }).valid;
      }
    }

    return valid.map((v) => ({ ...v, geoScope }));
  }

  const localitySnippets = collectPropertySnippets(localityPayloads, 'locality');
  let validListings = await processSnippets(localitySnippets, 'locality');
  let deduped = deduplicateComparables(validListings);

  // Broaden to city-level fallback only if locality-level comparables < 3 and budget allows
  if (deduped.length < 3 && scanBudget.spent + 5 <= scanBudget.max) {
    try {
      const fbRes = await apiClient[cityFallbackQuery.fn](cityFallbackQuery.params, { scanBudget });
      const fbSnippets = collectPropertySnippets([fbRes.data], 'city_fallback');
      const fbValid = await processSnippets(fbSnippets, 'city_fallback');
      deduped = deduplicateComparables([...deduped, ...fbValid]);
    } catch (err) {
      if (err.code !== 'CREDIT_LIMIT_EXCEEDED' && err.code !== 'DEMO_CACHE_MISS') {
        warnings.push(`City fallback search failed: ${err.message}`);
      }
    }
  }

  const estimate = buildPropertyEstimate(deduped, {
    targetAreaSqft: input.targetAreaSqft,
    premisesType:
      input.premisesType === 'custom' && input.customPremisesLabel
        ? input.customPremisesLabel
        : input.premisesType,
    floorPreference: input.floorPreference,
    areaBasisPreference: input.areaBasisPreference,
  });

  const result = {
    scanId: input.scanId,
    zoneId: input.zoneId,
    zoneName: zone.name,
    city,
    transactionType: input.transactionType,
    premisesType: input.premisesType,
    customPremisesLabel: input.customPremisesLabel,
    targetAreaSqft: input.targetAreaSqft,
    sizeBand,
    floorPreference: input.floorPreference,
    areaBasisPreference: input.areaBasisPreference,
    evidenceLabel: 'Asking-price evidence',
    ...estimate,
    warnings,
  };

  await cache.set(lookupCacheKey, result, { zoneId: input.zoneId, transactionType: input.transactionType });

  return {
    ...result,
    fromCache: false,
    creditsSpent: scanBudget.spent,
  };
}
