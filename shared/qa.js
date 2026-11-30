/**
 * Summarizes competitor categories inside a zone from scanned place records.
 */
export function summarizeZoneCategories(places = [], zoneId = null, limit = 6) {
  const filtered = zoneId ? (places || []).filter((p) => p.zoneId === zoneId) : places || [];
  const buckets = new Map();

  for (const p of filtered) {
    const cat = String(p.category || '').trim() || 'General';
    if (!buckets.has(cat)) {
      buckets.set(cat, {
        category: cat,
        count: 0,
        ratedCount: 0,
        ratingSum: 0,
        lowRatedCount: 0,
        openLateCount: 0,
        totalReviews: 0,
      });
    }
    const b = buckets.get(cat);
    b.count += 1;
    b.totalReviews += Number(p.reviewCount) || 0;
    if (typeof p.rating === 'number' && p.rating > 0) {
      b.ratedCount += 1;
      b.ratingSum += p.rating;
      if (p.rating < 4.0) b.lowRatedCount += 1;
    }
    if (p.openLate === true) b.openLateCount += 1;
  }

  return Array.from(buckets.values())
    .map((b) => ({
      category: b.category,
      count: b.count,
      avgRating: b.ratedCount > 0 ? Number((b.ratingSum / b.ratedCount).toFixed(2)) : 0,
      lowRatedCount: b.lowRatedCount,
      openLateCount: b.openLateCount,
      totalReviews: b.totalReviews,
    }))
    .sort((a, b) => b.count - a.count || b.totalReviews - a.totalReviews)
    .slice(0, limit);
}

/**
 * Builds an out-of-the-box grounded fit & format summary for a zone using
 * its competitor categories, ratings, hours, demand anchors, and any review insights.
 */
export function buildZoneFitSummary(zone, places = [], insight = null) {
  if (!zone) {
    return { topCategories: [], weakestCategory: null, dominantAnchor: null, angles: [] };
  }

  const topCategories = summarizeZoneCategories(places, zone.id, 6);
  const weakestCategory =
    [...topCategories]
      .filter((c) => c.count >= 2 && c.avgRating > 0)
      .sort((a, b) => a.avgRating - b.avgRating || b.lowRatedCount - a.lowRatedCount)[0] || null;

  const anchorEntries = Object.entries(zone.anchorCounts || {})
    .map(([label, count]) => ({ label: label.replace(/_/g, ' '), count: Number(count) || 0 }))
    .sort((a, b) => b.count - a.count);
  const dominantAnchor = anchorEntries[0] && anchorEntries[0].count > 0 ? anchorEntries[0] : null;

  const angles = [];
  if (zone.openLateGap) {
    angles.push(
      `Late-night / post-10:30 PM hours gap (only ${zone.openLateCount || 0}/${zone.knownHoursCount || 0} rivals open late)`,
    );
  }
  if (weakestCategory && weakestCategory.avgRating < 4.25) {
    angles.push(
      `Quality-upgraded "${weakestCategory.category}" format (${weakestCategory.count} local spots avg ${weakestCategory.avgRating}★)`,
    );
  }
  const lowRatedCount = Math.round((zone.lowRatedShare || 0) * (zone.competitorCount || 0));
  if ((zone.lowRatedShare || 0) >= 0.25 && lowRatedCount > 0) {
    angles.push(
      `Execution & service-led positioning (${lowRatedCount} of ${zone.competitorCount} rivals rated <4.0★)`,
    );
  }
  if (dominantAnchor) {
    angles.push(
      `Nearby ${dominantAnchor.label} (${dominantAnchor.count} detected) as possible customer sources`,
    );
  }
  if (insight?.positioning) {
    angles.unshift(insight.positioning);
  }

  return {
    topCategories,
    weakestCategory,
    dominantAnchor,
    angles: angles.slice(0, 3),
  };
}

function resolveTargetZone(qLower, zones) {
  const rankMatch = qLower.match(/#\s*(\d+)/);
  if (rankMatch) {
    const idx = Number(rankMatch[1]) - 1;
    if (idx >= 0 && idx < zones.length) {
      return { zone: zones[idx], rank: idx + 1 };
    }
  }
  if (/\b(top|best|first|1st)\s+(zone|region|area|spot)\b/.test(qLower)) {
    return { zone: zones[0], rank: 1 };
  }
  if (/\b(second|2nd)\s+(zone|region|area|spot)\b/.test(qLower) && zones[1]) {
    return { zone: zones[1], rank: 2 };
  }
  if (/\b(third|3rd)\s+(zone|region|area|spot)\b/.test(qLower) && zones[2]) {
    return { zone: zones[2], rank: 3 };
  }

  const byId = zones.find((z) => new RegExp(`\\b${String(z.id).toLowerCase()}\\b`).test(qLower));
  if (byId) {
    return { zone: byId, rank: zones.indexOf(byId) + 1 };
  }

  const byName = zones.find(
    (z) => z.name && qLower.includes(String(z.name).toLowerCase()),
  );
  if (byName) {
    return { zone: byName, rank: zones.indexOf(byName) + 1 };
  }

  return { zone: null, rank: null };
}

/**
 * Deterministic grounded Q&A answer strictly from cached zone, place, insight, and cost data.
 */
export function answerGroundedQuestion({
  question,
  zones = [],
  places = [],
  insights = {},
  costs = {},
  businessType = 'business',
}) {
  const q = String(question || '').toLowerCase();
  if (!zones || zones.length === 0) {
    return { answer: 'No zone data is loaded yet.', citedZoneIds: [] };
  }

  const { zone: mentioned, rank: mentionedRank } = resolveTargetZone(q, zones);

  if (q.includes('late') || q.includes('night') || q.includes('hour')) {
    if (mentioned) {
      const msg = mentioned.openLateGap
        ? `${mentioned.name} has a late-night gap: only ${mentioned.openLateCount || 0}/${mentioned.knownHoursCount || 0} competitors with known hours stay open ≥10:30 PM.`
        : `${mentioned.name} shows ${mentioned.openLateCount || 0}/${mentioned.knownHoursCount || 0} competitors open ≥10:30 PM (no strong late-night gap flagged).`;
      return { answer: msg, citedZoneIds: [mentioned.id] };
    }
    const gapZones = zones.filter((z) => z.openLateGap);
    if (gapZones.length > 0) {
      return {
        answer: `Late-night gap (few spots open past 10:30 PM) detected in: ${gapZones.map((z) => `${z.name} (${z.openLateCount}/${z.knownHoursCount} open late)`).join(', ')}.`,
        citedZoneIds: gapZones.map((z) => z.id),
      };
    }
    return {
      answer: 'No clear late-night hours gap was flagged in the cached zone data.',
      citedZoneIds: [],
    };
  }

  if (q.includes('complain') || q.includes('weak') || q.includes('review')) {
    const target = mentioned || zones[0];
    const insight = insights?.[target.id];
    if (insight?.topComplaints?.length) {
      return {
        answer: `Top complaints in ${target.name}: ${insight.topComplaints.map((c) => `${c.theme} (${c.placesAffected} places)`).join(', ')}.`,
        citedZoneIds: [target.id],
      };
    }
    const lowRatedCount = Math.round((target.lowRatedShare || 0) * (target.competitorCount || 0));
    return {
      answer:
        lowRatedCount > 0
          ? `No review text complaints are cached for ${target.name} yet (run Deep Check on Top 3 Zones), though ${lowRatedCount} of ${target.competitorCount} competitors are rated under 4.0★.`
          : `No review complaints are cached for ${target.name} yet (run Deep Check on Top 3 Zones).`,
      citedZoneIds: [target.id],
    };
  }

  if (q.includes('rent') || q.includes('cost') || q.includes('break') || q.includes('buy') || q.includes('price') || q.includes('quote')) {
    const target = mentioned || zones[0];
    const cost = costs?.[target.id];
    if (cost) {
      const txMode = cost.transactionType || 'lease';
      const breakEvenText =
        cost.breakEven?.unavailable || cost.breakEven?.base === null || cost.breakEven?.base === undefined
          ? 'break-even unavailable (contribution <= 0 or invalid operating days)'
          : `base break-even ${cost.breakEven.base} customers/day`;

      if (txMode === 'buy') {
        const pricePart = cost.appliedPurchasePrice
          ? `purchase quote/estimate ₹${cost.appliedPurchasePrice.toLocaleString('en-IN')}`
          : cost.property?.medianRatePerSqft
            ? `sale rate ₹${cost.property.medianRatePerSqft.toLocaleString('en-IN')}/sqft`
            : 'purchase quote needed';
        return {
          answer: `${target.name} (Buy mode): ${pricePart}, monthly operating fixed ₹${cost.monthlyFixed?.toLocaleString('en-IN')} (excl. purchase), ${breakEvenText}.`,
          citedZoneIds: [target.id],
        };
      }

      const sourceLabel =
        cost.priceSource === 'owner_quote'
          ? 'owner quote'
          : cost.rent?.confidence
            ? `confidence: ${cost.rent.confidence}`
            : 'baseline assumption';
      const rentVal = cost.appliedMonthlyRent
        ? `₹${cost.appliedMonthlyRent.toLocaleString('en-IN')}/mo (${cost.rentPerSqft || cost.rent?.valuePerSqft || 0}/sqft)`
        : cost.rent?.valuePerSqft
          ? `₹${cost.rent.valuePerSqft}/sqft/mo`
          : 'not found';
      return {
        answer: `${target.name} (Lease mode): rent ${rentVal} (${sourceLabel}), monthly fixed ₹${cost.monthlyFixed?.toLocaleString('en-IN')}, ${breakEvenText}.`,
        citedZoneIds: [target.id],
      };
    }
    return {
      answer: `No rent/cost lookup is cached for ${target.name} yet.`,
      citedZoneIds: [target.id],
    };
  }

  if (q.includes('least') || q.includes('lowest competition') || q.includes('uncrowded')) {
    const sorted = [...zones].sort((a, b) => a.competitorCount - b.competitorCount);
    const pick = sorted[0];
    return {
      answer: `${pick.name} has the fewest competitors (${pick.competitorCount}) with score ${Math.round(pick.score)} (${String(pick.verdict).toUpperCase()}).`,
      citedZoneIds: [pick.id],
    };
  }

  if (
    /\b(fit|fits|type|kind|concept|format|cuisine|niche|recommend|suggest|best|open|opportunity|positioning)\b/.test(
      q,
    )
  ) {
    const target = mentioned || zones[0];
    const rankLabel = mentionedRank ? `#${mentionedRank}` : `#${zones.indexOf(target) + 1}`;
    const fit = buildZoneFitSummary(target, places, insights?.[target.id]);
    const parts = [
      `For ${rankLabel} ${target.name} (score ${Math.round(target.score)}, ${String(target.verdict).toUpperCase()}):`,
    ];

    if (fit.topCategories.length > 0) {
      parts.push(
        `Existing ${businessType} mix is led by ${fit.topCategories
          .slice(0, 4)
          .map((c) => `${c.category} (${c.count}${c.avgRating ? `, ${c.avgRating}★` : ''})`)
          .join(', ')}.`,
      );
    } else {
      parts.push(
        `${target.competitorCount} competitors averaging ${target.avgRating || '—'}★ across ${(target.totalReviews || 0).toLocaleString('en-IN')} reviews.`,
      );
    }

    if (fit.angles.length > 0) {
      parts.push(`Best-fit angles from cached data: ${fit.angles.join('; ')}.`);
    }

    if (insights?.[target.id]?.topComplaints?.length) {
      parts.push(
        `Rival gaps to beat: ${insights[target.id].topComplaints
          .slice(0, 3)
          .map((c) => c.theme)
          .join(', ')}.`,
      );
    }

    return {
      answer: parts.join(' '),
      citedZoneIds: [target.id],
    };
  }

  const target = mentioned || zones[0];
  const cats = summarizeZoneCategories(places, target.id, 3);
  const catText =
    cats.length > 0
      ? ` Top categories: ${cats.map((c) => `${c.category} (${c.count})`).join(', ')}.`
      : '';
  return {
    answer: `${target.name} ranks with score ${Math.round(target.score)} (${String(target.verdict).toUpperCase()}, ${target.confidence} confidence): ${target.competitorCount} competitors, avg ${target.avgRating}★, ${(target.totalReviews || 0).toLocaleString('en-IN')} reviews.${catText}`,
    citedZoneIds: [target.id],
  };
}
