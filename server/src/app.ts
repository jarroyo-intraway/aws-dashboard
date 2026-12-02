import { Hono } from 'hono';
import type { Config } from './config.js';
import type { DataSource, InventorySource } from './sources/types.js';
import { actionRoutes } from './api/actionRoutes.js';
import { chatRoutes } from './ai/chatRoutes.js';
import { createDemoInventory } from './sources/demoInventory.js';
import { authRoutes } from './auth/routes.js';
import { createCache, type Cache } from './cache/cache.js';
import { createBudget, type Budget } from './cache/budget.js';
import { requireAuth } from './auth/session.js';
import { apiRoutes } from './api/routes.js';
import { DAILY_CE_LIMIT } from './sources/factory.js';

export interface AppDeps {
  config: Config;
  source: DataSource;
  inventory?: InventorySource;
  cache?: Cache;
  budget?: Budget;
  now?: () => Date;
  fetch?: typeof fetch;
}

export function createApp(deps: AppDeps): Hono {
  const app = new Hono();
  // CSP: sin imágenes ni conexiones a otros orígenes (evita filtrar datos vía markdown del chat).
  app.use('*', async (c, next) => {
    await next();
    c.header(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; connect-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    );
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'same-origin');
  });
  app.get('/api/health', (c) => c.json({ ok: true }));
  app.route('/api/auth', authRoutes(deps.config));
  const api = new Hono();
  api.use('*', requireAuth(deps.config.jwtSecret));
  api.route(
    '/',
    apiRoutes({
      source: deps.source,
      cache: deps.cache ?? createCache(),
      budget: deps.budget ?? createBudget({ limit: DAILY_CE_LIMIT }),
      now: deps.now ?? (() => new Date()),
    }),
  );
  api.route('/', actionRoutes({ source: deps.source, inventory: deps.inventory ?? createDemoInventory(), now: deps.now ?? (() => new Date()), region: deps.config.region }));
  // El chat arma su contexto consultando las mismas rutas internas (misma caché, misma sesión).
  const internal = (cookie: string) => async (path: string) => {
    const res = await api.request(path, { headers: { cookie } });
    if (!res.ok) throw new Error(`${path} ${res.status}`);
    return res.json();
  };
  api.route('/', chatRoutes({ llm: deps.config.llm, fetch: deps.fetch, internal, now: deps.now ?? (() => new Date()) }));
  app.route('/api', api);
  return app;
}
