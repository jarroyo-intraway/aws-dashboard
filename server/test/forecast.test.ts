import { describe, it, expect } from 'vitest';
import { linearForecast, serviceRisers, savingsOpportunities } from '../src/domain/forecast.js';

describe('linearForecast', () => {
  it('extends a perfect line and the band collapses to the mean', () => {
    const hist = [100, 110, 120, 130, 140, 150].map((amount, i) => ({ date: `2026-0${i + 1}-01`, amount }));
    const f = linearForecast(hist, 3);
    expect(f.map((p) => p.date)).toEqual(['2026-07-01', '2026-08-01', '2026-09-01']);
    expect(f.map((p) => p.mean)).toEqual([160, 170, 180]);
    expect(f[0].low).toBe(160);
    expect(f[0].high).toBe(160);
  });
  it('noisy data yields low < mean < high and never negative', () => {
    const hist = [100, 30, 120, 20, 140, 10].map((amount, i) => ({ date: `2026-0${i + 1}-01`, amount }));
    const f = linearForecast(hist, 2);
    expect(f[0].low).toBeLessThan(f[0].mean);
    expect(f[0].high).toBeGreaterThan(f[0].mean);
    expect(f.every((p) => p.low >= 0 && p.mean >= 0)).toBe(true);
  });
  it('fewer than 2 points -> flat forecast from the last value or empty', () => {
    expect(linearForecast([], 2)).toEqual([]);
    expect(linearForecast([{ date: '2026-11-01', amount: 50 }], 1)).toEqual([{ date: '2026-12-01', mean: 50, low: 50, high: 50 }]);
  });
  it('december rolls into next year', () => {
    const f = linearForecast([{ date: '2026-11-01', amount: 1 }, { date: '2026-12-01', amount: 1 }], 1);
    expect(f[0].date).toBe('2027-01-01');
  });
});

describe('serviceRisers', () => {
  it('compares last vs first month, ignores tiny services, sorts by absolute increase', () => {
    const series = [
      { date: '2026-09-01', groups: [{ key: 'EC2', amount: 100 }, { key: 'S3', amount: 50 }, { key: 'Tiny', amount: 0.1 }] },
      { date: '2026-10-01', groups: [{ key: 'EC2', amount: 120 }, { key: 'S3', amount: 40 }] },
      { date: '2026-11-01', groups: [{ key: 'EC2', amount: 160 }, { key: 'S3', amount: 30 }, { key: 'New', amount: 25 }, { key: 'Tiny', amount: 3 }] },
    ];
    const r = serviceRisers(series, { minAmount: 5 });
    expect(r[0]).toEqual({ service: 'EC2', first: 100, last: 160, delta: 60, deltaPct: 60 });
    expect(r.find((x) => x.service === 'New')).toEqual({ service: 'New', first: 0, last: 25, delta: 25, deltaPct: null });
    expect(r.at(-1)?.service).toBe('S3');
    expect(r.find((x) => x.service === 'Tiny')).toBeUndefined();
  });
  it('empty -> []', () => expect(serviceRisers([], { minAmount: 5 })).toEqual([]));
});

describe('savingsOpportunities', () => {
  it('builds ranked opportunities and skips zero ones', () => {
    const ops = savingsOpportunities({
      wasteMonthly: 120,
      wasteCount: 9,
      gp2GiB: 500,
      rightsizingMonthly: 45,
      spCoveragePct: 80,
      onDemandEligibleMonthly: 330,
      untaggedMonthly: 1000,
      untaggedPct: 36,
    });
    expect(ops.map((o) => o.id)).toEqual(['waste', 'savingsPlans', 'rightsizing', 'gp3', 'tagging']);
    expect(ops.find((o) => o.id === 'gp3')!.monthly).toBe(10);
    expect(ops.find((o) => o.id === 'savingsPlans')!.monthly).toBeCloseTo(66, 0);
    expect(ops.find((o) => o.id === 'tagging')!.monthly).toBe(0);
    expect(ops.find((o) => o.id === 'tagging')!.detail).toContain('US$1.000,00 al mes (36 %)');
    expect(ops.find((o) => o.id === 'savingsPlans')!.detail).toContain('El 20 % del cómputo');
    const none = savingsOpportunities({ wasteMonthly: 0, wasteCount: 0, gp2GiB: 0, rightsizingMonthly: 0, spCoveragePct: 100, onDemandEligibleMonthly: 0, untaggedMonthly: 0, untaggedPct: 0 });
    expect(none).toEqual([]);
  });
});
