import { describe, it, expect, vi } from 'vitest';
import { createCache } from '../src/cache/cache.js';
import { createBudget } from '../src/cache/budget.js';

describe('cache', () => {
  it('dedupes concurrent loads for the same key', async () => {
    const c = createCache({ now: () => 0 });
    const loader = vi.fn(async () => 1);
    const [a, b] = await Promise.all([c.get('k', 1000, loader), c.get('k', 1000, loader)]);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(a.value).toBe(1);
    expect(b.value).toBe(1);
  });
  it('hits within ttl and reloads after', async () => {
    let t = 0;
    const c = createCache({ now: () => t });
    const loader = vi.fn(async () => t);
    await c.get('k', 1000, loader);
    t = 999;
    expect((await c.get('k', 1000, loader)).value).toBe(0);
    t = 1001;
    expect((await c.get('k', 1000, loader)).value).toBe(1001);
    expect(loader).toHaveBeenCalledTimes(2);
  });
  it('does not cache errors', async () => {
    const c = createCache({ now: () => 0 });
    const loader = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(2);
    await expect(c.get('k', 1000, loader)).rejects.toThrow('boom');
    expect((await c.get('k', 1000, loader)).value).toBe(2);
  });
  it('force reloads even within ttl', async () => {
    const c = createCache({ now: () => 0 });
    const loader = vi.fn(async () => 1);
    await c.get('k', 1000, loader);
    await c.get('k', 1000, loader, { force: true });
    expect(loader).toHaveBeenCalledTimes(2);
  });
  it('invalidateAll makes next get reload, tracks forced time and oldest fetch', async () => {
    let t = 5;
    const c = createCache({ now: () => t });
    const loader = vi.fn(async () => 1);
    await c.get('a', 1000, loader);
    t = 10;
    await c.get('b', 1000, loader);
    expect(c.oldestFetchedAt()).toBe(5);
    c.markForced();
    expect(c.lastForcedAt()).toBe(10);
    c.invalidateAll();
    await c.get('a', 1000, loader);
    expect(loader).toHaveBeenCalledTimes(3);
  });
  it('stale fallback: serves stale value when loader throws a fallback-eligible error', async () => {
    let t = 0;
    const c = createCache({ now: () => t });
    await c.get('k', 10, async () => 'old');
    t = 100;
    const r = await c.get('k', 10, async () => { throw new Error('x'); }, { staleOnError: () => true });
    expect(r.value).toBe('old');
    expect(r.fetchedAt).toBe(0);
  });
});

describe('review fixes: cache freshness and eviction', () => {
  it('oldestFetchedAt ignores expired and invalidated entries', async () => {
    let t = 0;
    const c = createCache({ now: () => t });
    await c.get('old', 100, async () => 1);
    t = 50;
    await c.get('new', 1000, async () => 2);
    t = 150; // 'old' ya venció
    expect(c.oldestFetchedAt()).toBe(50);
    c.invalidateAll();
    expect(c.oldestFetchedAt()).toBeNull();
  });
  it('evicts entries older than twice their ttl', async () => {
    let t = 0;
    const c = createCache({ now: () => t });
    await c.get('a', 100, async () => 1);
    t = 250;
    await c.get('b', 100, async () => 2);
    expect(c.size()).toBe(1);
  });
});

describe('budget', () => {
  it('allows 300 per UTC day then refuses, resets next day', () => {
    let t = Date.UTC(2026, 11, 2, 10);
    const b = createBudget({ limit: 300, now: () => t });
    for (let i = 0; i < 300; i++) expect(b.take()).toBe(true);
    expect(b.take()).toBe(false);
    expect(b.exceeded()).toBe(true);
    expect(b.used()).toBe(300);
    t = Date.UTC(2026, 11, 3, 0, 0, 1);
    expect(b.take()).toBe(true);
    expect(b.used()).toBe(1);
  });
});
