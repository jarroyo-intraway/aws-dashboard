import * as Tabs from '@radix-ui/react-tabs';
import { useApi } from '../lib/query';
import { formatUSD } from '../lib/format';
import type { Ec2Item, EbsItem, InventoryResponse } from '../lib/types';
import { ErrorState, PageHeader, Panel, SectionView, Skeleton, Stat, StatusBadge, UtilBar } from '../components/ui';
import { DataTable, type Column } from '../components/DataTable';
import { RankList } from '../components/RankList';

const ec2Columns: Column<Ec2Item>[] = [
  {
    key: 'name',
    header: 'Instancia',
    sortValue: (r) => r.name,
    render: (r) => (
      <div className="min-w-0">
        <p className="truncate font-medium">{r.name}</p>
        {r.name !== r.id && <p className="tnum text-xs text-muted">{r.id}</p>}
      </div>
    ),
  },
  { key: 'type', header: 'Tipo', sortValue: (r) => r.type, render: (r) => <span className="tnum">{r.type}</span> },
  { key: 'state', header: 'Estado', sortValue: (r) => r.state ?? '', render: (r) => <StatusBadge value={r.state} /> },
  { key: 'cpu', header: 'CPU máx.', sortValue: (r) => r.cpuMax ?? -1, render: (r) => <UtilBar value={r.cpuMax} label="CPU máxima" /> },
  { key: 'mem', header: 'Memoria máx.', sortValue: (r) => r.memMax ?? -1, render: (r) => <UtilBar value={r.memMax} label="Memoria máxima" /> },
  { key: 'finding', header: 'Dimensionamiento', sortValue: (r) => r.finding, render: (r) => <StatusBadge value={r.finding} /> },
  {
    key: 'rec',
    header: 'Sugerencia',
    className: 'whitespace-nowrap',
    render: (r) =>
      r.recommendedType && r.recommendedType !== r.type ? (
        <span className="text-sm">
          Pasar a <span className="tnum font-medium">{r.recommendedType}</span>
          {r.monthlySavings ? <span className="block text-xs text-ok">Ahorra {formatUSD(r.monthlySavings)}/mes</span> : null}
        </span>
      ) : (
        <span className="text-muted">—</span>
      ),
  },
];

const ebsColumns: Column<EbsItem>[] = [
  { key: 'id', header: 'Volumen', sortValue: (r) => r.id, render: (r) => <span className="tnum">{r.id}</span> },
  { key: 'type', header: 'Tipo', sortValue: (r) => r.type, render: (r) => r.type },
  { key: 'size', header: 'Tamaño', align: 'right', sortValue: (r) => r.sizeGiB, render: (r) => `${r.sizeGiB} GiB` },
  { key: 'finding', header: 'Estado', sortValue: (r) => r.finding, render: (r) => <StatusBadge value={r.finding} /> },
  { key: 'sav', header: 'Ahorro posible', align: 'right', sortValue: (r) => r.monthlySavings ?? 0, render: (r) => (r.monthlySavings ? `${formatUSD(r.monthlySavings)}/mes` : '—') },
];

const tabClass =
  'rounded-lg px-3 py-1.5 text-sm font-medium text-muted data-[state=active]:bg-surface-2 data-[state=active]:text-text hover:text-text';

export default function Inventory() {
  const q = useApi<InventoryResponse>('/api/inventory');
  const d = q.data;
  const ec2 = d?.ec2.data ?? [];
  const ebs = d?.ebs.data ?? [];
  if (q.isError) return <ErrorState message="No se pudo cargar el inventario" />;

  return (
    <div className="space-y-6">
      <PageHeader title="Inventario">
        Recursos que AWS Compute Optimizer está midiendo en la cuenta, con su uso real de las últimas dos semanas. Los tipos de instancia y base de datos salen de la
        facturación del mes anterior.
      </PageHeader>

      <Panel>
        {q.isLoading ? (
          <Skeleton className="h-16" />
        ) : (
          <div className="grid grid-cols-2 gap-6 md:grid-cols-4">
            <Stat label="Instancias EC2" value={d?.ec2.data ? ec2.length : '—'} sub={d?.ec2.data ? `${ec2.filter((e) => e.state === 'running').length} encendidas` : d?.ec2.error} />
            <Stat
              label="Sobredimensionadas"
              value={d?.ec2.data ? ec2.filter((e) => e.finding === 'OVER_PROVISIONED').length : '—'}
              tone="accent"
              sub="Usan menos de lo que pagan"
            />
            <Stat label="Volúmenes EBS" value={d?.ebs.data ? ebs.length : '—'} sub={d?.ebs.data ? `${ebs.reduce((s, v) => s + v.sizeGiB, 0).toLocaleString('es-AR')} GiB en total` : d?.ebs.error} />
            <Stat label="Volúmenes mejorables" value={d?.ebs.data ? ebs.filter((v) => v.finding === 'NotOptimized').length : '—'} tone="accent" sub="Por ejemplo, gp2 que conviene pasar a gp3" />
          </div>
        )}
      </Panel>

      <Panel>
        <Tabs.Root defaultValue="ec2">
          <Tabs.List aria-label="Tipo de recurso" className="mb-5 flex flex-wrap gap-1">
            <Tabs.Trigger value="ec2" className={tabClass}>Instancias EC2</Tabs.Trigger>
            <Tabs.Trigger value="ebs" className={tabClass}>Volúmenes EBS</Tabs.Trigger>
            <Tabs.Trigger value="types" className={tabClass}>Tipos en uso</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="ec2">
            <SectionView section={d?.ec2} loading={q.isLoading}>
              {(rows) => (
                <DataTable
                  rows={rows}
                  columns={ec2Columns}
                  rowKey={(r) => r.id}
                  searchText={(r) => `${r.name} ${r.id} ${r.type}`}
                  initialSort={{ key: 'cpu', dir: 'desc' }}
                  filter={{
                    label: 'Dimensionamiento',
                    get: (r) => r.finding,
                    options: [
                      { value: 'OPTIMIZED', label: 'Optimizada' },
                      { value: 'OVER_PROVISIONED', label: 'Sobredimensionada' },
                      { value: 'UNDER_PROVISIONED', label: 'Subdimensionada' },
                    ],
                  }}
                />
              )}
            </SectionView>
          </Tabs.Content>
          <Tabs.Content value="ebs">
            <SectionView section={d?.ebs} loading={q.isLoading}>
              {(rows) => (
                <DataTable
                  rows={rows}
                  columns={ebsColumns}
                  rowKey={(r) => r.id}
                  searchText={(r) => `${r.id} ${r.type}`}
                  initialSort={{ key: 'size', dir: 'desc' }}
                  filter={{
                    label: 'Estado',
                    get: (r) => r.finding,
                    options: [
                      { value: 'Optimized', label: 'Optimizado' },
                      { value: 'NotOptimized', label: 'Mejorable' },
                    ],
                  }}
                />
              )}
            </SectionView>
          </Tabs.Content>
          <Tabs.Content value="types">
            <p className="mb-4 text-sm text-muted">Gasto del mes anterior por tipo de instancia (EC2 y RDS).</p>
            <SectionView section={d?.instanceTypes} loading={q.isLoading}>
              {(rows) => <RankList data={rows} color="var(--env-dev)" limit={12} />}
            </SectionView>
          </Tabs.Content>
        </Tabs.Root>
      </Panel>
    </div>
  );
}
