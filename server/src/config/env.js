import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, '../../..');

let envLoaded = false;

/**
 * Loads .env from the repository root once using Node's built-in loader.
 */
export function loadEnv() {
  if (envLoaded) return;
  envLoaded = true;
  const envPath = path.join(REPO_ROOT, '.env');
  if (fs.existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
}

/**
 * Returns validated runtime configuration derived from environment variables.
 */
export function getEnv() {
  loadEnv();
  return {
    SCRAPINGDOG_API_KEY: process.env.SCRAPINGDOG_API_KEY || '',
    GEMINI_API_KEY: process.env.GEMINI_API_KEY || '',
    LLM_PROVIDER: process.env.LLM_PROVIDER || 'gemini',
    LLM_MODEL: process.env.LLM_MODEL || '',
    PORT: Number(process.env.PORT || 3001),
    DEMO_MODE: process.env.DEMO_MODE === 'true',
    MAX_CREDITS_PER_SCAN: Number(process.env.MAX_CREDITS_PER_SCAN || 700),
    MAX_CREDITS_PER_PROPERTY_LOOKUP: Number(
      process.env.MAX_CREDITS_PER_PROPERTY_LOOKUP || process.env.MAX_CREDITS_PER_SCAN || 700,
    ),
    CONCURRENCY: Number(process.env.CONCURRENCY || 5),
  };
}
