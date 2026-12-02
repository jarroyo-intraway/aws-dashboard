import { describe, it, expect } from 'vitest';
import { formatUSD, formatPct, relativeTime, monthLabel } from '../src/lib/format';

describe('format', () => {
  it('formatUSD uses es-AR separators', () => {
    expect(formatUSD(2807.88)).toBe('US$ 2.807,88');
    expect(formatUSD(0)).toBe('US$ 0,00');
  });
  it('formatUSD compact', () => {
    expect(formatUSD(2807.88, { compact: true })).toBe('US$ 2,8 K');
    expect(formatUSD(412.3, { compact: true })).toBe('US$ 412');
  });
  it('formatPct handles null and sign', () => {
    expect(formatPct(null)).toBe('—');
    expect(formatPct(12.345)).toBe('12,3 %');
    expect(formatPct(-4, { signed: true })).toBe('−4,0 %');
    expect(formatPct(4, { signed: true })).toBe('+4,0 %');
  });
  it('relativeTime in spanish', () => {
    const now = 1_000_000_000;
    expect(relativeTime(now - 5 * 60_000, now)).toBe('hace 5 min');
    expect(relativeTime(now - 10_000, now)).toBe('hace instantes');
    expect(relativeTime(now - 3 * 3_600_000, now)).toBe('hace 3 h');
  });
  it('monthLabel', () => {
    expect(monthLabel('2026-11-01')).toBe('nov 2026');
    expect(monthLabel('2026-11-01', { long: true })).toBe('noviembre de 2026');
  });
});
