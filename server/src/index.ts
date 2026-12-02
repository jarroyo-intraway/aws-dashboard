import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { readFileSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { loadConfig } from './config.js';
import { createApp } from './app.js';
import { createRuntime } from './sources/factory.js';

const config = loadConfig(process.env);
const { source, inventory, cache, budget } = createRuntime(config);
const app = createApp({ config, source, inventory, cache, budget });

if (existsSync(config.webDist)) {
  const root = relative(process.cwd(), config.webDist) || '.';
  const indexHtml = readFileSync(join(config.webDist, 'index.html'), 'utf8');
  app.use('/assets/*', serveStatic({ root }));
  app.use('*', serveStatic({ root }));
  app.get('*', (c) => (c.req.path.startsWith('/api/') ? c.notFound() : c.html(indexHtml)));
}

serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`AWS Dashboard escuchando en :${info.port} (${source.demo ? 'modo demo' : 'AWS'})`);
});
