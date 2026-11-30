import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { REPO_ROOT } from '../config/env.js';

const DEFAULT_AUTH_DIR = path.join(REPO_ROOT, 'server', 'data', 'auth');

export const RegisterSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
  targetVertical: z.string().trim().max(60).optional().default('Cafe & Dining'),
  rememberDevice: z.boolean().optional().default(true),
});

export const LoginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
  rememberDevice: z.boolean().optional().default(true),
});

export class AuthError extends Error {
  constructor(message, status = 400, code = 'AUTH_ERROR') {
    super(message);
    this.name = 'AuthError';
    this.status = status;
    this.code = code;
  }
}

function base64UrlEncode(input) {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(str) {
  return Buffer.from(str, 'base64url').toString('utf8');
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  const [salt, hashHex] = String(stored || '').split(':');
  if (!salt || !hashHex) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hashHex, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

export const DEMO_ACCOUNT = {
  name: 'Demo Analyst',
  email: 'demo@wheretoopen.ai',
  password: 'DemoUser@2026',
  targetVertical: 'Cafe & Dining',
};

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    targetVertical: user.targetVertical || 'Cafe & Dining',
    creditsRemaining: null,
    unlimitedCredits: true,
    isDemo: Boolean(user.isDemo),
    createdAt: user.createdAt,
  };
}

export function parseCookies(cookieHeader = '') {
  const out = {};
  for (const part of String(cookieHeader || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

export function createAuthService({ authDir = DEFAULT_AUTH_DIR, secret = process.env.AUTH_SECRET } = {}) {
  const usersPath = path.join(authDir, 'users.json');
  const secretPath = path.join(authDir, 'secret.key');
  let cachedSecret = secret || null;

  function ensureDir() {
    fs.mkdirSync(authDir, { recursive: true });
  }

  function getSecret() {
    if (cachedSecret) return cachedSecret;
    ensureDir();
    if (fs.existsSync(secretPath)) {
      cachedSecret = fs.readFileSync(secretPath, 'utf8').trim();
      if (cachedSecret) return cachedSecret;
    }
    cachedSecret = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretPath, cachedSecret, 'utf8');
    return cachedSecret;
  }

  async function readUsers() {
    try {
      const raw = await fsp.readFile(usersPath, 'utf8');
      const list = JSON.parse(raw);
      return Array.isArray(list) ? list : [];
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
  }

  async function ensureDemoUser(users) {
    const existing = users.find((u) => u.email.toLowerCase() === DEMO_ACCOUNT.email);
    if (existing) return existing;
    const demoUser = {
      id: 'demo-analyst-001',
      name: DEMO_ACCOUNT.name,
      email: DEMO_ACCOUNT.email,
      passwordHash: hashPassword(DEMO_ACCOUNT.password),
      targetVertical: DEMO_ACCOUNT.targetVertical,
      creditsRemaining: null,
      isDemo: true,
      createdAt: new Date().toISOString(),
    };
    users.push(demoUser);
    await writeUsers(users);
    return demoUser;
  }

  async function writeUsers(users) {
    ensureDir();
    const tmp = `${usersPath}.${process.pid}.${crypto.randomUUID()}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(users, null, 2), 'utf8');
    await fsp.rename(tmp, usersPath);
  }

  function signToken(user, ttlSeconds) {
    const payload = {
      sub: user.id,
      email: user.email,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    };
    const body = base64UrlEncode(JSON.stringify(payload));
    const sig = crypto
      .createHmac('sha256', getSecret())
      .update(body)
      .digest('base64url');
    return `${body}.${sig}`;
  }

  function verifyToken(token) {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [body, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', getSecret())
      .update(body)
      .digest('base64url');

    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    try {
      const payload = JSON.parse(base64UrlDecode(body));
      if (!payload?.sub || !payload?.exp) return null;
      if (payload.exp < Math.floor(Date.now() / 1000)) return null;
      return payload;
    } catch {
      return null;
    }
  }

  async function register(input) {
    const parsed = RegisterSchema.safeParse(input);
    if (!parsed.success) {
      throw new AuthError(parsed.error.issues[0]?.message || 'Invalid registration data', 400, 'VALIDATION_ERROR');
    }
    const { name, email, password, targetVertical, rememberDevice } = parsed.data;
    const normalizedEmail = email.toLowerCase();

    const users = await readUsers();
    if (users.some((u) => u.email.toLowerCase() === normalizedEmail)) {
      throw new AuthError('An account with this email already exists', 409, 'EMAIL_EXISTS');
    }

    const user = {
      id: crypto.randomUUID(),
      name,
      email: normalizedEmail,
      passwordHash: hashPassword(password),
      targetVertical,
      creditsRemaining: null,
      createdAt: new Date().toISOString(),
    };
    users.push(user);
    await writeUsers(users);

    const ttlSeconds = rememberDevice ? 30 * 24 * 3600 : 24 * 3600;
    const token = signToken(user, ttlSeconds);
    return { user: publicUser(user), token, ttlSeconds };
  }

  async function login(input) {
    const parsed = LoginSchema.safeParse(input);
    if (!parsed.success) {
      throw new AuthError(parsed.error.issues[0]?.message || 'Invalid login credentials', 400, 'VALIDATION_ERROR');
    }
    const { email, password, rememberDevice } = parsed.data;
    const normalizedEmail = email.toLowerCase();

    const users = await readUsers();
    await ensureDemoUser(users);
    const user = users.find((u) => u.email.toLowerCase() === normalizedEmail);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      throw new AuthError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    const ttlSeconds = rememberDevice ? 30 * 24 * 3600 : 24 * 3600;
    const token = signToken(user, ttlSeconds);
    return { user: publicUser(user), token, ttlSeconds };
  }

  async function loginDemo({ rememberDevice = true } = {}) {
    const users = await readUsers();
    const demoUser = await ensureDemoUser(users);
    const ttlSeconds = rememberDevice ? 30 * 24 * 3600 : 24 * 3600;
    const token = signToken(demoUser, ttlSeconds);
    return { user: publicUser(demoUser), token, ttlSeconds };
  }

  async function getUserFromToken(token) {
    const payload = verifyToken(token);
    if (!payload) return null;
    const users = await readUsers();
    await ensureDemoUser(users);
    const user = users.find((u) => u.id === payload.sub);
    return user ? publicUser(user) : null;
  }

  return {
    register,
    login,
    loginDemo,
    verifyToken,
    getUserFromToken,
  };
}

export const defaultAuthService = createAuthService();
