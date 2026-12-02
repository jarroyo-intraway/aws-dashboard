export interface LoginLimiter {
  /** Registra un intento fallido; devuelve true si la IP ya está bloqueada. */
  hit(ip: string): boolean;
  blocked(ip: string): boolean;
  reset(ip: string): void;
  size(): number;
}

export function createLoginLimiter(opts: { max: number; windowMs: number; now?: () => number }): LoginLimiter {
  const now = opts.now ?? Date.now;
  const attempts = new Map<string, number[]>();
  const recent = (ip: string) => {
    const list = (attempts.get(ip) ?? []).filter((t) => now() - t < opts.windowMs);
    attempts.set(ip, list);
    return list;
  };
  // Descarta IPs sin intentos vigentes para que IPs falsas no hagan crecer la memoria.
  const sweep = () => {
    for (const [ip, list] of attempts) if (!list.some((t) => now() - t < opts.windowMs)) attempts.delete(ip);
  };
  return {
    blocked: (ip) => recent(ip).length >= opts.max,
    size: () => attempts.size,
    hit(ip) {
      sweep();
      const list = recent(ip);
      if (list.length >= opts.max) return true;
      list.push(now());
      return false;
    },
    reset: (ip) => void attempts.delete(ip),
  };
}
