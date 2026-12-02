import { Hono } from 'hono';
import type { Config } from './config.js';
import type { DataSource } from './sources/types.js';
import { authRoutes } from './auth/routes.js';
import { createCache, type Cache } from './cache/cache.js';
import { createBudget, type Budget } from './cache/budget.js';

export interface AppDeps {
  config: Config;
  source: DataSource;
  cache?: Cache;
  budget?: Budget;
  now?: () => Date;
}

export function createApp(deps: AppDeps): Hono {
  const app = new Hono();
  app.get('/api/health', (c) => c.json({ ok: true }));
  app.route('/api/auth', authRoutes(deps.config));
  return app;
}
