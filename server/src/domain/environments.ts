export const UNTAGGED = 'Sin etiqueta';

const RULES: Array<[RegExp, string]> = [
  [/^(dev|development|desarrollo)$/i, 'Desarrollo'],
  [/^(qa|iw-qa-\d+)$/i, 'QA'],
  [/^(production|prod|produccion|producción)$/i, 'Producción'],
];

export function normalizeEnvironment(raw: string): string {
  const v = raw.trim();
  if (!v) return UNTAGGED;
  for (const [re, name] of RULES) if (re.test(v)) return name;
  return v;
}

/** Valores de los tags `Environment` y `environment` (sin el prefijo `Key$`). */
export function resolveEnvironment(upper: string, lower: string): string {
  return normalizeEnvironment(upper.trim() ? upper : lower);
}
