import type { ForecastPoint, GroupedPoint, Money, Point } from '../sources/types.js';

export type { ForecastPoint };
export interface Riser { service: string; first: Money; last: Money; delta: Money; deltaPct: number | null }
export interface Opportunity { id: string; title: string; detail: string; monthly: Money; effort: 'baja' | 'media' | 'alta' }

const r2 = (n: number) => Math.round(n * 100) / 100;
const usd = (n: number) => `US$${n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (n: number) => `${n.toLocaleString('es-AR', { maximumFractionDigits: 1 })} %`;
const Z80 = 1.2816; // intervalo de confianza del 80 %, igual que el pronóstico de AWS

function addMonths(date: string, n: number): string {
  const d = new Date(`${date.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
}

/** Regresión lineal sobre meses completos: respaldo cuando el pronóstico de AWS no está disponible. */
export function linearForecast(history: Point[], months: number): ForecastPoint[] {
  if (history.length === 0) return [];
  const last = history.at(-1)!;
  if (history.length === 1) {
    return Array.from({ length: months }, (_, i) => ({ date: addMonths(last.date, i + 1), mean: last.amount, low: last.amount, high: last.amount }));
  }
  const n = history.length;
  const xs = history.map((_, i) => i);
  const ys = history.map((p) => p.amount);
  const mx = xs.reduce((s, x) => s + x, 0) / n;
  const my = ys.reduce((s, y) => s + y, 0) / n;
  const sxx = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  const slope = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / sxx;
  const intercept = my - slope * mx;
  const residual = Math.sqrt(xs.reduce((s, x, i) => s + (ys[i] - (intercept + slope * x)) ** 2, 0) / Math.max(1, n - 2));
  return Array.from({ length: months }, (_, i) => {
    const mean = Math.max(0, intercept + slope * (n + i));
    const spread = Z80 * residual;
    return { date: addMonths(last.date, i + 1), mean: r2(mean), low: r2(Math.max(0, mean - spread)), high: r2(mean + spread) };
  });
}

/** Servicios que más cambiaron entre el primer y el último mes de la serie. */
export function serviceRisers(series: GroupedPoint[], opts: { minAmount: number }): Riser[] {
  if (series.length < 2) return [];
  const amountOf = (p: GroupedPoint, k: string) => p.groups.find((g) => g.key === k)?.amount ?? 0;
  const first = series[0];
  const last = series.at(-1)!;
  const keys = new Set([...first.groups, ...last.groups].map((g) => g.key));
  return [...keys]
    .map((service) => {
      const a = amountOf(first, service);
      const b = amountOf(last, service);
      return { service, first: r2(a), last: r2(b), delta: r2(b - a), deltaPct: a > 0 ? r2(((b - a) / a) * 100) : null };
    })
    .filter((r) => Math.max(r.first, r.last) >= opts.minAmount)
    .sort((x, y) => y.delta - x.delta);
}

export interface OpportunityInput {
  wasteMonthly: Money;
  wasteCount: number;
  gp2GiB: number;
  rightsizingMonthly: Money;
  spCoveragePct: number;
  onDemandEligibleMonthly: Money;
  untaggedMonthly: Money;
  untaggedPct: number;
}

/** Plan de ahorro priorizado por impacto mensual; el etiquetado va al final (es gobierno, no ahorro directo). */
export function savingsOpportunities(i: OpportunityInput): Opportunity[] {
  const ops: Opportunity[] = [];
  if (i.wasteMonthly > 0)
    ops.push({ id: 'waste', title: 'Eliminar recursos sin uso', detail: `${i.wasteCount} recursos detectados en Limpieza: IPs sueltas, discos sin adjuntar, load balancers vacíos.`, monthly: r2(i.wasteMonthly), effort: 'baja' });
  // Un Compute Savings Plan a 1 año ahorra ~20 % sobre el gasto bajo demanda elegible que aún no cubre.
  if (i.onDemandEligibleMonthly > 0 && i.spCoveragePct < 95)
    ops.push({ id: 'savingsPlans', title: 'Ampliar el Savings Plan', detail: `El ${pct(100 - i.spCoveragePct)} del cómputo elegible se paga a precio bajo demanda.`, monthly: r2(i.onDemandEligibleMonthly * 0.2), effort: 'media' });
  if (i.rightsizingMonthly > 0)
    ops.push({ id: 'rightsizing', title: 'Ajustar el tamaño de instancias', detail: 'Instancias sobredimensionadas según Cost Explorer y Compute Optimizer.', monthly: r2(i.rightsizingMonthly), effort: 'media' });
  if (i.gp2GiB > 0)
    ops.push({ id: 'gp3', title: 'Migrar discos gp2 a gp3', detail: `${i.gp2GiB.toLocaleString('es-AR')} GiB en gp2: gp3 cuesta 20 % menos y rinde igual o mejor, sin detener nada.`, monthly: r2(i.gp2GiB * 0.02), effort: 'baja' });
  ops.sort((a, b) => b.monthly - a.monthly);
  if (i.untaggedPct > 10)
    ops.push({ id: 'tagging', title: 'Etiquetar recursos con su ambiente', detail: `${usd(i.untaggedMonthly)} al mes (${pct(i.untaggedPct)}) no tienen tag Environment: sin dueño claro nadie los optimiza.`, monthly: 0, effort: 'media' });
  return ops;
}
