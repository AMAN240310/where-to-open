export const DEFAULT_WEIGHTS = {
  anchorDemandWeight: 0.6,
  provenDemandWeight: 0.4,
  competitionPenalty: 0.5,
  qualityGapBonus: 0.3,
  anchorWeights: {},
  minAnchorEvidence: 0,
};

/**
 * Rank-normalizes an array of numbers onto [0, maxOut] using average ranks for ties.
 * All-zero arrays normalize to 0; all-equal positive arrays normalize to maxOut / 2.
 */
export function rankNormalize(values, maxOut = 100) {
  const n = values.length;
  if (n === 0) return [];
  if (n === 1) {
    return [values[0] > 0 ? (maxOut === 1 ? 0.5 : maxOut) : 0];
  }

  const allZero = values.every((v) => v <= 0);
  if (allZero) return values.map(() => 0);

  const indexed = values
    .map((val, idx) => ({ val, idx }))
    .sort((a, b) => a.val - b.val);

  const result = new Array(n).fill(0);
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && indexed[j + 1].val === indexed[i].val) {
      j += 1;
    }
    const avgRank = (i + j) / 2;
    const norm = (avgRank / (n - 1)) * maxOut;
    for (let k = i; k <= j; k += 1) {
      result[indexed[k].idx] = norm;
    }
    i = j + 1;
  }
  return result;
}

function resolveAnchorWeights(zones, customAnchorWeights = {}) {
  const labels = new Set();
  for (const z of zones) {
    for (const label of Object.keys(z.anchorCounts || {})) {
      labels.add(label);
    }
  }
  const labelList = Array.from(labels);
  if (labelList.length === 0) return {};

  const resolved = {};
  let hasCustom = false;
  for (const label of labelList) {
    if (typeof customAnchorWeights[label] === 'number') {
      resolved[label] = Math.max(0, customAnchorWeights[label]);
      hasCustom = true;
    }
  }
  if (!hasCustom) {
    const eq = 1 / labelList.length;
    for (const label of labelList) resolved[label] = eq;
    return resolved;
  }
  for (const label of labelList) {
    if (typeof resolved[label] !== 'number') {
      resolved[label] = 1 / labelList.length;
    }
  }
  return resolved;
}

function computeRawAnchorDemand(zone, anchorWeights) {
  let sum = 0;
  for (const [label, count] of Object.entries(zone.anchorCounts || {})) {
    const w = anchorWeights[label] ?? 0;
    sum += w * Math.sqrt(Math.max(0, Number(count) || 0));
  }
  return sum;
}

function formatAnchorList(anchorCounts = {}) {
  const entries = Object.entries(anchorCounts);
  if (entries.length === 0) return '0 anchors';
  const total = entries.reduce((sum, [, c]) => sum + (Number(c) || 0), 0);
  const labels = entries.map(([label]) => label.replace(/_/g, ' '));
  if (labels.length === 1) return `${total} ${labels[0]}`;
  return `${total} ${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

function buildReasons(zone, rawAnchorSum) {
  const reasons = [];
  const count = zone.competitorCount || 0;
  const lowRatedCount = Math.round((zone.lowRatedShare || 0) * count);
  const anchorSummary = formatAnchorList(zone.anchorCounts);

  if (count === 0) {
    reasons.push(`${anchorSummary} nearby, 0 competitors found`);
  } else {
    reasons.push(
      `${anchorSummary} nearby, ${count} competitors (avg ${zone.avgRating || 0}★, ${lowRatedCount} rated under 4.0)`,
    );
  }

  const totalReviews = zone.totalReviews || 0;
  if (totalReviews >= 2000) {
    reasons.push(
      `${totalReviews.toLocaleString('en-IN')} reviews across nearby competitors`,
    );
  } else if (totalReviews >= 300) {
    reasons.push(
      `${totalReviews.toLocaleString('en-IN')} reviews across nearby competitors indicate moderate activity`,
    );
  } else {
    reasons.push(
      `${totalReviews.toLocaleString('en-IN')} reviews across nearby competitors — limited activity evidence`,
    );
  }

  if (rawAnchorSum <= 0) {
    reasons.push('Very few nearby customer sources detected in this area');
  } else if (lowRatedCount > 0 && count > 0) {
    reasons.push(
      `${lowRatedCount} of ${count} competitors rated under 4.0★ leaves room to compete on quality`,
    );
  }

  if (zone.capped) {
    reasons.push('Some competitor searches reached their result limit, so the total may be incomplete.');
  }

  return reasons;
}

function computeConfidence(zone) {
  if (zone.capped || (zone.competitorCount || 0) < 5) {
    return 'low';
  }
  if ((zone.competitorCount || 0) >= 15 && (zone.totalReviews || 0) >= 500) {
    return 'high';
  }
  return 'medium';
}

/**
 * Pure scoring function shared by server and client.
 * Returns zones sorted descending by score with verdict, reasons, and confidence.
 */
export function score(zones = [], weights = {}) {
  if (!Array.isArray(zones) || zones.length === 0) return [];

  const cfg = {
    ...DEFAULT_WEIGHTS,
    ...weights,
    anchorWeights: resolveAnchorWeights(zones, weights.anchorWeights),
  };

  const splitTotal = cfg.anchorDemandWeight + cfg.provenDemandWeight;
  const wAnchor = splitTotal > 0 ? cfg.anchorDemandWeight / splitTotal : 0.6;
  const wProven = splitTotal > 0 ? cfg.provenDemandWeight / splitTotal : 0.4;

  const rawAnchors = zones.map((z) => computeRawAnchorDemand(z, cfg.anchorWeights));
  const rawProven = zones.map((z) => Math.log(1 + Math.max(0, z.totalReviews || 0)));
  const rawComp = zones.map((z) => Math.max(0, z.competitorCount || 0));

  const normAnchors = rankNormalize(rawAnchors, 100);
  const normProven = rankNormalize(rawProven, 100);
  const normComp = rankNormalize(rawComp, 1);

  const scored = zones.map((zone, idx) => {
    const anchorDemand = normAnchors[idx];
    const provenDemand = normProven[idx];
    const competition = normComp[idx];
    const qualityGap = Math.max(0, Math.min(1, zone.lowRatedShare || 0));
    const totalAnchorCount = Object.values(zone.anchorCounts || {}).reduce(
      (sum, c) => sum + Math.max(0, Number(c) || 0),
      0,
    );

    const rawScore =
      (wAnchor * anchorDemand + wProven * provenDemand) *
      (1 - cfg.competitionPenalty * competition) *
      (1 - cfg.qualityGapBonus + cfg.qualityGapBonus * qualityGap);

    return {
      ...zone,
      _rawAnchorSum: rawAnchors[idx],
      _totalAnchorCount: totalAnchorCount,
      score: Number(rawScore.toFixed(2)),
      reasons: buildReasons(zone, rawAnchors[idx]),
      confidence: computeConfidence(zone),
    };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return String(a.id).localeCompare(String(b.id));
  });

  const n = scored.length;
  const goEnd = n >= 3 ? Math.ceil(n / 3) : n === 2 ? 1 : 0;
  const maybeEnd = n >= 3 ? Math.ceil((2 * n) / 3) : n === 2 ? 1 : 1;

  return scored.map((z, rankIdx) => {
    let verdict;
    if (n === 1) {
      verdict = 'maybe';
    } else if (rankIdx < goEnd) {
      verdict = 'go';
    } else if (rankIdx < maybeEnd) {
      verdict = 'maybe';
    } else {
      verdict = 'avoid';
    }

    if (
      z._rawAnchorSum <= 0 ||
      z._totalAnchorCount <= (cfg.minAnchorEvidence ?? 0)
    ) {
      verdict = 'avoid';
    }

    const { _rawAnchorSum, _totalAnchorCount, ...cleanZone } = z;
    return {
      ...cleanZone,
      verdict,
    };
  });
}
