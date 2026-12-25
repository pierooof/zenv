import { readFileSync, statSync } from 'node:fs';
import { z } from 'zod';
import { keyringSchema } from './modules/crypto/index.ts';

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

/** Archivo con una clave: además, solo puede leerlo su propietario. */
const keyFile = z
  .string()
  .superRefine((path, ctx) => {
    const mode = statSync(path, { throwIfNoEntry: false })?.mode ?? 0;
    if (mode & 0o077) {
      ctx.addIssue({ code: 'custom', message: 'otros usuarios pueden leer el archivo; usa chmod 400' });
    }
  })
  .pipe(secretFile);

const key256 = z.base64().transform((text, ctx) => {
  const key = Buffer.from(text, 'base64');
  if (key.length === 32) return key;
  ctx.addIssue({ code: 'custom', message: 'la clave debe tener 32 bytes en base64' });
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
    JWT_KEY_FILE: keyFile.pipe(key256),
    KEYRING_FILE: keyFile.pipe(keyringSchema),
    RESEND_API_KEY_FILE: secretFile.optional(),
    SMTP_HOST: z.string().min(1).optional(),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_USER: z.string().min(1).optional(),
    SMTP_PASSWORD_FILE: secretFile.optional(),
    MAIL_FROM: z.string().min(3),
    REGISTRATION_ENABLED: z.stringbool().default(false),
    DEMO_MODE: z.stringbool().default(false),
    DEMO_LOGIN_ENABLED: z.stringbool().default(false),
    // Número de proxies o, si se puede llegar a la aplicación sin pasar por todos, sus redes.
    TRUST_PROXY: z
      .union([z.string().regex(/^\d+$/).transform(Number), z.string().transform((list) => list.split(','))])
      .default(0),
    // Para plataformas que entregan X-Forwarded-For tal como llega y la IP de la conexión en otra cabecera.
    PEER_IP_HEADER: z.string().toLowerCase().optional(),
    LOG_LEVEL: z.enum(['silent', 'fatal', 'error', 'warn', 'info', 'debug']).default('info'),
  })
  .refine((env) => env.NODE_ENV !== 'production' || env.APP_ORIGIN.startsWith('https://'), {
    path: ['APP_ORIGIN'],
    message: 'debe usar https en producción',
  })
  .refine((env) => env.RESEND_API_KEY_FILE || env.SMTP_HOST, {
    path: ['SMTP_HOST'],
    message: 'indica un servidor SMTP o RESEND_API_KEY_FILE',
  })
  .transform((env) => ({
    port: env.PORT,
    // Fuera de producción solo escucha en esta máquina; en el contenedor, en todas sus interfaces.
    host: env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1',
    appOrigin: env.APP_ORIGIN,
    databaseUrl: env.DATABASE_URL_FILE,
    jwtKey: env.JWT_KEY_FILE,
    keyring: env.KEYRING_FILE,
    resendKey: env.RESEND_API_KEY_FILE,
    smtp: {
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      user: env.SMTP_USER,
      password: env.SMTP_PASSWORD_FILE,
      requireTls: env.NODE_ENV === 'production',
    },
    mailFrom: env.MAIL_FROM,
    registrationEnabled: env.REGISTRATION_ENABLED,
    demoMode: env.DEMO_MODE,
    demoLoginEnabled: env.DEMO_LOGIN_ENABLED,
    trustProxy: env.TRUST_PROXY,
    peerIpHeader: env.PEER_IP_HEADER,
    logLevel: env.LOG_LEVEL,
  }));

export type Config = z.infer<typeof schema>;

export const loadConfig = (env: NodeJS.ProcessEnv): Config => parseEnv(schema, env);

/** Lo mínimo para las órdenes de servidor, que usan el rol zenv_ops. */
export const loadOpsConfig = (env: NodeJS.ProcessEnv) =>
  parseEnv(z.object({ OPS_DATABASE_URL_FILE: secretFile, KEYRING_FILE: keyFile.pipe(keyringSchema) }), env);

export const readKeyring = (path: string) => parseEnv(z.object({ KEYRING_FILE: keyFile.pipe(keyringSchema) }), { KEYRING_FILE: path }).KEYRING_FILE;

function parseEnv<T extends z.ZodType>(envSchema: T, env: NodeJS.ProcessEnv): z.output<T> {
  // Docker Compose pasa como texto vacío las variables opcionales sin definir.
  const defined = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ''));
  const result = envSchema.safeParse(defined);
  if (result.success) return result.data;
  // Solo nombres y motivos: el valor recibido podría ser un secreto.
  const problems = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
  throw new Error(`Configuración no válida:\n${problems.join('\n')}`);
}
