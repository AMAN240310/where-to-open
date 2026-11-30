import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildReportPdf } from '../src/utils/exportPdf.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONTRACTS_DIR = path.resolve(__dirname, '../../fixtures/contracts');

test('buildReportPdf renders a 1-page A4 PDF from contract fixtures', () => {
  const plan = JSON.parse(fs.readFileSync(path.join(CONTRACTS_DIR, 'plan.json'), 'utf8'));
  const rankedZones = JSON.parse(fs.readFileSync(path.join(CONTRACTS_DIR, 'zone.json'), 'utf8'));
  const insight = JSON.parse(fs.readFileSync(path.join(CONTRACTS_DIR, 'zoneInsight.json'), 'utf8'));
  const cost = JSON.parse(fs.readFileSync(path.join(CONTRACTS_DIR, 'cost.json'), 'utf8'));

  const doc = buildReportPdf({
    plan,
    rankedZones,
    insightsByZone: { [insight.zoneId]: insight },
    costsByZone: { [cost.zoneId]: cost },
    focusZoneId: rankedZones[0].id,
  });

  assert.equal(doc.getNumberOfPages(), 1);
  const pdfOutput = doc.output('arraybuffer');
  assert.ok(pdfOutput.byteLength > 1000);
});
