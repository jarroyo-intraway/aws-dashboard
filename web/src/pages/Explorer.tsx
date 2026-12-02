import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import clsx from 'clsx';
import { api } from '../lib/api';
import { SERIES } from '../lib/env';
import { dayLabel, formatPct, formatUSD, monthLabel, shortService } from '../lib/format';
import type { ExplorerResponse } from '../lib/types';
import { ErrorState, PageHeader, Panel, Skeleton } from '../components/ui';
import { ChartTooltip } from '../components/ChartTooltip';

const DIMENSIONS = [
  { value: 'SERVICE', label: 'Servicio' },
  { value: 'TAG:Environment', label: 'Ambiente (tag Environment)' },
  { value: 'TAG:environment', label: 'Ambiente (tag environment)' },
  { value: 'TAG:Project', label: 'Proyecto' },
  { value: 'TAG:Owner', label: 'Equipo responsable' },
  { value: 'TAG:Name', label: 'Nombre del recurso' },
  { value: 'INSTANCE_TYPE', label: 'Tipo de instancia' },
  { value: 'USAGE_TYPE', label: 'Tipo de uso' },
  { value: 'REGION', label: 'Región' },
];
const PRESETS = [
  { value: '30d', label: '30 días', granularity: 'DAILY' },
  { value: '3m', label: '3 meses', granularity: 'MONTHLY' },
  { value: '6m', label: '6 meses', granularity: 'MONTHLY' },
  { value: '12m', label: '12 meses', granularity: 'MONTHLY' },
] as const;
const TOP = 8;
const axis = { stroke: 'var(--muted)', fontSize: 12, tickLine: false, axisLine: false } as const;

const iso = (d: Date) => d.toISOString().slice(0, 10);
function rangeFor(preset: string) {
  const now = new Date();
  const end = iso(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)));
  if (preset === '30d') return { start: iso(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 30))), end };
  const months = preset === '3m' ? 2 : preset === '6m' ? 5 : 12;
  return { start: iso(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, 1))), end };
}

export default function Explorer() {
  const [params, setParams] = useSearchParams();
  const by = DIMENSIONS.some((d) => d.value === params.get('por')) ? params.get('por')! : 'SERVICE';
  const preset = PRESETS.find((p) => p.value === params.get('periodo')) ?? PRESETS[2];
  const { start, end } = rangeFor(preset.value);
  const path = `/api/explorer?by=${encodeURIComponent(by)}&start=${start}&end=${end}&granularity=${preset.granularity}`;
  const q = useQuery({ queryKey: [path], queryFn: () => api<ExplorerResponse>(path), placeholderData: keepPreviousData });
  const set = (k: string, v: string) => setParams((p) => { p.set(k, v); return p; });
  const fmtKey = by === 'SERVICE' ? shortService : (k: string) => k;

  const { rows, keys, totals, grand } = useMemo(() => {
    const totals = q.data?.totals ?? [];
    const top = totals.slice(0, TOP).map((t) => t.key);
    const hasOther = totals.length > TOP;
    const keys = hasOther ? [...top, 'Otros'] : top;
    const rows = (q.data?.series ?? []).map((p) => {
      const row: Record<string, number | string> = { date: p.date };
      for (const k of keys) row[k] = 0;
      for (const g of p.groups) row[top.includes(g.key) ? g.key : 'Otros'] = (row[top.includes(g.key) ? g.key : 'Otros'] as number) + g.amount;
      return row;
    });
    return { rows, keys, totals, grand: totals.reduce((s, t) => s + t.amount, 0) };
  }, [q.data]);

  return (
    <div className="space-y-6">
      <PageHeader title="Explorador de costos">Agrupa el gasto por la dimensión que quieras. Cada combinación nueva hace una consulta a AWS y queda guardada 6 horas.</PageHeader>

      <Panel>
        <div className="flex flex-wrap items-end gap-4">
          <label className="block text-sm">
            <span className="text-muted">Agrupar por</span>
            <select value={by} onChange={(e) => set('por', e.target.value)} className="mt-1 block rounded-lg border border-line bg-surface-2 px-3 py-2">
              {DIMENSIONS.map((d) => (
                <option key={d.value} value={d.value}>{d.label}</option>
              ))}
            </select>
          </label>
          <div className="text-sm">
            <span className="text-muted">Periodo</span>
            <div className="mt-1 flex rounded-lg border border-line p-0.5" role="radiogroup" aria-label="Periodo">
              {PRESETS.map((p) => (
                <button
                  key={p.value}
                  role="radio"
                  aria-checked={p.value === preset.value}
                  onClick={() => set('periodo', p.value)}
                  className={clsx('rounded-md px-3 py-1.5', p.value === preset.value ? 'bg-surface-2 font-medium' : 'text-muted hover:text-text')}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          {q.isFetching && <span className="pb-2 text-sm text-muted">Consultando…</span>}
        </div>
      </Panel>

      {q.isError ? (
        <ErrorState message={(q.error as Error).message} />
      ) : q.isLoading ? (
        <Skeleton className="h-96" />
      ) : (
        <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
          <Panel title={`Total ${formatUSD(grand)}`} hint={`${preset.granularity === 'DAILY' ? 'Por día' : 'Por mes'}, los ${TOP} grupos con más gasto`}>
            <ResponsiveContainer width="100%" height={360}>
              <BarChart data={rows} margin={{ left: 0, right: 0, top: 8 }}>
                <CartesianGrid vertical={false} stroke="var(--line)" />
                <XAxis dataKey="date" tickFormatter={(v) => (preset.granularity === 'DAILY' ? dayLabel(v) : monthLabel(v).split(' ')[0])} minTickGap={16} {...axis} />
                <YAxis tickFormatter={(v) => formatUSD(v, { compact: true })} width={72} {...axis} />
                <Tooltip
                  cursor={{ fill: 'var(--surface-2)' }}
                  content={<ChartTooltip labelFormatter={(l) => (preset.granularity === 'DAILY' ? dayLabel(l) : monthLabel(l, { long: true }))} />}
                />
                {keys.map((k, i) => (
                  <Bar key={k} dataKey={k} name={fmtKey(k)} stackId="s" fill={k === 'Otros' ? 'var(--env-none)' : SERIES[i % SERIES.length]} maxBarSize={48} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </Panel>
          <Panel title="Detalle" hint={`${totals.length} grupos`}>
            <div className="max-h-[400px] overflow-y-auto">
              <table className="w-full table-fixed text-sm">
                <thead className="sticky top-0 bg-surface">
                  <tr className="border-b border-line text-left text-muted">
                    <th scope="col" className="w-[55%] py-2 font-medium">Grupo</th>
                    <th scope="col" className="py-2 text-right font-medium">Gasto</th>
                    <th scope="col" className="py-2 text-right font-medium">%</th>
                  </tr>
                </thead>
                <tbody>
                  {totals.map((t, i) => (
                    <tr key={t.key} className="border-b border-line/60 last:border-0">
                      <td className="py-2 pr-3">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: i < TOP ? SERIES[i % SERIES.length] : 'var(--env-none)' }} />
                          <span className="truncate" title={t.key}>{fmtKey(t.key)}</span>
                        </span>
                      </td>
                      <td className="tnum py-2 text-right">{formatUSD(t.amount)}</td>
                      <td className="tnum py-2 pl-3 text-right text-muted">{formatPct(grand ? (t.amount / grand) * 100 : null)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}
