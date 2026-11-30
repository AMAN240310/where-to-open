import { z } from 'zod';
import {
  answerGroundedQuestion,
  summarizeZoneCategories,
} from '@where-to-open/shared/qa.js';
import { llmJson, renderPrompt } from './llm.js';
import { getScanJob } from './scanPipeline.js';

export const QaSchema = z.object({
  answer: z.string().min(1),
  citedZoneIds: z.array(z.string()).default([]),
});

export async function answerZoneQuestion(
  { scanId, question, zones, places, insightsByZone, costsByZone, plan },
  { llmJsonFn = llmJson, getJobFn = getScanJob } = {},
) {
  const cleanQ = String(question || '').trim();
  if (!cleanQ) {
    throw new Error('question is required');
  }

  const job = scanId ? getJobFn(scanId) : null;
  const effectiveZones = job?.finalZones?.length ? job.finalZones : zones || [];
  const effectivePlaces = job?.places?.length ? job.places : places || [];
  const effectiveInsights =
    insightsByZone && Object.keys(insightsByZone).length > 0
      ? insightsByZone
      : job?.insightsByZone || {};
  const effectiveCosts = {
    ...(job?.costsByZone || {}),
    ...(costsByZone || {}),
  };
  const effectivePlan = job?.plan || plan || {};

  const context = {
    businessType: effectivePlan.businessType,
    city: effectivePlan.city,
    zones: effectiveZones.map((z) => ({
      id: z.id,
      name: z.name,
      score: z.score,
      verdict: z.verdict,
      confidence: z.confidence,
      competitorCount: z.competitorCount,
      avgRating: z.avgRating,
      totalReviews: z.totalReviews,
      lowRatedShare: z.lowRatedShare,
      anchorCounts: z.anchorCounts,
      capped: z.capped,
      openLateGap: z.openLateGap || false,
      openLateCount: z.openLateCount || 0,
      knownHoursCount: z.knownHoursCount || 0,
      reasons: z.reasons,
      topCategories: summarizeZoneCategories(effectivePlaces, z.id, 5),
    })),
    insights: Object.fromEntries(
      Object.entries(effectiveInsights).map(([zid, ins]) => [
        zid,
        {
          topComplaints: ins.topComplaints,
          topStrengths: ins.topStrengths,
          positioning: ins.positioning,
        },
      ]),
    ),
    costs: effectiveCosts,
  };

  try {
    const prompt = await renderPrompt('qa.txt', {
      question: cleanQ,
      contextJson: JSON.stringify(context),
    });
    const res = await llmJsonFn(prompt, QaSchema);
    const validIds = new Set(effectiveZones.map((z) => z.id));
    return {
      answer: res.answer,
      citedZoneIds: (res.citedZoneIds || []).filter((id) => validIds.has(id)),
      source: 'llm',
    };
  } catch {
    const fallback = answerGroundedQuestion({
      question: cleanQ,
      zones: effectiveZones,
      places: effectivePlaces,
      insights: effectiveInsights,
      costs: effectiveCosts,
      businessType: effectivePlan.businessType || 'business',
    });
    return {
      ...fallback,
      source: 'grounded-fallback',
    };
  }
}
