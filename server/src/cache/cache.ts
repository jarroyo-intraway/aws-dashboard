export interface Cached<T> { value: T; fetchedAt: number }
export interface GetOptions { force?: boolean; staleOnError?: (err: unknown) => boolean }

export interface Cache {
  get<T>(key: string, ttlMs: number, loader: () => Promise<T>, opts?: GetOptions): Promise<Cached<T>>;
  invalidateAll(): void;
  markForced(): void;
  lastForcedAt(): number;
  /** Antigüedad de los datos vigentes (ignora vencidos e invalidados). */
  oldestFetchedAt(): number | null;
  size(): number;
}

interface Entry { value: unknown; fetchedAt: number; stale: boolean; ttlMs: number; accessedAt: number }

export function createCache(opts: { now?: () => number } = {}): Cache {
  const now = opts.now ?? Date.now;
  const entries = new Map<string, Entry>();
  const inflight = new Map<string, Promise<Cached<unknown>>>();
  let forcedAt = 0;

  // Libera entradas que nadie pidió en más del doble de su TTL (las claves incluyen fechas y crecen cada día).
  // Las que se siguen pidiendo se conservan aunque venzan: son el respaldo cuando AWS falla o se agota el tope.
  const evict = () => {
    for (const [k, e] of entries) if (now() - e.accessedAt > 2 * e.ttlMs) entries.delete(k);
  };

  return {
    size: () => entries.size,
    async get<T>(key: string, ttlMs: number, loader: () => Promise<T>, o: GetOptions = {}) {
      const touched = entries.get(key);
      if (touched) touched.accessedAt = now();
      evict();
      const hit = entries.get(key);
      if (hit && !hit.stale && !o.force && now() - hit.fetchedAt < ttlMs) {
        return { value: hit.value as T, fetchedAt: hit.fetchedAt };
      }
      const pending = inflight.get(key);
      if (pending) return pending as Promise<Cached<T>>;
      const p = (async () => {
        try {
          const value = await loader();
          const fetchedAt = now();
          entries.set(key, { value, fetchedAt, stale: false, ttlMs, accessedAt: fetchedAt });
          return { value, fetchedAt };
        } catch (err) {
          if (hit && o.staleOnError?.(err)) return { value: hit.value as T, fetchedAt: hit.fetchedAt };
          throw err;
        } finally {
          inflight.delete(key);
        }
      })();
      inflight.set(key, p);
      return p;
    },
    invalidateAll() {
      for (const e of entries.values()) e.stale = true;
    },
    markForced() {
      forcedAt = now();
    },
    lastForcedAt: () => forcedAt,
    oldestFetchedAt() {
      let min: number | null = null;
      for (const e of entries.values()) {
        if (e.stale || now() - e.fetchedAt >= e.ttlMs) continue;
        if (min === null || e.fetchedAt < min) min = e.fetchedAt;
      }
      return min;
    },
  };
}
