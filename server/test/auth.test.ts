import { describe, it, expect } from 'vitest';
import bcrypt from 'bcryptjs';
import { SignJWT } from 'jose';
import { loadConfig } from '../src/config.js';
import { createApp } from '../src/app.js';
import { parseUsers, verifyUser } from '../src/auth/users.js';
import { createLoginLimiter } from '../src/auth/rateLimit.js';
import type { DataSource } from '../src/sources/types.js';

const hash = bcrypt.hashSync('s3creta', 4);
const SECRET = 'test-secret-0123456789-0123456789-abcd';
const mkApp = () =>
  createApp({
    config: { ...loadConfig({}), users: `admin:${hash},otro:${hash}`, jwtSecret: SECRET },
    source: {} as DataSource,
  });

const login = (app: ReturnType<typeof mkApp>, user: string, password: string, ip = '1.1.1.1') =>
  app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify({ user, password }),
  });
const cookieOf = (res: Response) => (res.headers.get('set-cookie') ?? '').split(';')[0];

describe('users', () => {
  it('parses user:hash pairs, tolerating spaces and hashes containing $', () => {
    const m = parseUsers(` admin:${hash} , b:${hash}`);
    expect([...m.keys()]).toEqual(['admin', 'b']);
    expect(m.get('admin')).toBe(hash);
  });
  it('verifies password', async () => {
    const m = parseUsers(`admin:${hash}`);
    expect(await verifyUser(m, 'admin', 's3creta')).toBe(true);
    expect(await verifyUser(m, 'admin', 'nope')).toBe(false);
    expect(await verifyUser(m, 'ghost', 's3creta')).toBe(false);
  });
});

describe('login limiter', () => {
  it('blocks after 5 failures within window and recovers after it', () => {
    let t = 0;
    const l = createLoginLimiter({ max: 5, windowMs: 900_000, now: () => t });
    for (let i = 0; i < 5; i++) expect(l.hit('ip')).toBe(false);
    expect(l.hit('ip')).toBe(true);
    t = 900_001;
    expect(l.hit('ip')).toBe(false);
  });
});

describe('auth routes', () => {
  it('login ok sets httpOnly lax cookie and /me returns user', async () => {
    const app = mkApp();
    const res = await login(app, 'admin', 's3creta');
    expect(res.status).toBe(200);
    const sc = res.headers.get('set-cookie')!;
    expect(sc).toMatch(/^session=/);
    expect(sc).toMatch(/HttpOnly/i);
    expect(sc).toMatch(/SameSite=Lax/i);
    const me = await app.request('/api/auth/me', { headers: { cookie: cookieOf(res) } });
    expect(await me.json()).toEqual({ user: 'admin' });
  });
  it('wrong password -> 401 with spanish message', async () => {
    const res = await login(mkApp(), 'admin', 'mal');
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Credenciales inválidas' });
  });
  it('6th failed attempt from same ip -> 429', async () => {
    const app = mkApp();
    for (let i = 0; i < 5; i++) expect((await login(app, 'admin', 'mal')).status).toBe(401);
    expect((await login(app, 'admin', 's3creta')).status).toBe(429);
    expect((await login(app, 'admin', 's3creta', '2.2.2.2')).status).toBe(200);
  });
  it('protected route without cookie -> 401', async () => {
    expect((await mkApp().request('/api/auth/me')).status).toBe(401);
  });
  it('tampered cookie -> 401', async () => {
    const app = mkApp();
    const c = cookieOf(await login(app, 'admin', 's3creta'));
    const res = await app.request('/api/auth/me', { headers: { cookie: c.slice(0, -3) + 'abc' } });
    expect(res.status).toBe(401);
  });
  it('expired token -> 401', async () => {
    const token = await new SignJWT({ sub: 'admin' })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt(1000).setExpirationTime(2000)
      .sign(new TextEncoder().encode(SECRET));
    const res = await mkApp().request('/api/auth/me', { headers: { cookie: `session=${token}` } });
    expect(res.status).toBe(401);
  });
  it('logout clears the cookie', async () => {
    const res = await mkApp().request('/api/auth/logout', { method: 'POST' });
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toMatch(/session=;.*Max-Age=0/i);
  });
});

describe('review fixes: client ip', () => {
  it('uses the rightmost x-forwarded-for hop (added by the proxy), not the spoofable leftmost', async () => {
    const app = mkApp();
    for (let i = 0; i < 5; i++) await login(app, 'admin', 'mal', '1.1.1.1');
    expect((await login(app, 'admin', 's3creta', `9.9.9.${7}, 1.1.1.1`)).status).toBe(429);
  });
  it('limiter forgets expired IPs so spoofed IPs cannot grow memory forever', () => {
    let t = 0;
    const l = createLoginLimiter({ max: 5, windowMs: 1000, now: () => t });
    for (let i = 0; i < 50; i++) l.hit(`ip${i}`);
    t = 5000;
    l.hit('fresh');
    expect(l.size()).toBe(1);
  });
});
