import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis, Area, AreaChart } from 'recharts';
import { useApi } from '../lib/query';
import { dayLabel, formatPct, formatUSD, monthLabel, shortService } from '../lib/format';
import type { OverviewResponse, Point, Slice } from '../lib/types';
import { Panel, SectionView, Skeleton, Stat, ErrorState } from '../components/ui';
import { MonthStrata } from '../components/MonthStrata';
import { ChartTooltip } from '../components/ChartTooltip';

const axis = { stroke: 'var(--muted)', fontSize: 12, tickLine: false, axisLine: false } as const;

function MonthlyChart({ data }: { data: Point[] }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={data} margin={{ left: 0, right: 0, top: 8 }}>
        <CartesianGrid vertical={false} stroke="var(--line)" />
        <XAxis dataKey="date" tickFormatter={(d) => monthLabel(d).split(' ')[0]} {...axis} />
        <YAxis tickFormatter={(v) => formatUSD(v, { compact: true })} width={72} {...axis} />
        <Tooltip cursor={{ fill: 'var(--surface-2)' }} content={<ChartTooltip labelFormatter={(l) => monthLabel(l, { long: true })} />} />
        <Bar dataKey="amount" name="Gasto" radius={[6, 6, 0, 0]} maxBarSize={44}>
          {data.map((p, i) => (
            <Cell key={p.date} fill={i === data.length - 1 ? 'var(--accent)' : 'var(--env-dev)'} fillOpacity={i === data.length - 1 ? 1 : 0.75} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

function DailyChart({ data }: { data: Point[] }) {
  return (
    <ResponsiveContainer width="100%" height={200}>
      <AreaChart data={data} margin={{ left: 0, right: 0, top: 8 }}>
        <defs>
          <linearGradient id="dailyFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.35} />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--line)" />
        <XAxis dataKey="date" tickFormatter={dayLabel} minTickGap={24} {...axis} />
        <YAxis tickFormatter={(v) => formatUSD(v, { compact: true })} width={64} {...axis} />
        <Tooltip content={<ChartTooltip labelFormatter={dayLabel} />} />
        <Area type="monotone" dataKey="amount" name="Gasto diario" stroke="var(--accent)" strokeWidth={2} fill="url(#dailyFill)" />
      </AreaChart>
    </ResponsiveContainer>
  );
}

function TopServices({ data }: { data: Slice[] }) {
  const max = data[0]?.amount || 1;
  return (
    <ol className="space-y-3">
      {data.map((s) => (
        <li key={s.key}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate" title={s.key}>{shortService(s.key)}</span>
            <span className="num shrink-0">{formatUSD(s.amount)}</span>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-surface-2">
            <div className="h-full rounded-full bg-[var(--env-qa)]" style={{ width: `${(s.amount / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

export default function Overview() {
  const q = useApi<OverviewResponse>('/api/overview');
  const d = q.data;
  const k = d?.kpis.data;
  const month = new Intl.DateTimeFormat('es-AR', { month: 'long', timeZone: 'UTC' }).format(new Date());
  if (q.isError) return <ErrorState message="No se pudo cargar el resumen" />;

  return (
    <div className="space-y-6">
      <section aria-labelledby="hero" className="pb-2">
        {q.isLoading || !k ? (
          d?.kpis.error ? <ErrorState message={d.kpis.error} /> : <Skeleton className="h-52" />
        ) : (
          <>
            <h1 id="hero" className="font-display text-lg font-medium text-muted first-letter:uppercase">
              {month} hasta hoy
            </h1>
            <div className="mt-1 flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
              <p className="num text-5xl font-bold sm:text-7xl">{formatUSD(k.mtd)}</p>
              <p className="pb-2 text-muted">
                Cierre estimado <span className="num text-xl font-semibold text-text">{formatUSD(k.projected)}</span>
                <span className="ml-2 text-sm" title="Promedio de los últimos 7 días completos × días que faltan. AWS no permite pedir su propio pronóstico con estas credenciales.">
                  (estimación)
                </span>
              </p>
            </div>
            <div className="mt-6">
              <SectionView section={d?.envMtd} loading={false}>
                {(envs) => <MonthStrata envs={envs} mtd={k.mtd} projected={k.projected} />}
              </SectionView>
            </div>
          </>
        )}
      </section>

      <Panel>
        {k ? (
          <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
            <Stat label="Mes anterior" value={formatUSD(k.prevMonth)} />
            <Stat
              label="Cierre vs. mes anterior"
              value={formatPct(k.deltaPct, { signed: true })}
              tone={k.deltaPct === null ? undefined : k.deltaPct > 0 ? 'danger' : 'ok'}
              sub={k.deltaPct === null ? 'Sin mes anterior para comparar' : k.deltaPct > 0 ? 'Más gasto que el mes pasado' : 'Menos gasto que el mes pasado'}
            />
            <Stat label="Ahorro por Savings Plans" value={k.spSavings === null ? '—' : formatUSD(k.spSavings)} tone="ok" sub="Mes anterior" />
            <Stat label="Ahorro posible en recursos ociosos" value={k.idleSavings === null ? '—' : formatUSD(k.idleSavings)} tone="accent" sub="Por mes, según Compute Optimizer" />
          </div>
        ) : (
          <Skeleton className="h-20" />
        )}
      </Panel>

      <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <Panel title="Últimos 12 meses" hint="El mes en curso, en ámbar, todavía es parcial.">
          <SectionView section={d?.monthly} loading={q.isLoading}>
            {(data) => <MonthlyChart data={data} />}
          </SectionView>
        </Panel>
        <Panel title="Servicios con más gasto" hint="Mes en curso">
          <SectionView section={d?.topServices} loading={q.isLoading}>
            {(data) => <TopServices data={data} />}
          </SectionView>
        </Panel>
      </div>

      <Panel title="Gasto diario" hint="Últimos 30 días. El día de hoy aún se está acumulando.">
        <SectionView section={d?.daily} loading={q.isLoading}>
          {(data) => <DailyChart data={data} />}
        </SectionView>
      </Panel>
    </div>
  );
}
