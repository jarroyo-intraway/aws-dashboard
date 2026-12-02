import { providerFromUrl, type LlmConfig } from './ai/llm.js';

export interface Config {
  port: number;
  jwtSecret: string;
  users: string;
  awsConfigured: boolean;
  region: string;
  isProd: boolean;
  webDist: string;
  llm: LlmConfig;
}

// llama-3.3-70b-versatile se apagó el 2026-08-16; Groq recomienda gpt-oss-120b como reemplazo.
export const DEFAULT_MODEL = 'openai/gpt-oss-120b';

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const isProd = env.NODE_ENV === 'production';
  if (isProd && !env.JWT_SECRET) throw new Error('JWT_SECRET es obligatorio en producción');
  const baseUrl = env.LLM_BASE_URL || 'https://api.groq.com/openai/v1';
  return {
    port: Number(env.PORT) || 3000,
    jwtSecret: env.JWT_SECRET || 'dev-insecure-secret-change-me-0000000000',
    users: env.AUTH_USERS || '',
    awsConfigured: Boolean(env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY),
    region: env.AWS_DEFAULT_REGION || env.AWS_REGION || 'us-east-1',
    isProd,
    webDist: env.WEB_DIST || new URL('../../web/dist', import.meta.url).pathname,
    llm: {
      apiKey: env.GROQ_API_KEY || env.LLM_API_KEY || '',
      baseUrl,
      model: env.LLM_MODEL || DEFAULT_MODEL,
      provider: providerFromUrl(baseUrl),
    },
  };
}
