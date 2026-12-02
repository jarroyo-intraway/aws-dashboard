import { describe, it, expect } from 'vitest';
import bcrypt from 'bcryptjs';
import { loadConfig } from '../src/config.js';
import { createApp } from '../src/app.js';
import { createDemoSource } from '../src/sources/demo.js';
import { createCache } from '../src/cache/cache.js';
import { createBudget } from '../src/cache/budget.js';
import type { DataSource } from '../src/sources/types.js';

const hash = bcrypt.hashSync('pw', 4);
const NOW = new Date('2026-12-10T12:00:00Z');

async function setup(source: DataSource = createDemoSource(), nowMs = { t: NOW.getTime() }) {
  const cache = createCache({ now: () => nowMs.t });
  const app = createApp({
    config: { ...loadConfig({}), users: `admin:${hash}` },
    source, cache, budget: createBudget({ limit: 300 }),
    now: () => new Date(nowMs.t),
  });
  const res = await app.request('/api/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user: 'admin', password: 'pw' }),
  });
  const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0];
  const get = (p: string, init: RequestInit = {}) => app.request(p, { ...init, headers: { cookie } });
  return { app, get, nowMs };
}

describe('api', () => {
  it('requires auth', async () => {
    const { app } = await setup();
    expect((await app.request('/api/overview')).status).toBe(401);
  });

  it('overview returns all sections with data', async () => {
    const { get } = await setup();
    const body = await (await get('/api/overview')).json();
    for (const k of ['kpis', 'monthly', 'daily', 'topServices', 'envMtd']) expect(body[k].data, k).toBeDefined();
    expect(body.envMtd.data.map((s: { key: string }) => s.key)).toContain('QA');
    expect(body.monthly.data).toHaveLength(13);
    expect(body.daily.data).toHaveLength(31);
    expect(body.kpis.data.projected).toBeGreaterThan(body.kpis.data.mtd);
    expect(body.topServices.data.length).toBeLessThanOrEqual(8);
  });

  it('deltaPct is null when previous month is 0', async () => {
    const demo = createDemoSource();
    const src: DataSource = { ...demo, monthly: async () => [{ date: '2026-11-01', amount: 0 }, { date: '2026-12-01', amount: 50 }] };
    const body = await (await (await setup(src)).get('/api/overview')).json();
    expect(body.kpis.data.prevMonth).toBe(0);
    expect(body.kpis.data.deltaPct).toBeNull();
  });

  it('one failing source does not break the rest', async () => {
    const demo = createDemoSource();
    const src: DataSource = { ...demo, ec2: async () => { throw new Error('AccessDenied'); }, idle: async () => { throw new Error('x'); } };
    const { get } = await setup(src);
    const inv = await (await get('/api/inventory')).json();
    expect(inv.ec2.error).toBeTruthy();
    expect(inv.ec2.data).toBeUndefined();
    expect(inv.ebs.data.length).toBeGreaterThan(0);
    const ov = await (await get('/api/overview')).json();
    expect(ov.kpis.data.idleSavings).toBeNull();
    expect(ov.monthly.data).toBeDefined();
  });

  it('environments returns trend, rankings and services per env for a month', async () => {
    const { get } = await setup();
    const body = await (await get('/api/environments?month=2026-11')).json();
    expect(body.month).toBe('2026-11');
    expect(body.trend.data).toHaveLength(13);
    expect(body.byProject.data[0].amount).toBeGreaterThan(0);
    expect(body.byOwner.data.length).toBeGreaterThan(0);
    expect(Object.keys(body.servicesByEnv.data)).toContain('QA');
  });

  it('environments defaults to previous month and rejects bad month', async () => {
    const { get } = await setup();
    expect((await (await get('/api/environments')).json()).month).toBe('2026-11');
    expect((await get('/api/environments?month=2026-13')).status).toBe(400);
  });

  it('optimization returns idle, sp, rightsizing and tagging', async () => {
    const body = await (await (await setup()).get('/api/optimization')).json();
    expect(body.idle.data.length).toBeGreaterThan(0);
    expect(body.savingsPlans.data.utilizationPct).toBe(100);
    expect(body.rightsizing.data.count).toBe(2);
    const t = body.tagging.data;
    expect(t.untaggedPct).toBeCloseTo((t.untagged / t.total) * 100, 5);
  });

  it('explorer validates dimension and range', async () => {
    const { get } = await setup();
    expect((await get('/api/explorer?by=TAG:Secret&start=2026-10-01&end=2026-12-01')).status).toBe(400);
    expect((await get('/api/explorer?by=SERVICE&start=2026-12-01&end=2026-12-01')).status).toBe(400);
    expect((await get('/api/explorer?by=SERVICE&start=2025-01-01&end=2026-12-01')).status).toBe(400);
    expect((await get('/api/explorer?by=BOGUS&start=2026-10-01&end=2026-12-01')).status).toBe(400);
    const ok = await (await get('/api/explorer?by=TAG:Project&start=2026-10-01&end=2026-12-01&granularity=MONTHLY')).json();
    expect(ok.series).toHaveLength(2);
    expect(ok.totals[0].amount).toBeGreaterThanOrEqual(ok.totals[1].amount);
  });

  it('rejects ranges older than Cost Explorer retention (13 months)', async () => {
    const { get } = await setup();
    expect((await get('/api/explorer?by=SERVICE&start=2025-10-01&end=2025-12-01')).status).toBe(400);
    expect((await get('/api/environments?month=2025-10')).status).toBe(400);
    expect((await get('/api/environments?month=2025-11')).status).toBe(200);
  });

  it('refresh is throttled to once per 10 minutes', async () => {
    const { get, nowMs } = await setup();
    expect((await get('/api/refresh', { method: 'POST' })).status).toBe(202);
    const second = await get('/api/refresh', { method: 'POST' });
    expect(second.status).toBe(429);
    expect((await second.json()).retryAt).toBe(nowMs.t + 600_000);
    nowMs.t += 600_001;
    expect((await get('/api/refresh', { method: 'POST' })).status).toBe(202);
  });

  it('meta reports demo flag and budget', async () => {
    const { get } = await setup();
    await get('/api/overview');
    const m = await (await get('/api/meta')).json();
    expect(m).toMatchObject({ demo: true, budgetUsed: 0, budgetLimit: 300, budgetExceeded: false });
    expect(m).toHaveProperty('fetchedAt');
    expect(m).toHaveProperty('canRefreshAt');
  });
});
