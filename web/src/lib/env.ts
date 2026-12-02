/** Color de cada ambiente normalizado (ver server/src/domain/environments.ts). */
export const ENV_ORDER = ['Producción', 'QA', 'Desarrollo', 'Sin etiqueta'];
const ENV_VARS: Record<string, string> = {
  Producción: 'var(--env-prod)',
  QA: 'var(--env-qa)',
  Desarrollo: 'var(--env-dev)',
  'Sin etiqueta': 'var(--env-none)',
};
const EXTRA = ['#f5b841', '#ff9f6b', '#7ad3e8', '#e88ac8', '#a8d672'];

export function envColor(name: string, i = 0): string {
  return ENV_VARS[name] ?? EXTRA[i % EXTRA.length];
}
export const sortEnvs = (names: string[]) =>
  [...names].sort((a, b) => (ENV_ORDER.indexOf(a) + 100 * +(ENV_ORDER.indexOf(a) < 0)) - (ENV_ORDER.indexOf(b) + 100 * +(ENV_ORDER.indexOf(b) < 0)));

/** Paleta de series para gráficos por categoría (servicios, proyectos…). */
export const SERIES = ['#5eb1ff', '#b48cff', '#3fd0a4', '#f5b841', '#ff9f6b', '#7ad3e8', '#e88ac8', '#a8d672', '#6b7790'];
