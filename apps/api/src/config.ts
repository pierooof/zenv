import { readFileSync } from 'node:fs';
import { z } from 'zod';

const secretFile = z.string().min(1).transform((path, ctx) => {
  try {
    const content = readFileSync(path, 'utf8').trim();
    if (content) return content;
    ctx.addIssue({ code: 'custom', message: 'el archivo está vacío' });
  } catch {
    ctx.addIssue({ code: 'custom', message: 'no se puede leer el archivo' });
  }
  return z.NEVER;
});

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']),
    PORT: z.coerce.number().int().min(0).max(65535).default(3000),
    APP_ORIGIN: z
      .string()
      .refine((url) => /^https?:/.test(url) && URL.canParse(url) && new URL(url).origin === url, {
        message: 'debe ser un origen http(s), sin ruta ni barra final',
      }),
    DATABASE_URL_FILE: secretFile,
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    LOG_LEVEL: z.enum(['silent', 'fatal', 'error', 'warn', 'info', 'debug']).default('info'),
  })
  .refine((env) => env.NODE_ENV !== 'production' || env.APP_ORIGIN.startsWith('https://'), {
    path: ['APP_ORIGIN'],
    message: 'debe usar https en producción',
  })
  .transform((env) => ({
    port: env.PORT,
    // Fuera de producción solo escucha en esta máquina; en el contenedor, en todas sus interfaces.
    host: env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1',
    appOrigin: env.APP_ORIGIN,
    databaseUrl: env.DATABASE_URL_FILE,
    trustProxy: env.TRUST_PROXY,
    logLevel: env.LOG_LEVEL,
  }));

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const result = schema.safeParse(env);
  if (result.success) return result.data;
  // Solo nombres y motivos: el valor recibido podría ser un secreto.
  const problems = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
  throw new Error(`Configuración no válida:\n${problems.join('\n')}`);
}
