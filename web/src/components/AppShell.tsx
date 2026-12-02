import { NavLink, Outlet } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { LayoutDashboard, Layers, Server, Sparkles, ChartColumnStacked, LogOut, Moon, Sun, RefreshCw, Timer, Trash2, Briefcase } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { api, ApiError } from '../lib/api';
import { formatDateTime, relativeTime } from '../lib/format';
import { DEFAULT_REFRESH_MS, readInterval, REFRESH_OPTIONS, REFRESH_STORAGE_KEY, shouldRefresh } from '../lib/refresh';
import type { Meta } from '../lib/types';
import { ChatPanel } from './ChatPanel';

const NAV = [
  { to: '/', label: 'Resumen', icon: LayoutDashboard, end: true },
  { to: '/ambientes', label: 'Ambientes', icon: Layers },
  { to: '/inventario', label: 'Inventario', icon: Server },
  { to: '/optimizacion', label: 'Optimización', icon: Sparkles },
  { to: '/limpieza', label: 'Limpieza', icon: Trash2 },
  { to: '/gerencia', label: 'Gerencia', icon: Briefcase },
  { to: '/explorador', label: 'Explorador', icon: ChartColumnStacked },
];

function Brand() {
  return (
    <div className="flex items-center gap-3">
      <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="8" fill="var(--surface-2)" />
        <rect x="6" y="9" width="9" height="14" rx="2" fill="var(--env-qa)" />
        <rect x="16" y="9" width="5" height="14" rx="2" fill="var(--env-dev)" />
        <rect x="22" y="9" width="4" height="14" rx="2" fill="var(--accent)" />
      </svg>
      <div className="leading-tight">
        <p className="font-display font-bold tracking-tight">Consumo AWS</p>
        <p className="text-xs text-muted">Intraway</p>
      </div>
    </div>
  );
}

function ThemeToggle() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme ?? 'dark');
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('theme', theme);
    } catch {
      /* almacenamiento no disponible */
    }
  }, [theme]);
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button type="button" onClick={() => setTheme(next)} className="grid size-9 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-text" aria-label={next === 'light' ? 'Usar tema claro' : 'Usar tema oscuro'}>
      {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  );
}

function useRefreshInterval() {
  const [ms, setMs] = useState(() => {
    try {
      return readInterval(localStorage.getItem(REFRESH_STORAGE_KEY));
    } catch {
      return DEFAULT_REFRESH_MS;
    }
  });
  const update = (v: number) => {
    setMs(v);
    try {
      localStorage.setItem(REFRESH_STORAGE_KEY, String(v));
    } catch {
      /* almacenamiento no disponible */
    }
  };
  return [ms, update] as const;
}

function DataFreshness() {
  const qc = useQueryClient();
  const meta = useQuery({ queryKey: ['/api/meta'], queryFn: () => api<Meta>('/api/meta'), refetchInterval: 60_000 });
  const [now, setNow] = useState(Date.now());
  const [intervalMs, setIntervalMs] = useRefreshInterval();
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  // Momento de la última actualización vista por esta pestaña (manual o automática).
  const [lastAt, setLastAt] = useState(() => Date.now());
  const refresh = useMutation({
    mutationFn: () => api('/api/refresh', { method: 'POST' }),
    onMutate: () => setLastAt(Date.now()),
    onSettled: () => qc.invalidateQueries(),
  });
  const m = meta.data;

  // Actualización automática: cada 30 s se revisa si ya pasó el intervalo elegido. Un fallo no reintenta
  // hasta el siguiente intervalo, porque lastAt se mueve al intentar.
  useEffect(() => {
    if (m && !m.demo && !refresh.isPending && shouldRefresh({ intervalMs, lastAt, now, canRefreshAt: m.canRefreshAt })) refresh.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, intervalMs, lastAt]);

  const waitMs = m ? m.canRefreshAt - now : 0;
  const retryAt = refresh.error instanceof ApiError ? (refresh.error.body as { retryAt?: number })?.retryAt : undefined;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      {m?.demo && <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-accent-ink">Demo</span>}
      {m?.budgetExceeded && <span className="text-accent">Tope diario de consultas alcanzado: mostrando datos guardados</span>}
      <span className="hidden text-muted md:inline" title={m?.fetchedAt ? relativeTime(m.fetchedAt, now) : undefined}>
        {m?.demo ? 'Datos de ejemplo, sin conexión a AWS' : m?.fetchedAt ? `Actualizado el ${formatDateTime(m.fetchedAt)}` : 'Consultando AWS…'}
      </span>
      <label className="hidden items-center gap-1.5 sm:flex">
        <span className="sr-only">Actualización automática</span>
        <Timer className="size-3.5 text-muted" aria-hidden />
        <select
          value={intervalMs}
          onChange={(e) => setIntervalMs(Number(e.target.value))}
          className="rounded-lg border border-line bg-surface px-2 py-1"
          title="Cada cuánto se vuelven a consultar los datos de AWS"
        >
          {REFRESH_OPTIONS.map((o) => (
            <option key={o.ms} value={o.ms}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        onClick={() => refresh.mutate()}
        disabled={refresh.isPending || waitMs > 0}
        title={waitMs > 0 ? `Disponible en ${Math.ceil(waitMs / 60_000)} min` : 'Volver a consultar AWS ahora'}
        className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1 font-medium hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <RefreshCw className={clsx('size-3.5', refresh.isPending && 'animate-spin')} aria-hidden />
        <span className="sr-only sm:not-sr-only">Actualizar ahora</span>
      </button>
      {retryAt && <span className="text-muted">Podrás actualizar de nuevo {new Date(retryAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</span>}
    </div>
  );
}

export function AppShell() {
  const { user, logout } = useAuth();
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_1fr]">
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-surface px-4 py-5 lg:flex">
        <Brand />
        <nav className="mt-8 flex flex-col gap-1" aria-label="Secciones">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                clsx('flex items-center gap-3 rounded-lg px-3 py-2 font-medium transition-colors', isActive ? 'bg-surface-2 text-text' : 'text-muted hover:bg-surface-2/60 hover:text-text')
              }
            >
              {({ isActive }) => (
                <>
                  <Icon className={clsx('size-4', isActive && 'text-accent')} aria-hidden />
                  {label}
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto flex items-center justify-between gap-2 border-t border-line pt-4">
          <span className="truncate text-sm text-muted">{user}</span>
          <div className="flex">
            <ThemeToggle />
            <button type="button" onClick={logout} className="grid size-9 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-text" aria-label="Cerrar sesión">
              <LogOut className="size-4" />
            </button>
          </div>
        </div>
      </aside>

      <div className="min-w-0 pb-20 lg:pb-0">
        <header className="sticky top-0 z-20 border-b border-line bg-bg/85 backdrop-blur">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-8">
            <div className="lg:hidden">
              <Brand />
            </div>
            <DataFreshness />
            <div className="flex lg:hidden">
              <ThemeToggle />
              <button type="button" onClick={logout} className="grid size-9 place-items-center rounded-lg text-muted" aria-label="Cerrar sesión">
                <LogOut className="size-4" />
              </button>
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-8 sm:py-10">
          <Outlet />
        </main>
        <ChatPanel />
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-30 flex overflow-x-auto border-t border-line bg-surface lg:hidden" aria-label="Secciones">
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => clsx('flex min-w-[4.5rem] flex-1 flex-col items-center gap-1 py-2 text-[11px]', isActive ? 'text-accent' : 'text-muted')}>
            <Icon className="size-5" aria-hidden />
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
