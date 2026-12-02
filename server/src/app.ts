import { Hono } from 'hono';
import type { Config } from './config.js';
import type { DataSource } from './sources/types.js';

export interface AppDeps {
  config: Config;
  source: DataSource;
  now?: () => Date;
}

export function createApp(deps: AppDeps): Hono {
  const app = new Hono();
  app.get('/api/health', (c) => c.json({ ok: true }));
  return app;
}
