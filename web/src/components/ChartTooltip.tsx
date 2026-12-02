import { formatUSD } from '../lib/format';

interface Item { name?: string | number; value?: number | string; color?: string; dataKey?: string | number }
export function ChartTooltip({ active, payload, label, labelFormatter }: { active?: boolean; payload?: Item[]; label?: string; labelFormatter?: (l: string) => string }) {
  if (!active || !payload?.length) return null;
  const items = payload.filter((p) => Number(p.value) > 0).sort((a, b) => Number(b.value) - Number(a.value));
  const total = items.reduce((s, p) => s + Number(p.value), 0);
  return (
    <div className="min-w-48 rounded-xl border border-line bg-surface px-3 py-2.5 text-sm shadow-xl shadow-black/20">
      {label !== undefined && <p className="mb-1.5 font-medium">{labelFormatter ? labelFormatter(String(label)) : label}</p>}
      <ul className="space-y-1">
        {items.map((p) => (
          <li key={String(p.dataKey ?? p.name)} className="flex items-center justify-between gap-4">
            <span className="flex min-w-0 items-center gap-2 text-muted">
              <span className="size-2 shrink-0 rounded-full" style={{ background: p.color }} />
              <span className="truncate">{p.name}</span>
            </span>
            <span className="num">{formatUSD(Number(p.value))}</span>
          </li>
        ))}
      </ul>
      {items.length > 1 && (
        <p className="mt-1.5 flex justify-between border-t border-line pt-1.5 font-medium">
          <span>Total</span>
          <span className="num">{formatUSD(total)}</span>
        </p>
      )}
    </div>
  );
}
