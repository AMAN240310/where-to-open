import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { REPO_ROOT } from '../config/env.js';

const DEFAULT_CACHE_DIR = path.join(REPO_ROOT, 'server', 'data', 'cache');

/**
 * Deterministic JSON serialization with sorted object keys for stable hashing.
 */
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

export function hashKey(namespace, payload) {
  return crypto
    .createHash('sha256')
    .update(`${namespace}:${stableStringify(payload)}`)
    .digest('hex');
}

/**
 * JSON-file backed cache behind a simple get/set/stats interface.
 * Uses one JSON file per hash key to avoid concurrent write corruption.
 */
export class JsonFileCache {
  constructor(cacheDir = DEFAULT_CACHE_DIR) {
    this.cacheDir = cacheDir;
    this.memory = new Map();
    this.hits = 0;
    this.misses = 0;
    fs.mkdirSync(this.cacheDir, { recursive: true });
  }

  _filePath(key) {
    return path.join(this.cacheDir, `${key}.json`);
  }

  async get(key) {
    if (this.memory.has(key)) {
      this.hits += 1;
      return { hit: true, value: this.memory.get(key) };
    }

    const filePath = this._filePath(key);
    try {
      const raw = await fsp.readFile(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      this.memory.set(key, parsed.value);
      this.hits += 1;
      return { hit: true, value: parsed.value };
    } catch (err) {
      if (err.code !== 'ENOENT') {
        console.warn(`Cache read failed for ${key}:`, err.message);
      }
      this.misses += 1;
      return { hit: false, value: null };
    }
  }

  async set(key, value, meta = {}) {
    this.memory.set(key, value);
    await fsp.mkdir(this.cacheDir, { recursive: true });
    const filePath = this._filePath(key);
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    const record = {
      key,
      savedAt: new Date().toISOString(),
      meta,
      value,
    };
    await fsp.writeFile(tmpPath, JSON.stringify(record, null, 2), 'utf8');
    await fsp.rename(tmpPath, filePath);
  }

  stats() {
    return {
      cacheHits: this.hits,
      cacheMisses: this.misses,
    };
  }
}

export const defaultCache = new JsonFileCache();
