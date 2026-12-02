import { describe, it, expect } from 'vitest';
import { loadConfig } from '../src/config.js';
import { createApp } from '../src/app.js';
import type { DataSource } from '../src/sources/types.js';

describe('loadConfig', () => {
  it('defaults: port 3000, aws not configured', () => {
    const c = loadConfig({});
    expect(c.port).toBe(3000);
    expect(c.awsConfigured).toBe(false);
    expect(c.isProd).toBe(false);
  });
  it('aws configured when both keys present', () => {
    expect(loadConfig({ AWS_ACCESS_KEY_ID: 'a', AWS_SECRET_ACCESS_KEY: 'b' }).awsConfigured).toBe(true);
    expect(loadConfig({ AWS_ACCESS_KEY_ID: 'a' }).awsConfigured).toBe(false);
  });
  it('production requires JWT_SECRET', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/JWT_SECRET/);
    expect(loadConfig({ NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(32) }).isProd).toBe(true);
  });
});

describe('app', () => {
  it('GET /api/health returns ok', async () => {
    const app = createApp({ config: loadConfig({}), source: {} as DataSource });
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});
