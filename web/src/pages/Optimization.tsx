import { useApi } from '../lib/query';
import { formatPct, formatUSD } from '../lib/format';
import type { IdleItem, OptimizationResponse } from '../lib/types';
import { EmptyState, ErrorState, PageHeader, Panel, SectionView, StatusBadge } from '../components/ui';
import { Gauge } from '../components/Gauge';

const RESOURCE_LABEL: Record<string, string> = {
  EBSVolume: 'Volumen EBS',
  DynamoDBTable: 'Tabla DynamoDB',
  EC2Instance: 'Instancia EC2',
  RDSDBInstance: 'Base de datos RDS',
};

function IdleList({ items }: { items: IdleItem[] }) {
  if (!items.length) return <EmptyState>Compute Optimizer no encontró recursos ociosos.</EmptyState>;
  const total = items.reduce((s, i) => s + i.monthlySavings, 0);
  return (
    <>
      <p className="mb-5">
        <span className="num text-4xl font-bold text-accent">{formatUSD(total)}</span>
        <span className="ml-2 text-muted">por mes si se eliminan o detienen estos {items.length} recursos</span>
      </p>
      <ul className="divide-y divide-line">
        {items.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3">
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2">
                <span className="tnum truncate font-medium">{i.id}</span>
                <StatusBadge value={i.finding} />
              </p>
              <p className="text-sm text-muted">
                {RESOURCE_LABEL[i.resourceType] ?? i.resourceType}
              </p>
            </div>
            <p className="tnum shrink-0">{i.monthlySavings > 0 ? `${formatUSD(i.monthlySavings)}/mes` : <span className="text-muted">Sin costo relevante</span>}</p>
          </li>
        ))}
      </ul>
    </>
  );
}

export default function Optimization() {
  const q = useApi<OptimizationResponse>('/api/optimization');
  const d = q.data;
  if (q.isError) return <ErrorState message="No se pudo cargar la vista de optimización" />;

  return (
    <div className="space-y-6">
      <PageHeader title="Optimización">Dónde se puede gastar menos sin tocar lo que funciona, según las recomendaciones de AWS para esta cuenta.</PageHeader>

      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <Panel title="Recursos ociosos" hint="Encendidos o reservados, pero sin uso en las últimas dos semanas">
          <SectionView section={d?.idle} loading={q.isLoading}>
            {(items) => <IdleList items={items} />}
          </SectionView>
        </Panel>

        <div className="space-y-6">
          <Panel title="Savings Plans" hint="Mes anterior">
            <SectionView section={d?.savingsPlans} loading={q.isLoading}>
              {(sp) => (
                <>
                  <div className="grid grid-cols-2 gap-4">
                    <Gauge value={sp.utilizationPct} label="Compromiso usado" />
                    <Gauge value={sp.coveragePct} label="Gasto elegible cubierto" color="var(--env-dev)" />
                  </div>
                  <p className="mt-5 text-sm text-muted">
                    Ahorro neto frente a precio bajo demanda: <span className="num font-semibold text-ok">{formatUSD(sp.netSavings)}</span>.
                    {sp.coveragePct < 90 && ` El ${formatPct(100 - sp.coveragePct)} restante se paga a precio bajo demanda.`}
                  </p>
                </>
              )}
            </SectionView>
          </Panel>

          <Panel title="Salud del etiquetado" hint="Mes anterior">
            <SectionView section={d?.tagging} loading={q.isLoading}>
              {(t) => (
                <>
                  <div className="h-3 overflow-hidden rounded-full bg-surface-2">
                    <div className="h-full rounded-full bg-ok" style={{ width: `${100 - t.untaggedPct}%` }} />
                  </div>
                  <p className="mt-3">
                    <span className="num text-2xl font-semibold">{formatPct(100 - t.untaggedPct)}</span>
                    <span className="ml-2 text-muted">del gasto tiene ambiente asignado</span>
                  </p>
                  <p className="mt-1 text-sm text-muted">{formatUSD(t.untagged)} sin tag Environment de un total de {formatUSD(t.total)}.</p>
                </>
              )}
            </SectionView>
          </Panel>

          <Panel title="Cambio de tamaño de instancias" hint="Rightsizing de Cost Explorer">
            <SectionView section={d?.rightsizing} loading={q.isLoading}>
              {(r) => (
                <p>
                  <span className="num text-2xl font-semibold">{r.count}</span>
                  <span className="ml-2 text-muted">
                    {r.count === 1 ? 'recomendación' : 'recomendaciones'}
                    {r.monthlySavings > 0 ? `, con un ahorro estimado de ${formatUSD(r.monthlySavings)}/mes` : ', sin ahorro estimado significativo'}
                  </span>
                </p>
              )}
            </SectionView>
          </Panel>
        </div>
      </div>
    </div>
  );
}
