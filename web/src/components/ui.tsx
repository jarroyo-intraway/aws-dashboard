import type { ReactNode } from 'react';
import clsx from 'clsx';
import { AlertTriangle } from 'lucide-react';
import type { Section } from '../lib/types';

export function Panel({ title, hint, actions, className, children }: { title?: ReactNode; hint?: ReactNode; actions?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={clsx('rounded-2xl border border-line bg-surface p-5 sm:p-6', className)}>
      {(title || actions) && (
        <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title && <h2 className="font-display text-lg font-semibold tracking-tight">{title}</h2>}
            {hint && <p className="mt-0.5 text-sm text-muted">{hint}</p>}
          </div>
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx('animate-pulse rounded-lg bg-surface-2', className)} aria-hidden />;
}

export function ErrorState({ message }: { message: string }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm">
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
      <div>
        <p className="font-medium">{message}</p>
        <p className="mt-0.5 text-muted">El resto del tablero sigue disponible. Vuelve a intentarlo con «Actualizar datos».</p>
      </div>
    </div>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-line p-6 text-center text-sm text-muted">{children}</p>;
}

/** Pinta una sección de la API: esqueleto mientras carga, error propio o contenido. */
export function SectionView<T>({ section, loading, skeleton, children }: { section?: Section<T>; loading: boolean; skeleton?: ReactNode; children: (data: T) => ReactNode }) {
  if (loading) return <>{skeleton ?? <Skeleton className="h-48" />}</>;
  if (!section) return <ErrorState message="No se pudo cargar esta sección" />;
  if (section.error || section.data === undefined) return <ErrorState message={section.error ?? 'Sin datos'} />;
  return <>{children(section.data)}</>;
}

const FINDING: Record<string, { label: string; tone: 'ok' | 'warn' | 'bad' | 'muted' }> = {
  OPTIMIZED: { label: 'Optimizada', tone: 'ok' },
  Optimized: { label: 'Optimizado', tone: 'ok' },
  OVER_PROVISIONED: { label: 'Sobredimensionada', tone: 'warn' },
  UNDER_PROVISIONED: { label: 'Subdimensionada', tone: 'bad' },
  NotOptimized: { label: 'Mejorable', tone: 'warn' },
  Idle: { label: 'Ocioso', tone: 'warn' },
  Unattached: { label: 'Sin adjuntar', tone: 'bad' },
  running: { label: 'Encendida', tone: 'ok' },
  stopped: { label: 'Detenida', tone: 'muted' },
};
const TONES = {
  ok: 'bg-ok/12 text-ok ring-ok/30',
  warn: 'bg-accent/12 text-accent ring-accent/30',
  bad: 'bg-danger/12 text-danger ring-danger/30',
  muted: 'bg-surface-2 text-muted ring-line',
};
export function StatusBadge({ value }: { value?: string }) {
  if (!value) return null;
  const f = FINDING[value] ?? { label: value, tone: 'muted' as const };
  return <span className={clsx('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', TONES[f.tone])}>{f.label}</span>;
}

/** Barra de utilización 0–100 %, ámbar por encima del 80 %. */
export function UtilBar({ value, label }: { value?: number; label: string }) {
  if (value === undefined) return <span className="text-sm text-muted">Sin dato</span>;
  const v = Math.min(100, Math.max(0, value));
  return (
    <div className="flex min-w-28 items-center gap-2" title={`${label}: ${v.toFixed(1)} %`}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2" role="meter" aria-label={label} aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100}>
        <div className={clsx('h-full rounded-full', v > 80 ? 'bg-accent' : 'bg-[var(--env-dev)]')} style={{ width: `${v}%` }} />
      </div>
      <span className="num w-12 text-right text-sm">{v.toFixed(0)} %</span>
    </div>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'accent' | 'ok' | 'danger' }) {
  return (
    <div className="min-w-0">
      <p className="text-sm text-muted">{label}</p>
      <p className={clsx('num mt-1 truncate text-2xl font-semibold', tone === 'accent' && 'text-accent', tone === 'ok' && 'text-ok', tone === 'danger' && 'text-danger')}>{value}</p>
      {sub && <p className="mt-0.5 text-sm text-muted">{sub}</p>}
    </div>
  );
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-6 sm:mb-8">
      <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
      {children && <div className="mt-2 max-w-[70ch] text-muted">{children}</div>}
    </div>
  );
}
