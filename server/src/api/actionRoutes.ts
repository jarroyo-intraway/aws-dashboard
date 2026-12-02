import { Hono } from 'hono';
import type { DataSource, InventorySource, Slice, ForecastPoint } from '../sources/types.js';
import { ranges, iso } from '../domain/dates.js';
import { findWaste, buildCleanupScript, buildClaudePrompt, type WasteFinding } from '../domain/waste.js';
import { linearForecast, serviceRisers, savingsOpportunities } from '../domain/forecast.js';
import { UNTAGGED } from '../domain/environments.js';
import { settle } from './settle.js';

interface Deps { source: DataSource; inventory: InventorySource; now: () => Date; region: string }

const r2 = (n: number) => Math.round(n * 100) / 100;
const monthStart = (y: number, m: number) => iso(new Date(Date.UTC(y, m, 1)));

/** Reúne inventario + ociosos y aplica las reglas de desperdicio; las fuentes que fallan se listan en warnings. */
export async function collectWaste({ source, inventory, now, region }: Deps) {
  const parts = {
    eips: { label: 'IPs elásticas', p: settle(inventory.eips()) },
    volumes: { label: 'Volúmenes EBS', p: settle(inventory.volumes()) },
    instances: { label: 'Instancias EC2', p: settle(inventory.instances()) },
    snapshots: { label: 'Snapshots', p: settle(inventory.snapshots()) },
    loadBalancers: { label: 'Load balancers', p: settle(inventory.loadBalancers()) },
    idle: { label: 'Compute Optimizer', p: settle(source.idle()) },
  };
  const warnings: string[] = [];
  const get = async <K extends keyof typeof parts>(k: K) => {
    const s = await parts[k].p;
    if (s.error) warnings.push(parts[k].label);
    return (s.data ?? []) as NonNullable<Awaited<(typeof parts)[K]['p']>['data']>;
  };
  const input = {
    eips: await get('eips'),
    volumes: await get('volumes'),
    instances: await get('instances'),
    snapshots: await get('snapshots'),
    loadBalancers: await get('loadBalancers'),
    idle: await get('idle'),
  };
  const findings: WasteFinding[] = findWaste(input, now(), region);
  return { findings, warnings, volumes: input.volumes, allFailed: warnings.length === Object.keys(parts).length };
}

export function actionRoutes(deps: Deps) {
  const { source, now } = deps;
  const r = new Hono();

  r.get('/cleanup', async (c) => {
    const t = now();
    const { findings, warnings, allFailed } = await collectWaste(deps);
    const totalMonthly = r2(findings.reduce((s, f) => s + f.monthlyCost, 0));
    return c.json({
      findings: allFailed ? { error: 'No se pudo leer el inventario de AWS' } : { data: findings },
      totalMonthly,
      script: buildCleanupScript(findings, t, deps.region),
      prompt: buildClaudePrompt(findings, t, deps.region),
      warnings,
    });
  });

  r.get('/insights', async (c) => {
    const today = now();
    const y = today.getUTCFullYear();
    const m = today.getUTCMonth();
    const rg = ranges(today);
    const historyRange = { start: monthStart(y, m - 12), end: monthStart(y, m) };
    const forecastRange = { start: rg.mtd.end, end: monthStart(y, m + 4) };

    const [history, mtd, awsForecast, services, rightsizing, sp, envPrev, waste] = await Promise.all([
      settle(source.monthly(historyRange)),
      settle(source.monthly(rg.mtd)),
      settle(source.forecast(forecastRange)),
      settle(source.groupBy({ start: monthStart(y, m - 3), end: monthStart(y, m) }, { type: 'DIMENSION', key: 'SERVICE' })),
      settle(source.rightsizing()),
      settle(source.savingsPlans(rg.prevMonth)),
      settle(source.environmentCosts(rg.prevMonth, 'MONTHLY')),
      collectWaste(deps),
    ]);

    const mtdAmount = mtd.data?.at(-1)?.amount ?? 0;
    const current = monthStart(y, m);
    const forecast = await settle(
      (async () => {
        if (awsForecast.data?.length) {
          // AWS pronostica desde mañana: el mes en curso suma lo ya gastado.
          const months: ForecastPoint[] = awsForecast.data.map((p) =>
            p.date === current ? { date: p.date, mean: r2(p.mean + mtdAmount), low: r2(p.low + mtdAmount), high: r2(p.high + mtdAmount) } : p,
          );
          if (months[0]?.date !== current) months.unshift({ date: current, mean: mtdAmount, low: mtdAmount, high: mtdAmount });
          return { source: 'aws' as const, months: months.slice(0, 4) };
        }
        if (!history.data?.length) throw new Error('Sin historial para proyectar');
        return { source: 'propia' as const, months: linearForecast(history.data.slice(-6), 4) };
      })(),
    );

    const envGroups: Slice[] = envPrev.data?.[0]?.groups ?? [];
    const envTotal = envGroups.reduce((s, g) => s + g.amount, 0);
    const untagged = envGroups.find((g) => g.key === UNTAGGED)?.amount ?? 0;
    const gp2GiB = waste.volumes.filter((v) => v.type === 'gp2' && v.state === 'in-use').reduce((s, v) => s + v.sizeGiB, 0);

    const opportunities = await settle(
      Promise.resolve(
        savingsOpportunities({
          wasteMonthly: waste.findings.reduce((s, f) => s + f.monthlyCost, 0),
          wasteCount: waste.findings.length,
          gp2GiB,
          rightsizingMonthly: rightsizing.data?.monthlySavings ?? 0,
          spCoveragePct: sp.data?.coveragePct ?? 100,
          onDemandEligibleMonthly: sp.data?.onDemandCost ?? 0,
          untaggedMonthly: untagged,
          untaggedPct: envTotal > 0 ? (untagged / envTotal) * 100 : 0,
        }),
      ),
    );

    return c.json({
      forecast,
      history,
      risers: services.error ? services : { data: serviceRisers(services.data ?? [], { minAmount: 20 }).slice(0, 10) },
      opportunities,
      mtd: mtdAmount,
    });
  });

  return r;
}
