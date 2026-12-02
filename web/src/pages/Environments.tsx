import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import clsx from 'clsx';
import { useApi } from '../lib/query';
import { envColor, sortEnvs } from '../lib/env';
import { formatPct, formatUSD, monthLabel, shortService } from '../lib/format';
import type { EnvironmentsResponse, GroupedPoint } from '../lib/types';
import { ErrorState, PageHeader, Panel, SectionView, Skeleton } from '../components/ui';
import { ChartTooltip } from '../components/ChartTooltip';
import { RankList } from '../components/RankList';

const axis = { stroke: 'var(--muted)', fontSize: 12, tickLine: false, axisLine: false } as const;

function toRows(trend: GroupedPoint[], envs: string[]) {
  return trend.map((p) => ({ date: p.date, ...Object.fromEntries(envs.map((e) => [e, p.groups.find((g) => g.key === e)?.amount ?? 0])) }));
}

function Spark({ rows, env, i }: { rows: Record<string, number | string>[]; env: string; i: number }) {
  return (
    <ResponsiveContainer width="100%" height={36}>
      <LineChart data={rows}>
        <Line type="monotone" dataKey={env} stroke={envColor(env, i)} strokeWidth={2} dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

export default function Environments() {
  const [params, setParams] = useSearchParams();
  const month = params.get('mes') ?? undefined;
  const q = useApi<EnvironmentsResponse>(`/api/environments${month ? `?month=${month}` : ''}`);
  const d = q.data;
  const selectedMonth = d?.month ?? month;

  const trend = d?.trend.data ?? [];
  const envs = useMemo(() => sortEnvs([...new Set(trend.flatMap((p) => p.groups.map((g) => g.key)))]), [trend]);
  const rows = useMemo(() => toRows(trend, envs), [trend, envs]);
  const monthGroups = trend.find((p) => p.date.startsWith(selectedMonth ?? '~'))?.groups ?? [];
  const monthTotal = monthGroups.reduce((s, g) => s + g.amount, 0);
  const untagged = monthGroups.find((g) => g.key === 'Sin etiqueta')?.amount ?? 0;

  const serviceEnvs = sortEnvs(Object.keys(d?.servicesByEnv.data ?? {}));
  const [envSel, setEnvSel] = useState<string | null>(null);
  const sumOf = (e: string) => (d?.servicesByEnv.data?.[e] ?? []).reduce((s, x) => s + x.amount, 0);
  const biggest = [...serviceEnvs].sort((a, b) => sumOf(b) - sumOf(a))[0];
  const activeEnv = envSel && serviceEnvs.includes(envSel) ? envSel : biggest;

  if (q.isError) return <ErrorState message="No se pudo cargar la vista de ambientes" />;

  return (
    <div className="space-y-6">
      <PageHeader title="Ambientes">
        El gasto se asigna a un ambiente según los tags <code className="text-text">Environment</code> o <code className="text-text">environment</code> de cada recurso. Los
        valores se unifican: dev, DEV y Development cuentan como Desarrollo; qa, QA e iw-qa-0, como QA.
      </PageHeader>

      <Panel
        title="Reparto por ambiente"
        hint={selectedMonth ? `Mes de ${monthLabel(selectedMonth + '-01', { long: true })}` : undefined}
        actions={
          trend.length > 0 && (
            <label className="flex items-center gap-2 text-sm">
              <span className="text-muted">Mes</span>
              <select
                value={selectedMonth}
                onChange={(e) => setParams({ mes: e.target.value })}
                className="rounded-lg border border-line bg-surface-2 px-3 py-1.5"
              >
                {[...trend].reverse().map((p) => (
                  <option key={p.date} value={p.date.slice(0, 7)}>
                    {monthLabel(p.date, { long: true })}
                  </option>
                ))}
              </select>
            </label>
          )
        }
      >
        <SectionView section={d?.trend} loading={q.isLoading} skeleton={<Skeleton className="h-40" />}>
          {() => (
            <div className="divide-y divide-line">
              {envs.map((env, i) => {
                const amount = monthGroups.find((g) => g.key === env)?.amount ?? 0;
                return (
                  <div key={env} className="grid grid-cols-[1fr_auto] items-center gap-4 py-3 sm:grid-cols-[12rem_1fr_9rem_7rem]">
                    <p className="flex items-center gap-2.5 font-medium">
                      <span className={clsx('size-3 rounded-sm', env === 'Sin etiqueta' && 'hatch')} style={{ backgroundColor: envColor(env, i) }} />
                      {env}
                    </p>
                    <div className="hidden sm:block" aria-hidden>
                      <Spark rows={rows} env={env} i={i} />
                    </div>
                    <p className="num text-right text-lg font-semibold">{formatUSD(amount)}</p>
                    <p className="hidden text-right text-muted sm:block">{formatPct(monthTotal ? (amount / monthTotal) * 100 : null)}</p>
                  </div>
                );
              })}
            </div>
          )}
        </SectionView>
        {monthTotal > 0 && untagged / monthTotal > 0.1 && (
          <p className="mt-4 rounded-xl bg-surface-2 p-4 text-sm">
            <span className="font-semibold">{formatPct((untagged / monthTotal) * 100)} del gasto no tiene ambiente.</span>{' '}
            <span className="text-muted">Agregar el tag Environment a esos recursos permitiría saber a qué ambiente pertenecen {formatUSD(untagged)} por mes.</span>
          </p>
        )}
      </Panel>

      <Panel title="Evolución por ambiente" hint="Últimos 12 meses y el mes en curso">
        <SectionView section={d?.trend} loading={q.isLoading}>
          {() => (
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={rows} margin={{ left: 0, right: 0, top: 8 }}>
                <CartesianGrid vertical={false} stroke="var(--line)" />
                <XAxis dataKey="date" tickFormatter={(v) => monthLabel(v).split(' ')[0]} {...axis} />
                <YAxis tickFormatter={(v) => formatUSD(v, { compact: true })} width={72} {...axis} />
                <Tooltip cursor={{ fill: 'var(--surface-2)' }} content={<ChartTooltip labelFormatter={(l) => monthLabel(l, { long: true })} />} />
                {envs.map((env, i) => (
                  <Bar key={env} dataKey={env} name={env} stackId="env" fill={envColor(env, i)} maxBarSize={44} radius={i === envs.length - 1 ? [6, 6, 0, 0] : 0} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          )}
        </SectionView>
      </Panel>

      <Panel title="Servicios de cada ambiente" hint="Qué consume más dentro de cada ambiente en el mes elegido">
        <SectionView section={d?.servicesByEnv} loading={q.isLoading}>
          {(byEnv) => (
            <>
              <div role="tablist" aria-label="Ambiente" className="mb-5 flex flex-wrap gap-2">
                {serviceEnvs.map((env, i) => (
                  <button
                    key={env}
                    role="tab"
                    aria-selected={env === activeEnv}
                    onClick={() => setEnvSel(env)}
                    className={clsx('flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm', env === activeEnv ? 'border-text bg-surface-2' : 'border-line text-muted hover:text-text')}
                  >
                    <span className={clsx('size-2.5 rounded-full', env === 'Sin etiqueta' && 'hatch')} style={{ backgroundColor: envColor(env, i) }} />
                    {env}
                  </button>
                ))}
              </div>
              {activeEnv && <RankList data={byEnv[activeEnv] ?? []} color={envColor(activeEnv)} format={shortService} />}
            </>
          )}
        </SectionView>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Por proyecto" hint="Tag Project">
          <SectionView section={d?.byProject} loading={q.isLoading}>
            {(data) => <RankList data={data} color="var(--env-qa)" />}
          </SectionView>
        </Panel>
        <Panel title="Por equipo responsable" hint="Tag Owner">
          <SectionView section={d?.byOwner} loading={q.isLoading}>
            {(data) => <RankList data={data} color="var(--accent)" />}
          </SectionView>
        </Panel>
      </div>
    </div>
  );
}
