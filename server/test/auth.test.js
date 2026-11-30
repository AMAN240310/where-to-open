import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AuthError, createAuthService, DEMO_ACCOUNT, parseCookies } from '../src/services/auth.js';

test('authService registers, verifies scrypt password, rejects duplicates, and validates HMAC tokens', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wto-auth-'));
  const auth = createAuthService({ authDir: tmpDir, secret: 'test-auth-secret-32chars' });

  const reg = await auth.register({
    name: 'Aman Kumar',
    email: 'Aman@Example.com',
    password: 'StrongPassword123',
    targetVertical: 'Cafe & Dining',
    rememberDevice: true,
  });

  assert.equal(reg.user.email, 'aman@example.com');
  assert.equal(reg.user.creditsRemaining, null);
  assert.equal(reg.user.unlimitedCredits, true);
  assert.equal(reg.user.passwordHash, undefined);
  assert.ok(reg.token);

  // Duplicate email rejected with 409
  await assert.rejects(
    () =>
      auth.register({
        name: 'Duplicate',
        email: 'aman@example.com',
        password: 'AnotherPassword1',
      }),
    (err) => err instanceof AuthError && err.status === 409,
  );

  // Wrong password rejected with 401
  await assert.rejects(
    () =>
      auth.login({
        email: 'aman@example.com',
        password: 'WrongPassword',
      }),
    (err) => err instanceof AuthError && err.status === 401,
  );

  // Valid login succeeds and token resolves user
  const loggedIn = await auth.login({
    email: 'AMAN@example.com',
    password: 'StrongPassword123',
    rememberDevice: false,
  });
  assert.equal(loggedIn.user.id, reg.user.id);
  assert.equal(loggedIn.ttlSeconds, 24 * 3600);

  const fetched = await auth.getUserFromToken(loggedIn.token);
  assert.equal(fetched.email, 'aman@example.com');
  assert.equal(await auth.getUserFromToken(`${loggedIn.token}tampered`), null);

  const cookies = parseCookies(`foo=bar; wto_session=${encodeURIComponent(loggedIn.token)}`);
  assert.equal(cookies.wto_session, loggedIn.token);

  // Demo login & credential login work out of the box with unlimited access
  const demo = await auth.loginDemo();
  assert.equal(demo.user.email, DEMO_ACCOUNT.email);
  assert.equal(demo.user.unlimitedCredits, true);
  assert.equal(demo.user.isDemo, true);

  const demoByPass = await auth.login({
    email: DEMO_ACCOUNT.email,
    password: DEMO_ACCOUNT.password,
  });
  assert.equal(demoByPass.user.id, demo.user.id);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
