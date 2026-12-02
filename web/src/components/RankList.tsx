import { formatPct, formatUSD } from '../lib/format';
import type { Slice } from '../lib/types';

/** Ranking con barra proporcional; "Sin etiqueta" se pinta rayado. */
export function RankList({ data, color = 'var(--env-dev)', limit = 8, format = (k: string) => k }: { data: Slice[]; color?: string; limit?: number; format?: (k: string) => string }) {
  const total = data.reduce((s, d) => s + d.amount, 0) || 1;
  const shown = data.filter((d) => d.amount > 0).slice(0, limit);
  const max = shown[0]?.amount || 1;
  const rest = data.slice(limit).reduce((s, d) => s + d.amount, 0);
  return (
    <ol className="space-y-3">
      {shown.map((s) => (
        <li key={s.key}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate" title={s.key}>{format(s.key)}</span>
            <span className="shrink-0">
              <span className="num">{formatUSD(s.amount)}</span> <span className="text-muted">{formatPct((s.amount / total) * 100)}</span>
            </span>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-surface-2">
            <div
              className={`h-full rounded-full ${s.key === 'Sin etiqueta' ? 'hatch' : ''}`}
              style={{ width: `${(s.amount / max) * 100}%`, backgroundColor: s.key === 'Sin etiqueta' ? 'var(--env-none)' : color }}
            />
          </div>
        </li>
      ))}
      {rest > 0 && <li className="text-sm text-muted">Otros {data.length - limit}: {formatUSD(rest)}</li>}
    </ol>
  );
}
