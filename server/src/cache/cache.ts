export interface Cached<T> { value: T; fetchedAt: number }
export interface GetOptions { force?: boolean; staleOnError?: (err: unknown) => boolean }

export interface Cache {
  get<T>(key: string, ttlMs: number, loader: () => Promise<T>, opts?: GetOptions): Promise<Cached<T>>;
  invalidateAll(): void;
  markForced(): void;
  lastForcedAt(): number;
  oldestFetchedAt(): number | null;
}

interface Entry { value: unknown; fetchedAt: number; stale: boolean }

export function createCache(opts: { now?: () => number } = {}): Cache {
  const now = opts.now ?? Date.now;
  const entries = new Map<string, Entry>();
  const inflight = new Map<string, Promise<Cached<unknown>>>();
  let forcedAt = 0;

  return {
    async get<T>(key: string, ttlMs: number, loader: () => Promise<T>, o: GetOptions = {}) {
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
          entries.set(key, { value, fetchedAt, stale: false });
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
      for (const e of entries.values()) if (min === null || e.fetchedAt < min) min = e.fetchedAt;
      return min;
    },
  };
}
