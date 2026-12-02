import { describe, it, expect } from 'vitest';
import { normalizeEnvironment, resolveEnvironment } from '../src/domain/environments.js';
import { projectMonthEnd } from '../src/domain/projection.js';
import { ranges } from '../src/domain/dates.js';

describe('normalizeEnvironment', () => {
  it.each([
    ['dev', 'Desarrollo'], ['DEV', 'Desarrollo'], ['Development', 'Desarrollo'],
    ['QA', 'QA'], ['qa', 'QA'], ['iw-qa-0', 'QA'], ['iw-qa-12', 'QA'],
    ['Production', 'Producción'], ['prod', 'Producción'],
    ['', 'Sin etiqueta'], ['  ', 'Sin etiqueta'], ['Project1', 'Project1'],
  ])('%s -> %s', (raw, expected) => expect(normalizeEnvironment(raw)).toBe(expected));
});

describe('resolveEnvironment', () => {
  it('prefers Environment, falls back to environment', () => {
    expect(resolveEnvironment('', 'qa')).toBe('QA');
    expect(resolveEnvironment('dev', 'qa')).toBe('Desarrollo');
    expect(resolveEnvironment('', '')).toBe('Sin etiqueta');
  });
});

const days = (from: number, to: number, amount: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ date: `2026-12-${String(from + i).padStart(2, '0')}`, amount }));

describe('projectMonthEnd', () => {
  it('mtd + avg of last 7 complete days x remaining days (today included)', () => {
    const r = projectMonthEnd(days(1, 9, 100), new Date('2026-12-10T12:00:00Z'));
    expect(r).toEqual({ mtd: 900, projected: 3100, daysUsed: 7 });
  });
  it('uses fewer than 7 days early in the month', () => {
    const r = projectMonthEnd(days(1, 1, 50), new Date('2026-12-02T08:00:00Z'));
    expect(r).toEqual({ mtd: 50, projected: 1550, daysUsed: 1 });
  });
  it('first day of month with no data -> zeros, never NaN', () => {
    expect(projectMonthEnd([], new Date('2026-12-01T08:00:00Z'))).toEqual({ mtd: 0, projected: 0, daysUsed: 0 });
  });
  it('ignores today partial data; mtd only counts this month but the average window spans months', () => {
    const input = [{ date: '2026-11-30', amount: 40 }, ...days(1, 2, 10), { date: '2026-12-03', amount: 5 }];
    const r = projectMonthEnd(input, new Date('2026-12-03T10:00:00Z'));
    expect(r.mtd).toBe(20);
    expect(r.projected).toBe(20 + 20 * 29);
    expect(r.daysUsed).toBe(3);
  });
  it('day 1 of the month projects from the previous month last 7 days', () => {
    const nov = Array.from({ length: 10 }, (_, i) => ({ date: `2026-11-${21 + i}`, amount: 100 }));
    const r = projectMonthEnd(nov, new Date('2026-12-01T08:00:00Z'));
    expect(r).toEqual({ mtd: 0, projected: 3100, daysUsed: 7 });
  });
});

describe('ranges', () => {
  it('computes CE ranges with exclusive end', () => {
    const r = ranges(new Date('2026-12-10T12:00:00Z'));
    expect(r.mtd).toEqual({ start: '2026-12-01', end: '2026-12-11' });
    expect(r.prevMonth).toEqual({ start: '2026-11-01', end: '2026-12-01' });
    expect(r.last12Months).toEqual({ start: '2025-12-01', end: '2026-12-11' });
    expect(r.last30Days).toEqual({ start: '2026-11-10', end: '2026-12-11' });
  });
  it('first of month still gives start < end', () => {
    expect(ranges(new Date('2026-12-01T00:30:00Z')).mtd).toEqual({ start: '2026-12-01', end: '2026-12-02' });
  });
  it('january rolls back year for prevMonth', () => {
    expect(ranges(new Date('2027-01-05T00:00:00Z')).prevMonth).toEqual({ start: '2026-12-01', end: '2027-01-01' });
  });
});
