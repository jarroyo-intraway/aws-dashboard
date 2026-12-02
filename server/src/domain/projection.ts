import type { Money, Point } from '../sources/types.js';
import { iso } from './dates.js';

/**
 * Proyección de cierre de mes (el forecast de AWS está denegado):
 * acumulado de días completos del mes + promedio de los últimos 7 días completos × días restantes (hoy incluido).
 */
export function projectMonthEnd(daily: Point[], today: Date): { mtd: Money; projected: Money; daysUsed: number } {
  const y = today.getUTCFullYear();
  const m = today.getUTCMonth();
  const monthPrefix = iso(new Date(Date.UTC(y, m, 1))).slice(0, 7);
  const todayIso = iso(today);
  const completeDays = daily.filter((p) => p.date < todayIso).sort((a, b) => a.date.localeCompare(b.date));
  const mtd = completeDays.filter((p) => p.date.startsWith(monthPrefix)).reduce((s, p) => s + p.amount, 0);
  // La ventana puede incluir días del mes anterior: así el día 1 también tiene proyección.
  const window = completeDays.slice(-7);
  if (window.length === 0) return { mtd: 0, projected: 0, daysUsed: 0 };
  const avg = window.reduce((s, p) => s + p.amount, 0) / window.length;
  const daysInMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const remaining = daysInMonth - (today.getUTCDate() - 1);
  return { mtd: round2(mtd), projected: round2(mtd + avg * remaining), daysUsed: window.length };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
