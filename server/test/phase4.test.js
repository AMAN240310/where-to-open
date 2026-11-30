import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { z } from 'zod';
import { JsonFileCache } from '../src/infra/cache.js';
import { JAIPUR_GEOCODE } from '../src/services/geocode.js';
import { llmJson, LlmValidationError } from '../src/services/llm.js';
import { DEFAULT_PLAN_TABLE, generatePlan } from '../src/services/planner.js';

const SimpleSchema = z.object({ ok: z.boolean(), items: z.array(z.string()).min(1) });

test('llmJson validates, retries once on invalid output, caches by prompt hash, and throws LlmValidationError', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wto-llm-'));
  const cache = new JsonFileCache(tmpDir);
  let calls = 0;

  // Attempt 1 invalid JSON, Attempt 2 valid JSON
  const mockFetchRetrySuccess = async () => {
    calls += 1;
    const text =
      calls === 1
        ? '{"ok": "not-bool"}'
        : JSON.stringify({ ok: true, items: ['cafe', 'coffee shop'] });
    return new Response(
      JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }),
      { status: 200 },
    );
  };

  const env = { GEMINI_API_KEY: 'test', LLM_MODEL: 'test-model', LLM_PROVIDER: 'gemini', DEMO_MODE: false };
  const result = await llmJson('test prompt 1', SimpleSchema, {
    cache,
    env,
    fetchImpl: mockFetchRetrySuccess,
  });
  assert.deepEqual(result, { ok: true, items: ['cafe', 'coffee shop'] });
  assert.equal(calls, 2);

  // Second call hits cache with 0 network calls
  const cachedResult = await llmJson('test prompt 1', SimpleSchema, {
    cache,
    env,
    fetchImpl: mockFetchRetrySuccess,
  });
  assert.deepEqual(cachedResult, result);
  assert.equal(calls, 2);

  // Two consecutive invalid outputs throw LlmValidationError
  let badCalls = 0;
  const mockFetchAlwaysBad = async () => {
    badCalls += 1;
    return new Response(
      JSON.stringify({ candidates: [{ content: { parts: [{ text: 'not json' }] } }] }),
      { status: 200 },
    );
  };

  await assert.rejects(
    () =>
      llmJson('test prompt 2', SimpleSchema, {
        cache,
        env,
        fetchImpl: mockFetchAlwaysBad,
      }),
    LlmValidationError,
  );
  assert.equal(badCalls, 2);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('generatePlan uses LLM result when valid and falls back to 6-business table on failure', async () => {
  const geoStub = async () => ({ ...JAIPUR_GEOCODE });

  // LLM success
  const llmPlan = await generatePlan(
    { businessType: 'cafe', location: { city: 'Jaipur' } },
    {
      geocodeFn: geoStub,
      llmJsonFn: async () => ({
        competitorQueries: ['cafe', 'specialty coffee'],
        anchors: [
          { label: 'colleges', query: 'college', weight: 0.7 },
          { label: 'offices', query: 'coworking', weight: 0.7 },
        ],
        costDefaults: DEFAULT_PLAN_TABLE.cafe.costDefaults,
      }),
    },
  );
  assert.equal(llmPlan.source, 'llm');
  assert.equal(llmPlan.anchors.length, 2);
  assert.equal(
    Number((llmPlan.anchors[0].weight + llmPlan.anchors[1].weight).toFixed(2)),
    1,
  );

  // LLM failure -> fallback table for all 6 business types
  for (const biz of ['cafe', 'restaurant', 'dentist', 'pet clinic', 'gym', 'pharmacy']) {
    const fallbackPlan = await generatePlan(
      { businessType: biz, location: { city: 'Jaipur' } },
      {
        geocodeFn: geoStub,
        llmJsonFn: async () => {
          throw new Error('Gemini unavailable');
        },
      },
    );
    assert.equal(fallbackPlan.source, 'default');
    assert.equal(fallbackPlan.businessType, biz);
    assert.equal(fallbackPlan.anchors.length, 2);
    assert.ok(fallbackPlan.competitorQueries.length >= 2);
  }
});
