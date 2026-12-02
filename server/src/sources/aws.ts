import {
  CostExplorerClient,
  GetCostAndUsageCommand,
  GetSavingsPlansUtilizationCommand,
  GetSavingsPlansCoverageCommand,
  GetRightsizingRecommendationCommand,
  GetCostForecastCommand,
  type GetCostAndUsageCommandInput,
  type ResultByTime,
} from '@aws-sdk/client-cost-explorer';
import {
  ComputeOptimizerClient,
  GetEC2InstanceRecommendationsCommand,
  GetEBSVolumeRecommendationsCommand,
  GetIdleRecommendationsCommand,
} from '@aws-sdk/client-compute-optimizer';
import type { Cache } from '../cache/cache.js';
import { BudgetExceededError, type Budget } from '../cache/budget.js';
import { resolveEnvironment, UNTAGGED } from '../domain/environments.js';
import type { DataSource, DateRange, Granularity, GroupKey, GroupedPoint, Point, Slice, Ec2Item, EbsItem, IdleItem } from './types.js';

const HOUR = 3_600_000;
/** 12 h: coincide con la actualización automática por defecto y reduce llamadas facturables. */
export const CE_TTL = 12 * HOUR;
export const CO_TTL = 12 * HOUR;
const METRIC = 'UnblendedCost';

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const round2 = (n: number) => Math.round(n * 100) / 100;
const idFromArn = (arn = '') => arn.split('/').pop() || arn;
const stripTag = (k = '') => {
  const i = k.indexOf('$');
  const v = i >= 0 ? k.slice(i + 1) : k;
  return v || UNTAGGED;
};
const sortDesc = (s: Slice[]) => s.sort((a, b) => b.amount - a.amount);

function mergeSlices(entries: Array<[string, number]>): Slice[] {
  const m = new Map<string, number>();
  for (const [k, v] of entries) m.set(k, (m.get(k) ?? 0) + v);
  return sortDesc([...m].map(([key, amount]) => ({ key, amount: round2(amount) })));
}

export interface AwsSourceDeps {
  ce: Pick<CostExplorerClient, 'send'>;
  co: Pick<ComputeOptimizerClient, 'send'>;
  cache: Cache;
  budget: Budget;
}

export function createAwsSource({ ce, co, cache, budget }: AwsSourceDeps): DataSource {
  const cached = <T>(key: string, ttl: number, loader: () => Promise<T>) =>
    cache.get(key, ttl, loader, { staleOnError: () => true }).then((r) => r.value);

  // Cada llamada a Cost Explorer cuesta US$0,01: pasa por el presupuesto diario.
  const ceSend = async <T>(cmd: object): Promise<T> => {
    if (!budget.take()) throw new BudgetExceededError();
    return (await (ce.send as (c: object) => Promise<unknown>)(cmd)) as T;
  };

  async function costAndUsage(input: GetCostAndUsageCommandInput): Promise<ResultByTime[]> {
    const out: ResultByTime[] = [];
    let token: string | undefined;
    do {
      const res = await ceSend<{ ResultsByTime?: ResultByTime[]; NextPageToken?: string }>(
        new GetCostAndUsageCommand({ ...input, NextPageToken: token }),
      );
      // Con paginación, el mismo periodo puede venir repartido en varias páginas.
      for (const r of res.ResultsByTime ?? []) {
        const prev = out.find((o) => o.TimePeriod?.Start === r.TimePeriod?.Start);
        if (prev) prev.Groups = [...(prev.Groups ?? []), ...(r.Groups ?? [])];
        else out.push({ ...r, Groups: r.Groups ? [...r.Groups] : r.Groups });
      }
      token = res.NextPageToken;
    } while (token);
    return out;
  }

  const totals = (range: DateRange, g: Granularity) =>
    cached(`total:${g}:${range.start}:${range.end}`, CE_TTL, async (): Promise<Point[]> =>
      (await costAndUsage({ TimePeriod: { Start: range.start, End: range.end }, Granularity: g, Metrics: [METRIC] })).map((r) => ({
        date: r.TimePeriod?.Start ?? '',
        amount: round2(num(r.Total?.[METRIC]?.Amount)),
      })),
    );

  async function paginateCo<T>(fetch: (nextToken?: string) => Promise<{ items?: T[]; nextToken?: string }>): Promise<T[]> {
    const out: T[] = [];
    let token: string | undefined;
    do {
      const r = await fetch(token);
      out.push(...(r.items ?? []));
      token = r.nextToken;
    } while (token);
    return out;
  }

  return {
    demo: false,
    monthly: (r) => totals(r, 'MONTHLY'),
    daily: (r) => totals(r, 'DAILY'),

    groupBy: (range, by: GroupKey, g: Granularity = 'MONTHLY') =>
      cached(`group:${by.type}:${by.key}:${g}:${range.start}:${range.end}`, CE_TTL, async (): Promise<GroupedPoint[]> => {
        const res = await costAndUsage({
          TimePeriod: { Start: range.start, End: range.end },
          Granularity: g,
          Metrics: [METRIC],
          GroupBy: [{ Type: by.type, Key: by.key }],
        });
        return res.map((r) => ({
          date: r.TimePeriod?.Start ?? '',
          groups: mergeSlices(
            (r.Groups ?? []).map((gr) => [
              by.type === 'TAG' ? stripTag(gr.Keys?.[0]) : gr.Keys?.[0] || 'Otros',
              num(gr.Metrics?.[METRIC]?.Amount),
            ]),
          ),
        }));
      }),

    environmentCosts: (range, g) =>
      cached(`env:${g}:${range.start}:${range.end}`, CE_TTL, async (): Promise<GroupedPoint[]> => {
        const res = await costAndUsage({
          TimePeriod: { Start: range.start, End: range.end },
          Granularity: g,
          Metrics: [METRIC],
          GroupBy: [{ Type: 'TAG', Key: 'Environment' }, { Type: 'TAG', Key: 'environment' }],
        });
        const raw = (k = '') => k.slice(k.indexOf('$') + 1);
        return res.map((r) => ({
          date: r.TimePeriod?.Start ?? '',
          groups: mergeSlices(
            (r.Groups ?? []).map((gr) => [resolveEnvironment(raw(gr.Keys?.[0]), raw(gr.Keys?.[1])), num(gr.Metrics?.[METRIC]?.Amount)]),
          ),
        }));
      }),

    environmentServices: (range) =>
      cached(`envsvc:${range.start}:${range.end}`, CE_TTL, async () => {
        // CE admite 2 GroupBy: Environment×SERVICE, más environment×SERVICE solo donde Environment no existe.
        const base = { TimePeriod: { Start: range.start, End: range.end }, Granularity: 'MONTHLY' as const, Metrics: [METRIC] };
        const upper = await costAndUsage({ ...base, GroupBy: [{ Type: 'TAG', Key: 'Environment' }, { Type: 'DIMENSION', Key: 'SERVICE' }] });
        const lower = await costAndUsage({
          ...base,
          GroupBy: [{ Type: 'TAG', Key: 'environment' }, { Type: 'DIMENSION', Key: 'SERVICE' }],
          Filter: { Tags: { Key: 'Environment', MatchOptions: ['ABSENT'] } },
        });
        const raw = (k = '') => k.slice(k.indexOf('$') + 1);
        const acc = new Map<string, Array<[string, number]>>();
        const add = (env: string, svc: string, amount: number) => {
          if (!acc.has(env)) acc.set(env, []);
          acc.get(env)!.push([svc, amount]);
        };
        for (const r of upper) for (const g of r.Groups ?? []) {
          const v = raw(g.Keys?.[0]);
          if (v.trim()) add(resolveEnvironment(v, ''), g.Keys?.[1] || 'Otros', num(g.Metrics?.[METRIC]?.Amount));
        }
        for (const r of lower) for (const g of r.Groups ?? []) {
          add(resolveEnvironment('', raw(g.Keys?.[0])), g.Keys?.[1] || 'Otros', num(g.Metrics?.[METRIC]?.Amount));
        }
        return Object.fromEntries([...acc].map(([env, entries]) => [env, mergeSlices(entries)]));
      }),

    savingsPlans: (range) =>
      cached(`sp:${range.start}:${range.end}`, CE_TTL, async () => {
        const tp = { Start: range.start, End: range.end };
        const [u, c] = await Promise.all([
          ceSend<any>(new GetSavingsPlansUtilizationCommand({ TimePeriod: tp })),
          ceSend<any>(new GetSavingsPlansCoverageCommand({ TimePeriod: tp })),
        ]);
        return {
          utilizationPct: num(u.Total?.Utilization?.UtilizationPercentage),
          netSavings: round2(num(u.Total?.Savings?.NetSavings)),
          coveragePct: round2(num(c.SavingsPlansCoverages?.[0]?.Coverage?.CoveragePercentage)),
          onDemandCost: round2(num(c.SavingsPlansCoverages?.[0]?.Coverage?.OnDemandCost)),
        };
      }),

    forecast: (range) =>
      cached(`forecast:${range.start}:${range.end}`, CE_TTL, async () => {
        const r = await ceSend<any>(
          new GetCostForecastCommand({ TimePeriod: { Start: range.start, End: range.end }, Metric: 'UNBLENDED_COST', Granularity: 'MONTHLY', PredictionIntervalLevel: 80 }),
        );
        return (r.ForecastResultsByTime ?? []).map((f: any) => ({
          date: `${String(f.TimePeriod?.Start ?? '').slice(0, 7)}-01`,
          mean: round2(num(f.MeanValue)),
          low: round2(num(f.PredictionIntervalLowerBound)),
          high: round2(num(f.PredictionIntervalUpperBound)),
        }));
      }),

    rightsizing: () =>
      cached('rightsizing', CE_TTL, async () => {
        const r = await ceSend<any>(new GetRightsizingRecommendationCommand({ Service: 'AmazonEC2' }));
        return {
          count: num(r.Summary?.TotalRecommendationCount),
          monthlySavings: round2(num(r.Summary?.EstimatedTotalMonthlySavingsAmount)),
        };
      }),

    ec2: () =>
      cached('co:ec2', CO_TTL, async (): Promise<Ec2Item[]> => {
        const recs = await paginateCo(async (nextToken) => {
          const r = await co.send(new GetEC2InstanceRecommendationsCommand({ nextToken }));
          return { items: r.instanceRecommendations, nextToken: r.nextToken };
        });
        return recs.map((r) => {
          const metric = (n: string) => r.utilizationMetrics?.find((m) => m.name === n && String(m.statistic).toUpperCase() === 'MAXIMUM')?.value;
          const best = [...(r.recommendationOptions ?? [])].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))[0];
          const id = idFromArn(r.instanceArn);
          const item: Ec2Item = { id, name: r.instanceName || id, type: r.currentInstanceType ?? '', state: r.instanceState, finding: r.finding ?? 'Unknown' };
          const cpu = metric('CPU');
          const mem = metric('MEMORY');
          if (cpu !== undefined) item.cpuMax = round2(cpu);
          if (mem !== undefined) item.memMax = round2(mem);
          if (best?.instanceType) item.recommendedType = best.instanceType;
          const sav = best?.savingsOpportunity?.estimatedMonthlySavings?.value;
          if (sav !== undefined) item.monthlySavings = round2(sav);
          return item;
        });
      }),

    ebs: () =>
      cached('co:ebs', CO_TTL, async (): Promise<EbsItem[]> => {
        const recs = await paginateCo(async (nextToken) => {
          const r = await co.send(new GetEBSVolumeRecommendationsCommand({ nextToken }));
          return { items: r.volumeRecommendations, nextToken: r.nextToken };
        });
        return recs.map((r) => {
          const best = [...(r.volumeRecommendationOptions ?? [])].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))[0];
          const item: EbsItem = {
            id: idFromArn(r.volumeArn),
            type: r.currentConfiguration?.volumeType ?? '',
            sizeGiB: r.currentConfiguration?.volumeSize ?? 0,
            finding: r.finding ?? 'Unknown',
          };
          const sav = best?.savingsOpportunity?.estimatedMonthlySavings?.value;
          if (sav !== undefined) item.monthlySavings = round2(sav);
          return item;
        });
      }),

    idle: () =>
      cached('co:idle', CO_TTL, async (): Promise<IdleItem[]> => {
        const recs = await paginateCo(async (nextToken) => {
          const r = await co.send(new GetIdleRecommendationsCommand({ nextToken }));
          return { items: r.idleRecommendations, nextToken: r.nextToken };
        });
        return recs
          .map((r) => ({
            id: r.resourceId ?? idFromArn(r.resourceArn),
            resourceType: r.resourceType ?? '',
            finding: r.finding ?? '',
            description: r.findingDescription ?? '',
            monthlySavings: round2(num(r.savingsOpportunity?.estimatedMonthlySavings?.value)),
          }))
          .sort((a, b) => b.monthlySavings - a.monthlySavings);
      }),
  };
}
