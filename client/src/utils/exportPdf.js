import { jsPDF } from 'jspdf';
import { buildAppliedZoneCost, estimateCost } from '@where-to-open/shared/estimate.js';

const VERDICT_COLORS = {
  go: { fill: [209, 250, 229], stroke: [5, 150, 105], text: [6, 95, 70] },
  maybe: { fill: [254, 243, 199], stroke: [217, 119, 6], text: [146, 64, 14] },
  avoid: { fill: [255, 228, 230], stroke: [225, 29, 72], text: [159, 18, 57] },
};

function fmtInr(n) {
  return `Rs ${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
}

function drawZoneMap(doc, zones, x, y, width, height) {
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(x, y, width, height, 2, 2, 'FD');

  const valid = zones.filter((z) => z.bounds);
  if (valid.length === 0) return;

  const minW = Math.min(...valid.map((z) => z.bounds.west));
  const maxE = Math.max(...valid.map((z) => z.bounds.east));
  const minS = Math.min(...valid.map((z) => z.bounds.south));
  const maxN = Math.max(...valid.map((z) => z.bounds.north));
  const spanLng = Math.max(0.001, maxE - minW);
  const spanLat = Math.max(0.001, maxN - minS);

  const pad = 3;
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;

  for (const zone of valid) {
    const b = zone.bounds;
    const cx = x + pad + ((b.west - minW) / spanLng) * innerW;
    const cy = y + pad + ((maxN - b.north) / spanLat) * innerH;
    const cw = ((b.east - b.west) / spanLng) * innerW;
    const ch = ((b.north - b.south) / spanLat) * innerH;

    const pal = VERDICT_COLORS[zone.verdict] || VERDICT_COLORS.maybe;
    doc.setFillColor(...pal.fill);
    doc.setDrawColor(...pal.stroke);
    doc.setLineWidth(0.4);
    doc.roundedRect(cx + 0.6, cy + 0.6, Math.max(2, cw - 1.2), Math.max(2, ch - 1.2), 1.5, 1.5, 'FD');

    doc.setTextColor(...pal.text);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(`${Math.round(zone.score)}`, cx + cw / 2, cy + ch / 2 - 1, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    const shortName = String(zone.name || zone.id).slice(0, 14);
    doc.text(shortName, cx + cw / 2, cy + ch / 2 + 3.5, { align: 'center' });
  }
}

/**
 * Generates a one-page A4 PDF summary with drawn zone map, top 3 verdicts,
 * competitor complaints, unified cost/property summary, and disclaimer.
 */
export function buildReportPdf({
  plan,
  rankedZones = [],
  insightsByZone = {},
  costsByZone = {},
  focusZoneId = null,
}) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210;
  const margin = 12;

  // Header band
  doc.setFillColor(15, 118, 110);
  doc.rect(0, 0, pageW, 22, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  const titleBiz = String(plan?.businessType || 'Business');
  const titleCity = String(plan?.city || 'Selected Area');
  doc.text(`Where to Open: ${titleBiz} in ${titleCity}`, margin, 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `Generated ${new Date().toLocaleDateString('en-IN')} | ${rankedZones.length} zones evaluated | Public Maps & OSM data`,
    margin,
    17,
  );

  // Left: Drawn zone map (no tile screenshots)
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Zone Map (Score & Verdict)', margin, 30);
  drawZoneMap(doc, rankedZones, margin, 32, 86, 68);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Green = Go   |   Amber = Maybe   |   Red = Avoid', margin, 105);

  // Right: Unified Cost & Property Summary for focus zone (or #1 zone)
  const focusZone =
    rankedZones.find((z) => z.id === focusZoneId) || rankedZones[0] || null;
  const costObj = focusZone ? costsByZone?.[focusZone.id] : null;
  const defaults = plan?.costDefaults || {};

  const unified =
    costObj && typeof costObj.monthlyFixed === 'number' && costObj.inputs
      ? costObj
      : buildAppliedZoneCost({
          zoneId: focusZone?.id,
          costDefaults: defaults,
          legacyCost: costObj,
          transactionType: costObj?.transactionType || 'lease',
        });

  const est = unified.inputs
    ? estimateCost(
        unified.inputs,
        unified.property?.evidenceState === 'sufficient'
          ? unified.property.medianRatePerSqft
          : unified.rent?.valuePerSqft ?? null,
        { transactionType: unified.transactionType || 'lease' },
      )
    : unified;

  const txMode = unified.transactionType || 'lease';
  const rentConf = unified.rent?.confidence || costObj?.rent?.confidence || 'none';
  const sourceTag =
    est.priceSource === 'owner_quote'
      ? 'Owner quote'
      : est.priceSource === 'comparable_estimate'
        ? 'Asking-price evidence'
        : 'Baseline assumption';

  const rx = 104;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(
    `${txMode === 'buy' ? 'Purchase & Cost' : 'Lease & Cost'} (${focusZone?.name || 'Top Zone'})`,
    rx,
    30,
  );

  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(rx, 32, 94, 68, 2, 2, 'FD');

  let cy = 39;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);

  if (txMode === 'buy') {
    doc.text(
      `Purchase: ${est.purchasePrice ? fmtInr(est.purchasePrice) : 'Quote needed'} (${est.pricePerSqft ? `${fmtInr(est.pricePerSqft)}/sqft` : 'n/a'})`,
      rx + 3,
      cy,
    );
    cy += 5.5;
    doc.text(
      `Closing: ${fmtInr(est.closingCosts)} | Source: ${sourceTag}`,
      rx + 3,
      cy,
    );
    cy += 5.5;
  } else {
    doc.text(
      `Monthly Rent: ${fmtInr(est.monthlyRent)} (${fmtInr(est.rentPerSqft)}/sqft · ${sourceTag})`,
      rx + 3,
      cy,
    );
    cy += 5.5;
    doc.text(`Confidence: ${rentConf} | Area: ${unified.inputs?.areaSqft || defaults.areaSqft || 600} sqft`, rx + 3, cy);
    cy += 5.5;
  }

  doc.setFont('helvetica', 'bold');
  doc.text(
    txMode === 'buy'
      ? `Operating fixed (excl. purchase): ${fmtInr(est.monthlyFixed)}`
      : `Monthly fixed: ${fmtInr(est.monthlyFixed)}`,
    rx + 3,
    cy,
  );
  cy += 5.5;
  doc.text(`Upfront capital: ${fmtInr(est.upfront)}`, rx + 3, cy);
  cy += 6;
  doc.setTextColor(6, 95, 70);
  const beText =
    est.breakEven?.unavailable || est.breakEven?.base === null
      ? `Break-even: Unavailable (invalid contribution/days)`
      : `Break-even (${est.operatingDays || 30}d): ${est.breakEven.base} cust/day (${est.breakEven.low}-${est.breakEven.high})`;
  doc.text(beText, rx + 3, cy);
  cy += 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(71, 85, 105);
  const sources = unified.rent?.sources || costObj?.rent?.sources || [];
  if (sources.length > 0) {
    doc.text('Asking-price evidence:', rx + 3, cy);
    cy += 4;
    for (const src of sources.slice(0, 3)) {
      const line = `- ${src.domain}: ${String(src.title || '').slice(0, 44)}`;
      doc.text(line, rx + 3, cy);
      cy += 4;
    }
  } else {
    doc.text('Uses applied assumptions / quote (no lookup sources).', rx + 3, cy);
  }

  // Top 3 Shortlist section
  let y = 115;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Top 3 Zones, Reasons & Competitor Weaknesses', margin, y);
  y += 5;

  const top3 = rankedZones.slice(0, 3);
  for (let i = 0; i < top3.length; i += 1) {
    const z = top3[i];
    const pal = VERDICT_COLORS[z.verdict] || VERDICT_COLORS.maybe;
    const insight = insightsByZone?.[z.id];
    const cardTop = y;

    doc.setDrawColor(226, 232, 240);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(margin, cardTop, 186, 48, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(`#${i + 1} ${z.name}`, margin + 3, cardTop + 6);

    doc.setTextColor(...pal.text);
    doc.text(
      `${String(z.verdict || '').toUpperCase()}  |  Score ${Math.round(z.score)}  |  Conf: ${z.confidence}`,
      pageW - margin - 3,
      cardTop + 6,
      { align: 'right' },
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    let innerY = cardTop + 12;

    for (const reason of (z.reasons || []).slice(0, 2)) {
      const wrapped = doc.splitTextToSize(`• ${reason}`, 178);
      doc.text(wrapped[0], margin + 3, innerY);
      innerY += 4.5;
    }

    const complaints = (insight?.topComplaints || [])
      .slice(0, 3)
      .map((c) => `${c.theme} (${c.placesAffected})`)
      .join(' · ');

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(159, 18, 57);
    doc.text(
      complaints
        ? `Complaints: ${complaints.slice(0, 95)}`
        : 'Complaints: Deep check not run for this zone yet',
      margin + 3,
      innerY + 1,
    );
    innerY += 5.5;

    if (insight?.positioning) {
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(6, 95, 70);
      const posLines = doc.splitTextToSize(`Opportunity: ${insight.positioning}`, 178);
      doc.text(posLines.slice(0, 2), margin + 3, innerY + 1);
    }

    y += 52;
  }

  // Persistent disclaimer footer
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, 279, pageW - margin, 279);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Decision support, not a guarantee.', margin, 285);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Demand anchors are footfall proxies; asking-price evidence & review prices are indicative; cost and quote inputs are editable.',
    margin,
    290,
  );

  return doc;
}

export function downloadReportPdf(args) {
  const doc = buildReportPdf(args);
  const slug = String(args?.plan?.city || 'report')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-');
  doc.save(`where-to-open-${slug}.pdf`);
}
