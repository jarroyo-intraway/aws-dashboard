import { SignJWT, jwtVerify } from 'jose';
import { getCookie } from 'hono/cookie';
import type { MiddlewareHandler } from 'hono';

export const SESSION_COOKIE = 'session';
export const SESSION_TTL_SECONDS = 8 * 60 * 60;
const key = (secret: string) => new TextEncoder().encode(secret);

export async function signSession(user: string, secret: string): Promise<string> {
  return new SignJWT({ sub: user })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(key(secret));
}

export async function verifySession(token: string, secret: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, key(secret), { algorithms: ['HS256'] });
    return typeof payload.sub === 'string' ? payload.sub : null;
  } catch {
    return null;
  }
}

export type AuthEnv = { Variables: { user: string } };

export function requireAuth(secret: string): MiddlewareHandler<AuthEnv> {
  return async (c, next) => {
    const token = getCookie(c, SESSION_COOKIE);
    const user = token ? await verifySession(token, secret) : null;
    if (!user) return c.json({ error: 'No autenticado' }, 401);
    c.set('user', user);
    await next();
  };
}
