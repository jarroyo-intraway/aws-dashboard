/** Cliente mínimo para APIs compatibles con OpenAI (Groq por defecto; OpenRouter, Together, etc. también sirven). */
export interface LlmConfig { apiKey: string; baseUrl: string; model: string; provider: string }
export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }

export class LlmError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
    this.name = 'LlmError';
  }
}

export function providerFromUrl(baseUrl: string): string {
  try {
    const labels = new URL(baseUrl).hostname.split('.');
    return labels.length > 1 ? labels.at(-2)! : labels[0];
  } catch {
    return 'llm';
  }
}

export function createLlmClient(cfg: LlmConfig, fetchImpl: typeof fetch = fetch) {
  return {
    async complete(messages: ChatMessage[]): Promise<string> {
      let res: Response;
      try {
        res = await fetchImpl(`${cfg.baseUrl.replace(/\/$/, '')}/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.apiKey}` },
          body: JSON.stringify({ model: cfg.model, messages, temperature: 0.2, max_tokens: 1200 }),
          signal: AbortSignal.timeout(30_000),
        });
      } catch {
        throw new LlmError('No se pudo conectar con el proveedor de IA');
      }
      if (res.status === 401 || res.status === 403) throw new LlmError('La clave de la IA no es válida o no tiene acceso', res.status);
      if (res.status === 429) throw new LlmError('Se alcanzó el límite de uso del proveedor de IA. Espera un momento y vuelve a intentarlo', res.status);
      if (res.status === 404) throw new LlmError(`El modelo ${cfg.model} no está disponible: ajusta la variable LLM_MODEL`, res.status);
      if (!res.ok) throw new LlmError(`El proveedor de IA respondió con error ${res.status}`, res.status);
      const body = (await res.json().catch(() => ({}))) as { choices?: { message?: { content?: string } }[] };
      const text = body.choices?.[0]?.message?.content?.trim();
      if (!text) throw new LlmError('La IA no devolvió respuesta');
      return text;
    },
  };
}
