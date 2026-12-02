import { createContext, useContext, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, useLocation } from 'react-router-dom';
import { api, UnauthorizedError } from './api';

interface AuthValue {
  user: string | null;
  loading: boolean;
  login(user: string, password: string): Promise<void>;
  logout(): Promise<void>;
}
const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const me = useQuery({
    queryKey: ['me'],
    queryFn: () => api<{ user: string }>('/api/auth/me').catch((e) => (e instanceof UnauthorizedError ? null : Promise.reject(e))),
    staleTime: Infinity,
    retry: false,
  });
  const value: AuthValue = {
    user: me.data?.user ?? null,
    loading: me.isLoading,
    async login(user, password) {
      const r = await api<{ user: string }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ user, password }) });
      qc.setQueryData(['me'], r);
    },
    async logout() {
      await api('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
      // Primero se marca la sesión como cerrada (RequireAuth redirige) y luego se descarta el resto de datos.
      qc.setQueryData(['me'], null);
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
    },
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(AuthContext);
  if (!v) throw new Error('useAuth fuera de AuthProvider');
  return v;
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <div className="grid min-h-dvh place-items-center text-muted">Cargando…</div>;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  return <>{children}</>;
}
