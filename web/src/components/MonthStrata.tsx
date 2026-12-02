import { motion, useReducedMotion } from 'motion/react';
import { envColor, sortEnvs } from '../lib/env';
import { formatPct, formatUSD } from '../lib/format';
import type { Slice } from '../lib/types';

/**
 * Pieza central del tablero: el mes como una barra. La parte llena es lo gastado hasta hoy,
 * repartido por ambiente; el resto punteado es lo que falta según la proyección.
 */
export function MonthStrata({ envs, mtd, projected }: { envs: Slice[]; mtd: number; projected: number }) {
  const reduce = useReducedMotion();
  const total = envs.reduce((s, e) => s + e.amount, 0) || 1;
  const scale = Math.max(projected, mtd) || 1;
  const filledPct = (mtd / scale) * 100;
  const visible = envs.filter((e) => e.amount > 0);
  const ordered = sortEnvs(visible.map((e) => e.key)).map((k) => visible.find((e) => e.key === k)!);

  return (
    <div>
      <div className="relative h-14 overflow-hidden rounded-2xl border border-dashed border-line sm:h-20" role="img" aria-label={`Gastado ${formatUSD(mtd)} de un cierre estimado de ${formatUSD(projected)}`}>
        <motion.div
          className="flex h-full gap-[3px]"
          style={{ width: `${filledPct}%`, transformOrigin: 'left' }}
          initial={reduce ? false : { scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
        >
          {ordered.map((e, i) => (
            <div
              key={e.key}
              title={`${e.key}: ${formatUSD(e.amount)}`}
              className={`h-full first:rounded-l-2xl last:rounded-r-md ${e.key === 'Sin etiqueta' ? 'hatch' : ''}`}
              style={{ width: `${(e.amount / total) * 100}%`, backgroundColor: envColor(e.key, i) }}
            />
          ))}
        </motion.div>
      </div>
      <ul className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:flex sm:flex-wrap">
        {ordered.map((e, i) => (
          <li key={e.key} className="flex items-start gap-2.5">
            <span className={`mt-1.5 size-3 shrink-0 rounded-sm ${e.key === 'Sin etiqueta' ? 'hatch' : ''}`} style={{ backgroundColor: envColor(e.key, i) }} />
            <div>
              <p className="text-sm text-muted">{e.key}</p>
              <p className="num font-semibold">
                {formatUSD(e.amount)} <span className="font-normal text-muted">{formatPct((e.amount / total) * 100)}</span>
              </p>
            </div>
          </li>
        ))}
        <li className="flex items-start gap-2.5">
          <span className="mt-1.5 size-3 shrink-0 rounded-sm border border-dashed border-muted" />
          <div>
            <p className="text-sm text-muted">Falta para el cierre</p>
            <p className="num font-semibold">{formatUSD(Math.max(0, projected - mtd))}</p>
          </div>
        </li>
      </ul>
    </div>
  );
}
