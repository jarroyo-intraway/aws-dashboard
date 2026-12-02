/** Medidor semicircular 0–100 %. */
export function Gauge({ value, label, color = 'var(--ok)' }: { value: number; label: string; color?: string }) {
  const v = Math.max(0, Math.min(100, value));
  const r = 52;
  const len = Math.PI * r;
  return (
    <figure className="flex flex-col items-center">
      <svg viewBox="0 0 128 72" className="w-40" role="meter" aria-label={label} aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100}>
        <path d="M12 64 A52 52 0 0 1 116 64" fill="none" stroke="var(--surface-2)" strokeWidth="12" strokeLinecap="round" />
        <path d="M12 64 A52 52 0 0 1 116 64" fill="none" stroke={color} strokeWidth="12" strokeLinecap="round" strokeDasharray={`${(v / 100) * len} ${len}`} />
      </svg>
      <p className="num -mt-6 text-2xl font-semibold">{v.toLocaleString('es-AR', { maximumFractionDigits: 1 })} %</p>
      <figcaption className="mt-1 text-center text-sm text-muted">{label}</figcaption>
    </figure>
  );
}
