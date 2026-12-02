import { Hono } from 'hono';
import type { DataSource, DateRange, Slice, GroupKey, Granularity } from '../sources/types.js';
import type { Cache } from '../cache/cache.js';
import type { Budget } from '../cache/budget.js';
import { ranges } from '../domain/dates.js';
import { projectMonthEnd } from '../domain/projection.js';
import { UNTAGGED } from '../domain/environments.js';
import { settle } from './settle.js';

export const REFRESH_INTERVAL_MS = 10 * 60_000;
export const EXPLORER_TAGS = ['Environment', 'environment', 'Project', 'Owner', 'Name'];
export const EXPLORER_DIMENSIONS = ['SERVICE', 'USAGE_TYPE', 'INSTANCE_TYPE', 'REGION'];
const MAX_EXPLORER_DAYS = 13 * 31;

interface Deps { source: DataSource; cache: Cache; budget: Budget; now: () => Date }

const sumGroups = (points: { groups: Slice[] }[]): Slice[] => {
  const m = new Map<string, number>();
  for (const p of points) for (const g of p.groups) m.set(g.key, (m.get(g.key) ?? 0) + g.amount);
  return [...m].map(([key, amount]) => ({ key, amount: Math.round(amount * 100) / 100 })).sort((a, b) => b.amount - a.amount);
};

/** Cost Explorer guarda ~13 meses: no se aceptan fechas anteriores (consumen presupuesto y fallan). */
const minDate = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 13, 1)).toISOString().slice(0, 10);

const isDate = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

function monthRange(month: string | undefined, now: Date): DateRange | null {
  if (month === undefined) return ranges(now).prevMonth;
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return null;
  const start = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
  const next = new Date(Date.UTC(Number(m[1]), Number(m[2]), 1));
  const tomorrow = ranges(now).mtd.end;
  if (start.toISOString().slice(0, 10) >= tomorrow || start.toISOString().slice(0, 10) < minDate(now)) return null;
  const end = next.toISOString().slice(0, 10);
  return { start: start.toISOString().slice(0, 10), end: end < tomorrow ? end : tomorrow };
}

function parseBy(by: string | undefined): GroupKey | null {
  if (!by) return null;
  if (by.startsWith('TAG:')) {
    const key = by.slice(4);
    return EXPLORER_TAGS.includes(key) ? { type: 'TAG', key } : null;
  }
  return EXPLORER_DIMENSIONS.includes(by) ? { type: 'DIMENSION', key: by } : null;
}

export function apiRoutes({ source, cache, budget, now }: Deps) {
  const r = new Hono();

  r.get('/meta', (c) =>
    c.json({
      demo: source.demo,
      fetchedAt: cache.oldestFetchedAt(),
      budgetUsed: budget.used(),
      budgetLimit: budget.limit,
      budgetExceeded: budget.exceeded(),
      canRefreshAt: cache.lastForcedAt() ? cache.lastForcedAt() + REFRESH_INTERVAL_MS : 0,
    }),
  );

  r.post('/refresh', (c) => {
    const t = now().getTime();
    const last = cache.lastForcedAt();
    if (last && t - last < REFRESH_INTERVAL_MS) return c.json({ retryAt: last + REFRESH_INTERVAL_MS }, 429);
    cache.invalidateAll();
    cache.markForced();
    return c.json({ ok: true }, 202);
  });

  r.get('/overview', async (c) => {
    const today = now();
    const rg = ranges(today);
    const monthlyP = source.monthly(rg.last12Months);
    const dailyP = source.daily(rg.last30Days);
    const [monthly, daily, services, sp, idle, envMtd] = await Promise.all([
      settle(monthlyP),
      settle(dailyP),
      settle(source.groupBy(rg.mtd, { type: 'DIMENSION', key: 'SERVICE' })),
      settle(source.savingsPlans(rg.prevMonth)),
      settle(source.idle()),
      settle(source.environmentCosts(rg.mtd, 'MONTHLY').then(sumGroups)),
    ]);
    const kpis = await settle(
      (async () => {
        const m = await monthlyP;
        const d = await dailyP;
        const mtd = m.at(-1)?.amount ?? 0;
        const prevMonth = m.at(-2)?.amount ?? 0;
        const { projected } = projectMonthEnd(d, today);
        return {
          mtd,
          prevMonth,
          projected: Math.max(projected, mtd),
          deltaPct: prevMonth > 0 ? ((Math.max(projected, mtd) - prevMonth) / prevMonth) * 100 : null,
          spSavings: sp.data?.netSavings ?? null,
          idleSavings: idle.data ? Math.round(idle.data.reduce((s, i) => s + i.monthlySavings, 0) * 100) / 100 : null,
        };
      })(),
    );
    return c.json({
      kpis,
      monthly,
      daily,
      topServices: services.error ? services : { data: sumGroups(services.data ?? []).slice(0, 8) },
      envMtd,
    });
  });

  r.get('/environments', async (c) => {
    const today = now();
    const range = monthRange(c.req.query('month'), today);
    if (!range) return c.json({ error: 'Mes inválido' }, 400);
    const [trend, byProject, byOwner, servicesByEnv] = await Promise.all([
      settle(source.environmentCosts(ranges(today).last12Months, 'MONTHLY')),
      settle(source.groupBy(range, { type: 'TAG', key: 'Project' }).then(sumGroups)),
      settle(source.groupBy(range, { type: 'TAG', key: 'Owner' }).then(sumGroups)),
      settle(source.environmentServices(range)),
    ]);
    return c.json({ month: range.start.slice(0, 7), trend, byProject, byOwner, servicesByEnv });
  });

  r.get('/inventory', async (c) => {
    const rg = ranges(now());
    const [ec2, ebs, instanceTypes] = await Promise.all([
      settle(source.ec2()),
      settle(source.ebs()),
      settle(source.groupBy(rg.prevMonth, { type: 'DIMENSION', key: 'INSTANCE_TYPE' }).then((p) => sumGroups(p).filter((s) => s.key && s.key !== 'Otros' && s.key !== 'NoInstanceType'))),
    ]);
    return c.json({ ec2, ebs, instanceTypes });
  });

  r.get('/optimization', async (c) => {
    const rg = ranges(now());
    const [idle, rightsizing, savingsPlans, tagging] = await Promise.all([
      settle(source.idle()),
      settle(source.rightsizing()),
      settle(source.savingsPlans(rg.prevMonth)),
      settle(
        source.environmentCosts(rg.prevMonth, 'MONTHLY').then((p) => {
          const groups = sumGroups(p);
          const total = groups.reduce((s, g) => s + g.amount, 0);
          const untagged = groups.find((g) => g.key === UNTAGGED)?.amount ?? 0;
          return { total, untagged, untaggedPct: total > 0 ? (untagged / total) * 100 : 0 };
        }),
      ),
    ]);
    return c.json({ idle, rightsizing, savingsPlans, tagging });
  });

  r.get('/explorer', async (c) => {
    const by = parseBy(c.req.query('by'));
    const start = c.req.query('start');
    const end = c.req.query('end');
    const g = (c.req.query('granularity') ?? 'MONTHLY') as Granularity;
    if (!by) return c.json({ error: 'Dimensión no permitida' }, 400);
    if (!isDate(start) || !isDate(end) || start >= end) return c.json({ error: 'Rango de fechas inválido' }, 400);
    if (start < minDate(now())) return c.json({ error: 'AWS solo conserva los últimos 13 meses de costos' }, 400);
    if ((Date.parse(end) - Date.parse(start)) / 86_400_000 > MAX_EXPLORER_DAYS) return c.json({ error: 'El rango máximo es de 13 meses' }, 400);
    if (g !== 'MONTHLY' && g !== 'DAILY') return c.json({ error: 'Granularidad inválida' }, 400);
    const series = await settle(source.groupBy({ start, end }, by, g));
    if (series.error) return c.json({ error: series.error }, 502);
    return c.json({ series: series.data, totals: sumGroups(series.data ?? []) });
  });

  return r;
}
