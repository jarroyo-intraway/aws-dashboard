import { Hono } from 'hono';
import { setCookie, deleteCookie } from 'hono/cookie';
import type { Config } from '../config.js';
import { parseUsers, verifyUser } from './users.js';
import { createLoginLimiter, type LoginLimiter } from './rateLimit.js';
import { signSession, requireAuth, SESSION_COOKIE, SESSION_TTL_SECONDS, type AuthEnv } from './session.js';

/**
 * IP del cliente: el último salto de X-Forwarded-For es el que agrega el proxy de Railway;
 * los anteriores los controla el cliente y no sirven para limitar intentos.
 */
export function clientIp(header: string | undefined): string {
  return header?.split(',').at(-1)?.trim() || 'unknown';
}

export function authRoutes(config: Config, limiter: LoginLimiter = createLoginLimiter({ max: 5, windowMs: 15 * 60_000 })) {
  const users = parseUsers(config.users);
  const r = new Hono<AuthEnv>();

  r.post('/login', async (c) => {
    const ip = clientIp(c.req.header('x-forwarded-for'));
    if (limiter.blocked(ip)) return c.json({ error: 'Demasiados intentos, espera unos minutos' }, 429);
    const body = await c.req.json().catch(() => ({}));
    const user = typeof body.user === 'string' ? body.user.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!(await verifyUser(users, user, password))) {
      limiter.hit(ip);
      return c.json({ error: 'Credenciales inválidas' }, 401);
    }
    limiter.reset(ip);
    setCookie(c, SESSION_COOKIE, await signSession(user, config.jwtSecret), {
      httpOnly: true,
      secure: config.isProd,
      sameSite: 'Lax',
      path: '/',
      maxAge: SESSION_TTL_SECONDS,
    });
    return c.json({ user });
  });

  r.post('/logout', (c) => {
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.json({ ok: true });
  });

  r.get('/me', requireAuth(config.jwtSecret), (c) => c.json({ user: c.get('user') }));
  return r;
}
