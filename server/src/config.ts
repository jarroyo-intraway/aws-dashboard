export interface Config {
  port: number;
  jwtSecret: string;
  users: string;
  awsConfigured: boolean;
  region: string;
  isProd: boolean;
  webDist: string;
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const isProd = env.NODE_ENV === 'production';
  if (isProd && !env.JWT_SECRET) throw new Error('JWT_SECRET es obligatorio en producción');
  return {
    port: Number(env.PORT) || 3000,
    jwtSecret: env.JWT_SECRET || 'dev-insecure-secret-change-me-0000000000',
    users: env.AUTH_USERS || '',
    awsConfigured: Boolean(env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY),
    region: env.AWS_DEFAULT_REGION || env.AWS_REGION || 'us-east-1',
    isProd,
    webDist: env.WEB_DIST || new URL('../../web/dist', import.meta.url).pathname,
  };
}
