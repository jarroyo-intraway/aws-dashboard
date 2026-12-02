import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { Download, ShieldAlert, Bot } from 'lucide-react';
import { useApi } from '../lib/query';
import { formatUSD } from '../lib/format';
import type { CleanupResponse, WasteFinding, WasteKind } from '../lib/types';
import { EmptyState, ErrorState, PageHeader, Panel, Skeleton } from '../components/ui';
import { CopyButton } from '../components/CopyButton';

const KIND: Record<WasteKind, { label: string; plural: string }> = {
  eip: { label: 'IP elástica', plural: 'IPs elásticas sueltas' },
  volume: { label: 'Volumen EBS', plural: 'Volúmenes sin adjuntar' },
  instance: { label: 'Instancia EC2', plural: 'Instancias detenidas' },
  snapshot: { label: 'Snapshot', plural: 'Snapshots antiguos' },
  loadBalancer: { label: 'Load balancer', plural: 'Load balancers vacíos' },
  idle: { label: 'Recurso ocioso', plural: 'Otros ociosos' },
};

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/x-shellscript' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function FindingRow({ f }: { f: WasteFinding }) {
  return (
    <li className="py-4">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1">
        <div className="min-w-0">
          <p className="font-medium">
            {f.name}
            <span className="ml-2 rounded-full bg-surface-2 px-2 py-0.5 text-xs font-normal text-muted">{KIND[f.kind].label}</span>
          </p>
          <p className="text-sm text-muted">{f.reason}</p>
        </div>
        <p className="num shrink-0 font-semibold text-accent">{f.monthlyCost > 0 ? `${formatUSD(f.monthlyCost)}/mes` : 'Costo menor'}</p>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <code className="tnum block min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-lg bg-bg px-3 py-2 text-xs">{f.command}</code>
        <CopyButton text={f.command} label="Copiar" className="shrink-0" />
      </div>
    </li>
  );
}

export default function Cleanup() {
  const q = useApi<CleanupResponse>('/api/cleanup');
  const d = q.data;
  const [kind, setKind] = useState<WasteKind | null>(null);
  const findings = d?.findings.data ?? [];
  const groups = useMemo(() => {
    const m = new Map<WasteKind, { count: number; cost: number }>();
    for (const f of findings) {
      const g = m.get(f.kind) ?? { count: 0, cost: 0 };
      m.set(f.kind, { count: g.count + 1, cost: g.cost + f.monthlyCost });
    }
    return [...m].sort((a, b) => b[1].cost - a[1].cost);
  }, [findings]);
  const shown = kind ? findings.filter((f) => f.kind === kind) : findings;

  if (q.isError) return <ErrorState message="No se pudo cargar la limpieza" />;

  return (
    <div className="space-y-6">
      <PageHeader title="Limpieza">Recursos que siguen cobrando sin aportar nada. Para cada uno tienes el comando AWS CLI listo y un prompt para que Claude Code haga la limpieza con verificación previa.</PageHeader>

      {q.isLoading ? (
        <Skeleton className="h-40" />
      ) : d?.findings.error ? (
        <ErrorState message={d.findings.error} />
      ) : (
        <>
          <section className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <p className="text-muted">Ahorro posible si se eliminan los {findings.length} recursos</p>
              <p className="num mt-1 text-5xl font-bold text-accent sm:text-6xl">{formatUSD(d?.totalMonthly ?? 0)}<span className="text-2xl font-semibold text-muted">/mes</span></p>
              <p className="mt-1 text-sm text-muted">{formatUSD((d?.totalMonthly ?? 0) * 12)} al año · precios de lista us-east-1, estimados</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <CopyButton text={d?.prompt ?? ''} label="Copiar prompt para Claude" copiedLabel="Prompt copiado" variant="primary" />
              <button
                type="button"
                onClick={() => download(`limpieza-aws-${new Date().toISOString().slice(0, 10)}.sh`, d?.script ?? '')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm font-medium hover:bg-surface-2"
              >
                <Download className="size-4" aria-hidden />
                Descargar script
              </button>
              <CopyButton text={d?.script ?? ''} label="Copiar todos los comandos" />
            </div>
          </section>

          <div className="flex items-start gap-3 rounded-xl border border-line bg-surface p-4 text-sm">
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
            <p>
              <span className="font-medium">El tablero no borra nada.</span>{' '}
              <span className="text-muted">
                Los comandos con <code>--dry-run</code> solo comprueban permisos: quita esa opción para ejecutarlos. Load balancers y tablas no admiten prueba en seco, revísalos dos veces.
              </span>
            </p>
          </div>

          {d && d.warnings.length > 0 && <ErrorState message={`No se pudo leer: ${d.warnings.join(', ')}. La lista puede estar incompleta.`} />}

          <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
            <Panel
              title={kind ? KIND[kind].plural : 'Todos los recursos'}
              hint="Ordenados por costo mensual"
              actions={
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por tipo">
                  <button type="button" onClick={() => setKind(null)} className={clsx('rounded-full border px-3 py-1 text-sm', !kind ? 'border-text bg-surface-2' : 'border-line text-muted')}>
                    Todos
                  </button>
                  {groups.map(([k, g]) => (
                    <button key={k} type="button" onClick={() => setKind(k)} className={clsx('rounded-full border px-3 py-1 text-sm', kind === k ? 'border-text bg-surface-2' : 'border-line text-muted hover:text-text')}>
                      {KIND[k].plural} · {g.count}
                    </button>
                  ))}
                </div>
              }
            >
              {shown.length === 0 ? <EmptyState>No hay recursos para eliminar. Buen trabajo.</EmptyState> : <ul className="divide-y divide-line">{shown.map((f) => <FindingRow key={f.kind + f.resourceId} f={f} />)}</ul>}
            </Panel>

            <div className="space-y-6">
              <Panel title="Por tipo de recurso">
                <ul className="space-y-3">
                  {groups.map(([k, g]) => (
                    <li key={k} className="flex items-baseline justify-between gap-3 text-sm">
                      <span>
                        {KIND[k].plural} <span className="text-muted">({g.count})</span>
                      </span>
                      <span className="num font-semibold">{formatUSD(g.cost)}/mes</span>
                    </li>
                  ))}
                </ul>
              </Panel>
              <Panel title="Hacerlo con Claude Code" hint="Pega el prompt en Claude Code con la AWS CLI configurada">
                <div className="flex items-start gap-3 text-sm text-muted">
                  <Bot className="mt-0.5 size-5 shrink-0 text-[var(--env-qa)]" aria-hidden />
                  <p>El prompt pide verificar que cada recurso siga sin uso, saltar producción, respaldar discos con snapshot, probar en seco y pedir tu confirmación antes de cada borrado.</p>
                </div>
                <details className="mt-4">
                  <summary className="cursor-pointer text-sm font-medium">Ver el prompt</summary>
                  <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-lg bg-bg p-3 text-xs">{d?.prompt}</pre>
                </details>
              </Panel>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
