import fs from 'node:fs/promises';
import path from 'node:path';
import { getEnv, REPO_ROOT } from '../config/env.js';
import { defaultCache, hashKey } from '../infra/cache.js';
import { DemoCacheMissError } from './apiClient.js';

export class LlmError extends Error {
  constructor(message, code = 'LLM_ERROR') {
    super(message);
    this.name = 'LlmError';
    this.code = code;
  }
}

export class LlmValidationError extends LlmError {
  constructor(message) {
    super(message, 'LLM_VALIDATION_FAILED');
    this.name = 'LlmValidationError';
  }
}

export async function renderPrompt(filename, vars = {}) {
  const filePath = path.join(REPO_ROOT, 'server', 'prompts', filename);
  let template = await fs.readFile(filePath, 'utf8');
  for (const [key, val] of Object.entries(vars)) {
    template = template.replaceAll(`{{${key}}}`, String(val ?? ''));
  }
  return template;
}

function stripMarkdownFences(text) {
  const trimmed = String(text || '').trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

async function callGemini({ prompt, env, fetchImpl, temperature }) {
  if (!env.GEMINI_API_KEY || env.GEMINI_API_KEY === 'your_gemini_api_key_here') {
    throw new LlmError('GEMINI_API_KEY is not configured', 'LLM_NOT_CONFIGURED');
  }
  if (!env.LLM_MODEL) {
    throw new LlmError('LLM_MODEL is not configured', 'LLM_NOT_CONFIGURED');
  }

  const modelPath = env.LLM_MODEL.startsWith('models/')
    ? env.LLM_MODEL
    : `models/${env.LLM_MODEL}`;
  const url = `https://generativelanguage.googleapis.com/v1beta/${modelPath}:generateContent?key=${encodeURIComponent(
    env.GEMINI_API_KEY,
  )}`;

  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature,
        responseMimeType: 'application/json',
      },
    }),
    signal: AbortSignal.timeout(25000),
  });

  const bodyText = await res.text();
  if (!res.ok) {
    throw new LlmError(`Gemini HTTP ${res.status}: ${bodyText.slice(0, 200)}`, 'LLM_HTTP_ERROR');
  }

  const payload = JSON.parse(bodyText);
  const text = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new LlmError('Gemini returned empty candidate text', 'LLM_EMPTY_RESPONSE');
  }
  return text;
}

async function callProvider({ prompt, env, fetchImpl, temperature }) {
  const provider = (env.LLM_PROVIDER || 'gemini').toLowerCase();
  if (provider === 'gemini') {
    return callGemini({ prompt, env, fetchImpl, temperature });
  }
  throw new LlmError(`Unsupported LLM_PROVIDER: ${provider}`, 'LLM_PROVIDER_UNSUPPORTED');
}

/**
 * Calls the configured LLM in JSON mode, validates against zodSchema,
 * retries once on invalid output, and caches validated outputs by prompt hash.
 */
export async function llmJson(
  prompt,
  zodSchema,
  { cache = defaultCache, env = getEnv(), fetchImpl = fetch, temperature = 0.2 } = {},
) {
  const cacheKey = hashKey('llm', {
    provider: env.LLM_PROVIDER || 'gemini',
    model: env.LLM_MODEL || '',
    prompt,
  });

  const cached = await cache.get(cacheKey);
  if (cached.hit) {
    const parsedCached = zodSchema.safeParse(cached.value);
    if (parsedCached.success) {
      return parsedCached.data;
    }
  }

  if (env.DEMO_MODE) {
    throw new DemoCacheMissError('llm');
  }

  let activePrompt = prompt;
  let lastReason = '';

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const rawText = await callProvider({
      prompt: activePrompt,
      env,
      fetchImpl,
      temperature,
    });

    try {
      const jsonVal = JSON.parse(stripMarkdownFences(rawText));
      const result = zodSchema.safeParse(jsonVal);
      if (result.success) {
        await cache.set(cacheKey, result.data, {
          provider: env.LLM_PROVIDER || 'gemini',
          model: env.LLM_MODEL,
        });
        return result.data;
      }
      lastReason = result.error.issues
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .join('; ');
    } catch (err) {
      lastReason = err.message;
    }

    activePrompt = `${prompt}\n\nYour previous output was invalid (${lastReason}). Return ONLY valid JSON matching the required schema.`;
  }

  throw new LlmValidationError(`LLM returned invalid JSON twice: ${lastReason}`);
}
