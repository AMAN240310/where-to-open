import fs from 'node:fs/promises';
import path from 'node:path';
import { getEnv, REPO_ROOT } from '../src/config/env.js';
import { defaultCache } from '../src/infra/cache.js';
import { getSessionCreditsSpent } from '../src/services/apiClient.js';
import { runCostLookup } from '../src/services/costLookup.js';
import { runDeepCheck } from '../src/services/deepcheck.js';
import { generatePlan } from '../src/services/planner.js';
import { getScanJob, startScan } from '../src/services/scanPipeline.js';

const SNAPSHOT_PATH = path.join(REPO_ROOT, 'fixtures', 'demo_jaipur_cafe.json');

async function main() {
  const env = getEnv();
  if (env.DEMO_MODE) {
    console.log('Running precache in DEMO_MODE=true (cache-only verification)...');
  }

  const plan = await generatePlan({
    businessType: 'cafe',
    location: { city: 'Jaipur' },
    gridSize: 3,
  });

  // Ensure default single-query plan used by demo preset is also cached
  const job = await startScan({
    ...plan,
    competitorQueries: ['cafe'],
    anchors: [
      { label: 'colleges', query: 'college', weight: 0.5 },
      { label: 'offices', query: 'coworking space', weight: 0.5 },
    ],
  });

  let current = getScanJob(job.scanId);
  while (current && current.status === 'running') {
    await new Promise((r) => setTimeout(r, 400));
    current = getScanJob(job.scanId);
  }

  if (!current || current.status !== 'completed') {
    throw new Error(`Demo scan failed: ${current?.error || 'unknown error'}`);
  }

  const deepcheck = await runDeepCheck({ scanId: job.scanId });
  const costs = await runCostLookup({ scanId: job.scanId });

  const snapshot = {
    generatedAt: new Date().toISOString(),
    plan: current.plan,
    zones: current.finalZones,
    places: current.places,
    insightsByZone: deepcheck.insightsByZone,
    costsByZone: costs.costsByZone,
  };

  await fs.writeFile(SNAPSHOT_PATH, JSON.stringify(snapshot, null, 2), 'utf8');
  console.log(`Saved offline demo snapshot to ${path.relative(REPO_ROOT, SNAPSHOT_PATH)}`);
  console.log('Stats:', {
    zones: snapshot.zones.length,
    places: snapshot.places.length,
    insightZones: Object.keys(snapshot.insightsByZone).length,
    costZones: Object.keys(snapshot.costsByZone).length,
    creditsSpentThisRun: getSessionCreditsSpent(),
    cache: defaultCache.stats(),
  });
}

main().catch((err) => {
  console.error('Precache failed:', err);
  process.exit(1);
});
