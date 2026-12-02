const H = 3_600_000;
export const DEFAULT_REFRESH_MS = 12 * H;
export const REFRESH_OPTIONS = [
  { ms: 0, label: 'Manual' },
  { ms: H, label: 'Cada 1 hora' },
  { ms: 6 * H, label: 'Cada 6 horas' },
  { ms: 12 * H, label: 'Cada 12 horas' },
];
export const REFRESH_STORAGE_KEY = 'refreshInterval';

export function readInterval(raw: string | null): number {
  const n = Number(raw);
  return raw !== null && REFRESH_OPTIONS.some((o) => o.ms === n) ? n : DEFAULT_REFRESH_MS;
}

/**
 * ¿Toca pedir datos nuevos a AWS? Solo si está activo y pasó el intervalo desde la última
 * actualización de esta pestaña (y el servidor lo permite).
 */
export function shouldRefresh(p: { intervalMs: number; lastAt: number; now: number; canRefreshAt?: number }): boolean {
  if (!p.intervalMs) return false;
  if (p.canRefreshAt && p.now < p.canRefreshAt) return false;
  return p.now - p.lastAt >= p.intervalMs;
}
