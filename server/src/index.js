import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';
import { getEnv, REPO_ROOT } from './config/env.js';
import { defaultCache } from './infra/cache.js';
import { getSessionCreditsSpent } from './services/apiClient.js';
import { AuthError, defaultAuthService, parseCookies } from './services/auth.js';
import { runCostLookup } from './services/costLookup.js';
import { runDeepCheck } from './services/deepcheck.js';
import { searchCities } from './services/geocode.js';
import { generatePlan } from './services/planner.js';
import { runPropertyLookup } from './services/propertyLookup.js';
import { answerZoneQuestion } from './services/qa.js';
import { getScanJob, startScan, subdivideZone } from './services/scanPipeline.js';

const DEFAULT_CLIENT_DIST_DIR = path.join(REPO_ROOT, 'client', 'dist');

function extractRequestToken(req) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies.wto_session || '';
}

function setSessionCookie(res, token, ttlSeconds) {
  res.cookie('wto_session', token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: ttlSeconds * 1000,
  });
}

/**
 * Creates the Express application with API routes followed by static React
 * bundle serving and navigation fallback when built assets exist.
 */
export function createApp({
  clientDistDir = DEFAULT_CLIENT_DIST_DIR,
  serveClient,
} = {}) {
  const env = getEnv();
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/auth/me', async (req, res) => {
    try {
      const token = extractRequestToken(req);
      const user = await defaultAuthService.getUserFromToken(token);
      return res.json({ user });
    } catch {
      return res.json({ user: null });
    }
  });

  app.post('/api/auth/register', async (req, res) => {
    try {
      const { user, token, ttlSeconds } = await defaultAuthService.register(req.body || {});
      setSessionCookie(res, token, ttlSeconds);
      return res.status(201).json({ user, token });
    } catch (err) {
      const status = err instanceof AuthError ? err.status : 400;
      return res.status(status).json({ error: err.message, code: err.code || 'REGISTER_FAILED' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const { user, token, ttlSeconds } = await defaultAuthService.login(req.body || {});
      setSessionCookie(res, token, ttlSeconds);
      return res.json({ user, token });
    } catch (err) {
      const status = err instanceof AuthError ? err.status : 400;
      return res.status(status).json({ error: err.message, code: err.code || 'LOGIN_FAILED' });
    }
  });

  app.post('/api/auth/demo', async (req, res) => {
    try {
      const { user, token, ttlSeconds } = await defaultAuthService.loginDemo(req.body || {});
      setSessionCookie(res, token, ttlSeconds);
      return res.json({ user, token });
    } catch (err) {
      return res.status(400).json({ error: err.message, code: 'DEMO_LOGIN_FAILED' });
    }
  });

  app.post('/api/auth/logout', (_req, res) => {
    res.clearCookie('wto_session', { path: '/' });
    return res.json({ ok: true });
  });

  app.get('/api/health', (_req, res) => {
    const cacheStats = defaultCache.stats();
    res.json({
      ok: true,
      demoMode: env.DEMO_MODE,
      creditsSpent: getSessionCreditsSpent(),
      cacheHits: cacheStats.cacheHits,
      cacheMisses: cacheStats.cacheMisses,
    });
  });

  app.get('/api/demo', async (_req, res) => {
    try {
      const raw = await fs.readFile(
        path.join(REPO_ROOT, 'fixtures', 'demo_jaipur_cafe.json'),
        'utf8',
      );
      return res.json(JSON.parse(raw));
    } catch {
      return res
        .status(404)
        .json({ error: 'Demo snapshot not found; run npm run precache first.' });
    }
  });

  app.get('/api/geocode/search', async (req, res) => {
    try {
      const q = String(req.query.q || '').trim();
      const limit = Math.max(1, Math.min(10, Number(req.query.limit) || 6));
      const results = await searchCities(q, { limit });
      return res.json({ query: q, results });
    } catch (err) {
      return res.status(400).json({ error: err.message, results: [] });
    }
  });

  app.post('/api/plan', async (req, res) => {
    try {
      const body = req.body || {};
      const { businessType, location, city, pincode, center, bbox, gridSize } = body;
      if (!businessType || (!location && !city && !pincode && !center)) {
        return res
          .status(400)
          .json({ error: 'Provide businessType and location (city, pincode, or center)' });
      }
      const plan = await generatePlan({
        businessType,
        location,
        city,
        pincode,
        center,
        bbox,
        gridSize,
      });
      return res.json(plan);
    } catch (err) {
      const status = err.code === 'DEMO_CACHE_MISS' ? 404 : 400;
      return res.status(status).json({ error: err.message, code: err.code || 'PLAN_FAILED' });
    }
  });

  app.post('/api/scan', async (req, res) => {
    try {
      const body = req.body || {};
      if (!body.city && !body.pincode && !body.center) {
        return res.status(400).json({ error: 'Provide city, pincode, or center {lat, lng}' });
      }
      const job = await startScan(body);
      return res.status(202).json({
        scanId: job.scanId,
        status: job.status,
        plan: job.plan,
      });
    } catch (err) {
      const status = err.code === 'DEMO_CACHE_MISS' ? 404 : 400;
      return res.status(status).json({ error: err.message, code: err.code || 'BAD_REQUEST' });
    }
  });

  app.get('/api/scan/:id', (req, res) => {
    const job = getScanJob(req.params.id);
    if (!job) {
      return res.status(404).json({ error: 'Scan not found' });
    }
    return res.json({
      scanId: job.scanId,
      status: job.status,
      plan: job.plan,
      progress: job.progress,
      partialZones: job.partialZones,
      finalZones: job.finalZones,
      places: job.status === 'completed' ? job.places : [],
      insightsByZone: job.insightsByZone || {},
      costsByZone: job.costsByZone || {},
      error: job.error,
      errorCode: job.errorCode,
    });
  });

  app.post('/api/deepcheck', async (req, res) => {
    try {
      const { scanId } = req.body || {};
      if (!scanId) {
        return res.status(400).json({ error: 'scanId is required' });
      }
      const result = await runDeepCheck({ scanId });
      return res.json(result);
    } catch (err) {
      const status =
        err.code === 'SCAN_NOT_FOUND' || err.code === 'DEMO_CACHE_MISS'
          ? 404
          : err.code === 'CREDIT_LIMIT_EXCEEDED'
            ? 429
            : 400;
      return res.status(status).json({ error: err.message, code: err.code || 'DEEPCHECK_FAILED' });
    }
  });

  app.post('/api/costs', async (req, res) => {
    try {
      const { scanId } = req.body || {};
      if (!scanId) {
        return res.status(400).json({ error: 'scanId is required' });
      }
      const result = await runCostLookup({ scanId });
      return res.json(result);
    } catch (err) {
      const status =
        err.code === 'SCAN_NOT_FOUND' || err.code === 'DEMO_CACHE_MISS'
          ? 404
          : err.code === 'CREDIT_LIMIT_EXCEEDED'
            ? 429
            : 400;
      return res.status(status).json({ error: err.message, code: err.code || 'COSTS_FAILED' });
    }
  });

  app.post('/api/property-prices', async (req, res) => {
    try {
      const result = await runPropertyLookup(req.body || {});
      return res.json(result);
    } catch (err) {
      const status =
        err.status ||
        (err.code === 'SCAN_NOT_FOUND' ||
        err.code === 'ZONE_NOT_FOUND' ||
        err.code === 'DEMO_CACHE_MISS'
          ? 404
          : err.code === 'CREDIT_LIMIT_EXCEEDED'
            ? 429
            : 400);
      return res
        .status(status)
        .json({ error: err.message, code: err.code || 'PROPERTY_LOOKUP_FAILED' });
    }
  });

  app.post('/api/qa', async (req, res) => {
    try {
      const { scanId, question, zones, places, insightsByZone, costsByZone, plan } = req.body || {};
      if (!question) {
        return res.status(400).json({ error: 'question is required' });
      }
      const result = await answerZoneQuestion({
        scanId,
        question,
        zones,
        places,
        insightsByZone,
        costsByZone,
        plan,
      });
      return res.json(result);
    } catch (err) {
      return res.status(400).json({ error: err.message, code: err.code || 'QA_FAILED' });
    }
  });

  app.post('/api/scan/:id/subdivide', async (req, res) => {
    try {
      const { zoneId } = req.body || {};
      if (!zoneId) {
        return res.status(400).json({ error: 'zoneId is required' });
      }
      const result = await subdivideZone({ scanId: req.params.id, zoneId });
      return res.json(result);
    } catch (err) {
      const status =
        err.code === 'SCAN_NOT_FOUND' ||
        err.code === 'ZONE_NOT_FOUND' ||
        err.code === 'DEMO_CACHE_MISS'
          ? 404
          : err.code === 'CREDIT_LIMIT_EXCEEDED'
            ? 429
            : 400;
      return res.status(status).json({ error: err.message, code: err.code || 'SUBDIVIDE_FAILED' });
    }
  });

  // Unknown API routes always return 404 JSON instead of falling through to the SPA.
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found', code: 'NOT_FOUND' });
  });

  const resolvedDistDir = path.resolve(clientDistDir);
  const clientIndexHtml = path.join(resolvedDistDir, 'index.html');
  const shouldServeClient = serveClient ?? fsSync.existsSync(clientIndexHtml);

  if (shouldServeClient && fsSync.existsSync(clientIndexHtml)) {
    app.use(express.static(resolvedDistDir, { index: false }));

    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/assets/') || path.extname(req.path)) {
        return next();
      }
      return res.sendFile(clientIndexHtml);
    });
  }

  app.use((_req, res) => {
    res.status(404).send('Not Found');
  });

  return app;
}

const isEntrypoint =
  process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isEntrypoint) {
  const env = getEnv();
  const host = '0.0.0.0';
  const app = createApp();
  app.listen(env.PORT, host, () => {
    console.log(`Where to Open server listening on http://${host}:${env.PORT}`);
  });
}
