import { Area, Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { TrendingDown, TrendingUp } from 'lucide-react';
import clsx from 'clsx';
import { useApi } from '../lib/query';
import { formatPct, formatUSD, monthLabel, shortService } from '../lib/format';
import type { InsightsResponse, Opportunity } from '../lib/types';
import { ErrorState, PageHeader, Panel, SectionView, Skeleton, Stat } from '../components/ui';

const axis = { stroke: 'var(--muted)', fontSize: 12, tickLine: false, axisLine: false } as const;
const EFFORT: Record<Opportunity['effort'], string> = { baja: 'Esfuerzo bajo', media: 'Esfuerzo medio', alta: 'Esfuerzo alto' };

interface Row { date: string; real?: number; mean?: number; band?: [number, number] }

function ForecastTooltip({ active, payload, label }: { active?: boolean; payload?: { payload: Row }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  return (
    <div className="rounded-xl border border-line bg-surface px-3 py-2.5 text-sm shadow-xl shadow-black/20">
      <p className="mb-1 font-medium">{monthLabel(String(label), { long: true })}</p>
      {r.real !== undefined && <p>Real: <span className="num">{formatUSD(r.real)}</span></p>}
      {r.mean !== undefined && (
        <p>
          Pronóstico: <span className="num">{formatUSD(r.mean)}</span>
          {r.band && <span className="text-muted"> ({formatUSD(r.band[0], { compact: true })} – {formatUSD(r.band[1], { compact: true })})</span>}
        </p>
      )}
    </div>
  );
}

export default function Management() {
  const q = useApi<InsightsResponse>('/api/insights');
  const d = q.data;
  if (q.isError) return <ErrorState message="No se pudo cargar la vista de gerencia" />;

  const fc = d?.forecast.data;
  const history = d?.history.data ?? [];
  const rows: Row[] = [
    ...history.map((p) => ({ date: p.date, real: p.amount })),
    ...(fc?.months ?? []).map((p, i) => ({ date: p.date, mean: p.mean, band: [p.low, p.high] as [number, number], real: i === 0 ? d?.mtd : undefined })),
  ];
  // Une la línea del pronóstico con el último mes real.
  if (history.length && fc?.months.length) rows[history.length - 1].mean = history.at(-1)!.amount;

  const current = fc?.months[0];
  const next3 = (fc?.months ?? []).slice(1).reduce((s, p) => s + p.mean, 0);
  const opps = d?.opportunities.data ?? [];
  const savings = opps.reduce((s, o) => s + o.monthly, 0);
  const lastMonth = history.at(-1)?.amount ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader title="Gerencia">Hacia dónde va el gasto y cuánto se puede ahorrar, en una página.</PageHeader>

      {q.isLoading ? (
        <Skeleton className="h-28" />
      ) : (
        current && (
          <p className="max-w-[60ch] font-display text-2xl font-semibold leading-snug tracking-tight sm:text-3xl">
            {monthLabel(current.date, { long: true }).replace(/^./, (c) => c.toUpperCase())} cerraría en <span className="text-accent">{formatUSD(current.mean)}</span>
            {lastMonth > 0 && <> ({formatPct(((current.mean - lastMonth) / lastMonth) * 100, { signed: true })} vs. el mes anterior)</>}. Hay{' '}
            <span className="text-ok">{formatUSD(savings)}/mes</span> de ahorro identificado
            {current.mean > 0 && <>, el {formatPct((savings / current.mean) * 100)} del gasto</>}.
          </p>
        )
      )}

      <Panel>
        {fc ? (
          <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
            <Stat label="Cierre estimado del mes" value={formatUSD(current?.mean ?? 0)} sub={current ? `Entre ${formatUSD(current.low, { compact: true })} y ${formatUSD(current.high, { compact: true })}` : undefined} />
            <Stat label="Próximos 3 meses" value={formatUSD(next3)} sub={fc.source === 'aws' ? 'Pronóstico de AWS, confianza 80 %' : 'Tendencia de los últimos 6 meses'} />
            <Stat label="Ahorro identificado" value={`${formatUSD(savings)}/mes`} tone="ok" />
            <Stat label="Ahorro en un año" value={formatUSD(savings * 12)} tone="ok" sub="Si se aplica todo el plan" />
          </div>
        ) : (
          <Skeleton className="h-20" />
        )}
      </Panel>

      <Panel title="Gasto real y pronóstico" hint="Barras: meses cerrados. Línea ámbar y franja: pronóstico con su rango probable.">
        <SectionView section={d?.forecast} loading={q.isLoading}>
          {() => (
            <ResponsiveContainer width="100%" height={320}>
              <ComposedChart data={rows} margin={{ left: 0, right: 8, top: 8 }}>
                <CartesianGrid vertical={false} stroke="var(--line)" />
                <XAxis dataKey="date" tickFormatter={(v) => monthLabel(v).replace(' 20', " '")} {...axis} minTickGap={8} />
                <YAxis tickFormatter={(v) => formatUSD(v, { compact: true })} width={72} {...axis} />
                <Tooltip content={<ForecastTooltip />} cursor={{ fill: 'var(--surface-2)' }} />
                <Bar dataKey="real" fill="var(--env-dev)" fillOpacity={0.75} radius={[6, 6, 0, 0]} maxBarSize={40} />
                <Area dataKey="band" stroke="none" fill="var(--accent)" fillOpacity={0.15} isAnimationActive={false} />
                <Line dataKey="mean" stroke="var(--accent)" strokeWidth={2.5} strokeDasharray="6 4" dot={{ r: 3, fill: 'var(--accent)' }} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </SectionView>
      </Panel>

      <div className="grid gap-6 xl:grid-cols-[1.3fr_1fr]">
        <Panel title="Plan de ahorro" hint="Ordenado por impacto mensual">
          <SectionView section={d?.opportunities} loading={q.isLoading}>
            {(ops) => (
              <ol className="divide-y divide-line">
                {ops.map((o, i) => (
                  <li key={o.id} className="flex items-start gap-4 py-4">
                    <span className="num grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 font-semibold">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                        <p className="font-medium">{o.title}</p>
                        <p className="num font-semibold text-ok">{o.monthly > 0 ? `${formatUSD(o.monthly)}/mes` : 'Gobierno'}</p>
                      </div>
                      <p className="mt-0.5 text-sm text-muted">{o.detail}</p>
                      <p className="mt-1 text-xs text-muted">{EFFORT[o.effort]}{o.monthly > 0 && ` · ${formatUSD(o.monthly * 12)} al año`}</p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </SectionView>
        </Panel>

        <Panel title="Servicios que más cambiaron" hint="Último mes cerrado vs. tres meses antes">
          <SectionView section={d?.risers} loading={q.isLoading}>
            {(rs) => (
              <ul className="divide-y divide-line">
                {rs.map((r) => (
                  <li key={r.service} className="flex items-center justify-between gap-4 py-2.5 text-sm">
                    <span className="flex min-w-0 items-center gap-2">
                      {r.delta >= 0 ? <TrendingUp className="size-4 shrink-0 text-danger" aria-hidden /> : <TrendingDown className="size-4 shrink-0 text-ok" aria-hidden />}
                      <span className="truncate" title={r.service}>{shortService(r.service)}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className={clsx('num font-semibold', r.delta >= 0 ? 'text-danger' : 'text-ok')}>{r.delta >= 0 ? '+' : '−'}{formatUSD(Math.abs(r.delta))}</span>
                      <span className="ml-2 text-muted">{r.deltaPct === null ? 'nuevo' : formatPct(r.deltaPct, { signed: true })}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </SectionView>
        </Panel>
      </div>
    </div>
  );
}
