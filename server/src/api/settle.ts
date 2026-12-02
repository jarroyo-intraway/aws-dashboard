import type { Section } from '../sources/types.js';
import { BudgetExceededError } from '../cache/budget.js';

export function errorMessage(err: unknown): string {
  if (err instanceof BudgetExceededError) return err.message;
  const name = (err as { name?: string })?.name ?? '';
  if (/AccessDenied|UnauthorizedOperation/i.test(name) || /not authorized/i.test(String((err as Error)?.message))) {
    return 'Sin permisos para consultar esta fuente en AWS';
  }
  return 'No se pudo obtener la información de AWS';
}

export async function settle<T>(p: Promise<T>): Promise<Section<T>> {
  try {
    return { data: await p };
  } catch (err) {
    console.error('[api]', (err as Error)?.name, (err as Error)?.message);
    return { error: errorMessage(err) };
  }
}
