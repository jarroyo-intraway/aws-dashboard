import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { ApiError } from '../lib/api';

const STRATA = [
  { label: 'QA', w: 52, color: 'var(--env-qa)' },
  { label: 'Desarrollo', w: 12, color: 'var(--env-dev)' },
  { label: 'Sin etiqueta', w: 36, color: 'var(--env-none)', hatch: true },
];

function errorText(err: unknown): string {
  if (err instanceof ApiError && err.status === 401) return 'Usuario o contraseña incorrectos.';
  if (err instanceof ApiError && err.status === 429) return 'Demasiados intentos. Espera unos minutos y vuelve a probar.';
  return 'No se pudo conectar con el servidor. Revisa tu conexión y vuelve a intentarlo.';
}

export default function Login() {
  const { user, login } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  const [form, setForm] = useState({ user: '', password: '' });
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const next = params.get('next')?.startsWith('/') ? params.get('next')! : '/';

  if (user) return <Navigate to={next} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      await login(form.user, form.password);
      navigate(next, { replace: true });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(26rem,1fr)_1.25fr]">
      <main className="flex flex-col justify-center px-6 py-12 sm:px-12">
        <div className="mx-auto w-full max-w-sm">
          <svg viewBox="0 0 32 32" className="size-10" aria-hidden>
            <rect width="32" height="32" rx="8" fill="var(--surface-2)" />
            <rect x="6" y="9" width="9" height="14" rx="2" fill="var(--env-qa)" />
            <rect x="16" y="9" width="5" height="14" rx="2" fill="var(--env-dev)" />
            <rect x="22" y="9" width="4" height="14" rx="2" fill="var(--accent)" />
          </svg>
          <h1 className="mt-8 font-display text-4xl font-bold tracking-tight">Consumo AWS</h1>
          <p className="mt-2 text-muted">Ingresa con tu usuario del equipo para ver recursos y gasto por ambiente.</p>

          <form onSubmit={onSubmit} className="mt-10 space-y-5" noValidate>
            <label className="block">
              <span className="text-sm font-medium">Usuario</span>
              <input
                autoComplete="username"
                required
                value={form.user}
                onChange={(e) => setForm({ ...form, user: e.target.value })}
                className="mt-1.5 block w-full rounded-xl border border-line bg-surface px-4 py-3 outline-none transition-colors focus:border-accent"
              />
            </label>
            <label className="block">
              <span className="text-sm font-medium">Contraseña</span>
              <input
                type="password"
                autoComplete="current-password"
                required
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="mt-1.5 block w-full rounded-xl border border-line bg-surface px-4 py-3 outline-none transition-colors focus:border-accent"
              />
            </label>
            {error && (
              <p role="alert" className="rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={pending || !form.user || !form.password}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 font-semibold text-accent-ink transition-opacity disabled:opacity-50"
            >
              {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {pending ? 'Ingresando…' : 'Ingresar'}
            </button>
          </form>
        </div>
      </main>

      <aside className="relative hidden overflow-hidden border-l border-line bg-surface lg:flex lg:flex-col lg:justify-end lg:p-14" aria-hidden>
        <div className="space-y-3">
          {STRATA.map((s, i) => (
            <motion.div
              key={s.label}
              initial={reduce ? false : { scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ duration: 0.9, delay: 0.15 + i * 0.12, ease: [0.22, 1, 0.36, 1] }}
              style={{ width: `${s.w + 40}%`, backgroundColor: s.color, transformOrigin: 'left' }}
              className={`h-16 rounded-2xl ${s.hatch ? 'hatch' : ''}`}
            />
          ))}
        </div>
        <p className="mt-10 max-w-md font-display text-3xl font-semibold leading-tight tracking-tight">
          Qué está encendido en la cuenta, cuánto cuesta y en qué ambiente vive.
        </p>
        <ul className="mt-6 flex gap-6 text-sm text-muted">
          {STRATA.map((s) => (
            <li key={s.label} className="flex items-center gap-2">
              <span className={`size-2.5 rounded-full ${s.hatch ? 'hatch' : ''}`} style={{ backgroundColor: s.color }} />
              {s.label}
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
