import { describe, it, expect } from 'vitest';
import { shouldRefresh, REFRESH_OPTIONS, DEFAULT_REFRESH_MS, readInterval } from '../src/lib/refresh';
import { formatDateTime } from '../src/lib/format';

const H = 3_600_000;
describe('refresh timer', () => {
  it('default is 12 hours and options include off, 1h, 6h, 12h', () => {
    expect(DEFAULT_REFRESH_MS).toBe(12 * H);
    expect(REFRESH_OPTIONS.map((o) => o.ms)).toEqual([0, H, 6 * H, 12 * H]);
  });
  it('refreshes only when enabled, data exists and the interval elapsed', () => {
    expect(shouldRefresh({ intervalMs: 12 * H, fetchedAt: 0, now: 12 * H })).toBe(true);
    expect(shouldRefresh({ intervalMs: 12 * H, fetchedAt: 0, now: 12 * H - 1 })).toBe(false);
    expect(shouldRefresh({ intervalMs: 0, fetchedAt: 0, now: 99 * H })).toBe(false);
    expect(shouldRefresh({ intervalMs: H, fetchedAt: null, now: 99 * H })).toBe(false);
  });
  it('does not retry before the server allows it', () => {
    expect(shouldRefresh({ intervalMs: H, fetchedAt: 0, now: 2 * H, canRefreshAt: 2 * H + 1 })).toBe(false);
  });
  it('readInterval accepts only known options and falls back to 12h', () => {
    expect(readInterval('3600000')).toBe(H);
    expect(readInterval('0')).toBe(0);
    expect(readInterval('123')).toBe(12 * H);
    expect(readInterval(null)).toBe(12 * H);
  });
});

describe('formatDateTime', () => {
  it('formats date and time in es-AR (24h)', () => {
    const s = formatDateTime(Date.UTC(2026, 11, 2, 17, 5), 'UTC');
    expect(s).toBe('2 dic 2026, 17:05');
  });
});
