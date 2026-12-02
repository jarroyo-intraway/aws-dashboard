import { describe, it, expect, vi } from 'vitest';
import { createAwsSource } from '../src/sources/aws.js';
import { createDemoSource } from '../src/sources/demo.js';
import { createCache } from '../src/cache/cache.js';
import { createBudget, BudgetExceededError } from '../src/cache/budget.js';

type Handler = (input: any) => any;
const client = (handlers: Record<string, Handler>) => ({
  send: vi.fn(async (cmd: any) => {
    const h = handlers[cmd.constructor.name];
    if (!h) throw new Error(`unexpected ${cmd.constructor.name}`);
    return h(cmd.input);
  }),
});
const mk = (ce: Record<string, Handler> = {}, co: Record<string, Handler> = {}, limit = 300) => {
  const ceC = client(ce);
  const coC = client(co);
  const src = createAwsSource({ ce: ceC as any, co: coC as any, cache: createCache(), budget: createBudget({ limit }) });
  return { src, ceC, coC };
};
const R = { start: '2026-11-01', end: '2026-12-01' };
const amt = (n: string | undefined) => ({ UnblendedCost: n === undefined ? undefined : { Amount: n, Unit: 'USD' } });

describe('aws source: cost explorer', () => {
  it('monthly maps totals and treats missing amount as 0', async () => {
    const { src } = mk({
      GetCostAndUsageCommand: () => ({
        ResultsByTime: [
          { TimePeriod: { Start: '2026-10-01' }, Total: amt('10.5') },
          { TimePeriod: { Start: '2026-11-01' }, Total: amt(undefined) },
        ],
      }),
    });
    expect(await src.monthly(R)).toEqual([{ date: '2026-10-01', amount: 10.5 }, { date: '2026-11-01', amount: 0 }]);
  });
  it('empty ResultsByTime -> []', async () => {
    const { src } = mk({ GetCostAndUsageCommand: () => ({ ResultsByTime: [] }) });
    expect(await src.daily(R)).toEqual([]);
  });
  it('groupBy strips TAG prefix, paginates and sorts desc', async () => {
    const { src, ceC } = mk({
      GetCostAndUsageCommand: (input: any) =>
        input.NextPageToken
          ? { ResultsByTime: [{ TimePeriod: { Start: '2026-11-01' }, Groups: [{ Keys: ['Project$b'], Metrics: amt('5') }] }] }
          : { NextPageToken: 't', ResultsByTime: [{ TimePeriod: { Start: '2026-11-01' }, Groups: [{ Keys: ['Project$a'], Metrics: amt('2') }, { Keys: ['Project$'], Metrics: amt('1') }] }] },
    });
    const r = await src.groupBy(R, { type: 'TAG', key: 'Project' });
    expect(ceC.send).toHaveBeenCalledTimes(2);
    expect(r).toEqual([{ date: '2026-11-01', groups: [{ key: 'b', amount: 5 }, { key: 'a', amount: 2 }, { key: 'Sin etiqueta', amount: 1 }] }]);
  });
  it('environmentCosts merges Environment/environment and normalizes', async () => {
    const { src, ceC } = mk({
      GetCostAndUsageCommand: () => ({
        ResultsByTime: [{
          TimePeriod: { Start: '2026-11-01' },
          Groups: [
            { Keys: ['Environment$dev', 'environment$'], Metrics: amt('10') },
            { Keys: ['Environment$', 'environment$qa'], Metrics: amt('20') },
            { Keys: ['Environment$QA', 'environment$qa'], Metrics: amt('5') },
            { Keys: ['Environment$DEV', 'environment$'], Metrics: amt('1') },
            { Keys: ['Environment$', 'environment$'], Metrics: amt('3') },
          ],
        }],
      }),
    });
    const r = await src.environmentCosts(R, 'MONTHLY');
    expect(ceC.send.mock.calls[0][0].input.GroupBy).toEqual([{ Type: 'TAG', Key: 'Environment' }, { Type: 'TAG', Key: 'environment' }]);
    expect(r[0].groups).toEqual([{ key: 'QA', amount: 25 }, { key: 'Desarrollo', amount: 11 }, { key: 'Sin etiqueta', amount: 3 }]);
  });
  it('budget exhausted -> BudgetExceededError without calling AWS', async () => {
    const { src, ceC } = mk({ GetCostAndUsageCommand: () => ({ ResultsByTime: [] }) }, {}, 0);
    await expect(src.monthly(R)).rejects.toBeInstanceOf(BudgetExceededError);
    expect(ceC.send).not.toHaveBeenCalled();
  });
  it('savingsPlans combines utilization and coverage', async () => {
    const { src } = mk({
      GetSavingsPlansUtilizationCommand: () => ({ Total: { Utilization: { UtilizationPercentage: '100' }, Savings: { NetSavings: '414.58' } } }),
      GetSavingsPlansCoverageCommand: () => ({ SavingsPlansCoverages: [{ Coverage: { CoveragePercentage: '80.9', OnDemandCost: '328.84' } }] }),
    });
    expect(await src.savingsPlans(R)).toEqual({ utilizationPct: 100, netSavings: 414.58, coveragePct: 80.9, onDemandCost: 328.84 });
  });
});

describe('aws source: compute optimizer', () => {
  it('ec2 maps cpu/mem max, state, recommended type and savings', async () => {
    const { src } = mk({}, {
      GetEC2InstanceRecommendationsCommand: () => ({
        instanceRecommendations: [{
          instanceArn: 'arn:aws:ec2:us-east-1:1:instance/i-1', currentInstanceType: 'm6i.large', finding: 'OVER_PROVISIONED', instanceState: 'running',
          utilizationMetrics: [{ name: 'CPU', statistic: 'MAXIMUM', value: 12.5 }, { name: 'MEMORY', statistic: 'MAXIMUM', value: 5.4 }],
          recommendationOptions: [{ instanceType: 't3.medium', rank: 1, savingsOpportunity: { estimatedMonthlySavings: { value: 30.2 } } }],
        }],
      }),
    });
    expect(await src.ec2()).toEqual([{ id: 'i-1', name: 'i-1', type: 'm6i.large', state: 'running', finding: 'OVER_PROVISIONED', cpuMax: 12.5, memMax: 5.4, recommendedType: 't3.medium', monthlySavings: 30.2 }]);
  });
  it('ebs maps configuration', async () => {
    const { src } = mk({}, {
      GetEBSVolumeRecommendationsCommand: () => ({
        volumeRecommendations: [{ volumeArn: 'arn:aws:ec2:us-east-1:1:volume/vol-1', currentConfiguration: { volumeType: 'gp2', volumeSize: 5 }, finding: 'NotOptimized',
          volumeRecommendationOptions: [{ rank: 1, savingsOpportunity: { estimatedMonthlySavings: { value: 0.1 } } }] }],
      }),
    });
    expect(await src.ebs()).toEqual([{ id: 'vol-1', type: 'gp2', sizeGiB: 5, finding: 'NotOptimized', monthlySavings: 0.1 }]);
  });
  it('idle maps savings and sorts by savings desc', async () => {
    const { src } = mk({}, {
      GetIdleRecommendationsCommand: () => ({
        idleRecommendations: [
          { resourceId: 'a', resourceType: 'EBSVolume', finding: 'Unattached', findingDescription: 'x', savingsOpportunity: { estimatedMonthlySavings: { value: 1 } } },
          { resourceId: 'b', resourceType: 'DynamoDBTable', finding: 'Idle', findingDescription: 'y', savingsOpportunity: { estimatedMonthlySavings: { value: 4 } } },
        ],
      }),
    });
    expect((await src.idle()).map((i) => [i.id, i.monthlySavings])).toEqual([['b', 4], ['a', 1]]);
  });
});

describe('demo source', () => {
  it('returns non-empty data of the right shape', async () => {
    const d = createDemoSource();
    expect(d.demo).toBe(true);
    const r = { start: '2025-12-01', end: '2026-12-03' };
    expect((await d.monthly(r)).length).toBe(13);
    expect((await d.daily({ start: '2026-11-02', end: '2026-12-03' })).length).toBe(31);
    expect((await d.environmentCosts(R, 'MONTHLY'))[0].groups.length).toBeGreaterThan(2);
    expect((await d.groupBy(R, { type: 'DIMENSION', key: 'SERVICE' }))[0].groups[0].amount).toBeGreaterThan(0);
    expect((await d.ec2()).length).toBe(5);
    expect((await d.ebs()).length).toBeGreaterThan(10);
    expect((await d.idle()).length).toBeGreaterThan(5);
    expect((await d.savingsPlans(R)).utilizationPct).toBeGreaterThan(0);
  });
});

describe('aws source: environmentServices', () => {
  it('merges Environment x SERVICE with environment x SERVICE (only where Environment absent)', async () => {
    const { src, ceC } = mk({
      GetCostAndUsageCommand: (input: any) =>
        input.GroupBy[0].Key === 'Environment'
          ? { ResultsByTime: [{ TimePeriod: { Start: '2026-11-01' }, Groups: [
              { Keys: ['Environment$dev', 'EC2'], Metrics: amt('10') },
              { Keys: ['Environment$', 'EC2'], Metrics: amt('99') },
            ] }] }
          : { ResultsByTime: [{ TimePeriod: { Start: '2026-11-01' }, Groups: [
              { Keys: ['environment$qa', 'S3'], Metrics: amt('4') },
              { Keys: ['environment$DEV', 'EC2'], Metrics: amt('1') },
              { Keys: ['environment$', 'ELB'], Metrics: amt('7') },
            ] }] },
    });
    const r = await src.environmentServices(R);
    const second = ceC.send.mock.calls[1][0].input;
    expect(second.Filter).toEqual({ Tags: { Key: 'Environment', MatchOptions: ['ABSENT'] } });
    expect(r).toEqual({
      Desarrollo: [{ key: 'EC2', amount: 11 }],
      QA: [{ key: 'S3', amount: 4 }],
      'Sin etiqueta': [{ key: 'ELB', amount: 7 }],
    });
  });
});

describe('aws source: forecast', () => {
  it('maps GetCostForecast monthly results with 80% interval', async () => {
    const { src, ceC } = mk({
      GetCostForecastCommand: () => ({
        ForecastResultsByTime: [
          { TimePeriod: { Start: '2026-12-03' }, MeanValue: '2700.5', PredictionIntervalLowerBound: '2500', PredictionIntervalUpperBound: '2900' },
          { TimePeriod: { Start: '2027-01-01' }, MeanValue: '2800', PredictionIntervalLowerBound: '2400', PredictionIntervalUpperBound: '3200' },
        ],
      }),
    });
    const f = await src.forecast({ start: '2026-12-03', end: '2027-02-01' });
    expect(ceC.send.mock.calls[0][0].input).toMatchObject({ Metric: 'UNBLENDED_COST', Granularity: 'MONTHLY', PredictionIntervalLevel: 80 });
    expect(f).toEqual([
      { date: '2026-12-01', mean: 2700.5, low: 2500, high: 2900 },
      { date: '2027-01-01', mean: 2800, low: 2400, high: 3200 },
    ]);
  });
});
