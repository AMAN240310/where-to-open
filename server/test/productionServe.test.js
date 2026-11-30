import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createApp } from '../src/index.js';

function startEphemeralServer(app) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${addr.port}`,
      });
    });
    server.on('error', reject);
  });
}

test('createApp serves API routes, React SPA fallback, and 404s missing assets/unknown API', async () => {
  const tmpDist = await fs.mkdtemp(path.join(os.tmpdir(), 'wto-dist-'));
  await fs.mkdir(path.join(tmpDist, 'assets'), { recursive: true });
  await fs.writeFile(
    path.join(tmpDist, 'index.html'),
    '<!doctype html><html><body><div id="root">WhereToOpenSPA</div></body></html>',
    'utf8',
  );
  await fs.writeFile(
    path.join(tmpDist, 'assets', 'app-123.js'),
    'console.log("ok");',
    'utf8',
  );

  const app = createApp({ clientDistDir: tmpDist, serveClient: true });
  const { server, baseUrl } = await startEphemeralServer(app);

  try {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.ok, true);

    const demoRes = await fetch(`${baseUrl}/api/demo`);
    assert.equal(demoRes.status, 200);
    const demoJson = await demoRes.json();
    assert.equal(demoJson.plan?.city, 'Jaipur');
    assert.ok(Array.isArray(demoJson.zones) && demoJson.zones.length > 0);

    const unknownApiGet = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(unknownApiGet.status, 404);
    const unknownApiJson = await unknownApiGet.json();
    assert.equal(unknownApiJson.code, 'NOT_FOUND');

    const unknownApiPost = await fetch(`${baseUrl}/api/does-not-exist`, { method: 'POST' });
    assert.equal(unknownApiPost.status, 404);

    const rootRes = await fetch(`${baseUrl}/`);
    assert.equal(rootRes.status, 200);
    assert.match(rootRes.headers.get('content-type') || '', /text\/html/);
    assert.match(await rootRes.text(), /WhereToOpenSPA/);

    const spaFallbackRes = await fetch(`${baseUrl}/results`);
    assert.equal(spaFallbackRes.status, 200);
    assert.match(spaFallbackRes.headers.get('content-type') || '', /text\/html/);
    assert.match(await spaFallbackRes.text(), /WhereToOpenSPA/);

    const assetOkRes = await fetch(`${baseUrl}/assets/app-123.js`);
    assert.equal(assetOkRes.status, 200);
    assert.match(await assetOkRes.text(), /console\.log/);

    const missingAssetRes = await fetch(`${baseUrl}/assets/missing-999.js`);
    assert.equal(missingAssetRes.status, 404);

    const missingFileRes = await fetch(`${baseUrl}/missing-image.png`);
    assert.equal(missingFileRes.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tmpDist, { recursive: true, force: true });
  }
});
