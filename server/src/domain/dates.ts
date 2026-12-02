import type { DateRange } from '../sources/types.js';

export const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
}

export function ranges(today: Date) {
  const y = today.getUTCFullYear();
  const m = today.getUTCMonth();
  const tomorrow = iso(utc(y, m, today.getUTCDate() + 1));
  const monthStart = iso(utc(y, m, 1));
  return {
    mtd: { start: monthStart, end: tomorrow } satisfies DateRange,
    prevMonth: { start: iso(utc(y, m - 1, 1)), end: monthStart } satisfies DateRange,
    last12Months: { start: iso(utc(y, m - 12, 1)), end: tomorrow } satisfies DateRange,
    last30Days: { start: iso(utc(y, m, today.getUTCDate() - 30)), end: tomorrow } satisfies DateRange,
  };
}
