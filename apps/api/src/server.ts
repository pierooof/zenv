import { fileURLToPath } from 'node:url';
import { pino } from 'pino';
import { createApi } from './api.ts';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { createDb } from './db.ts';
import { assertKeyringComplete } from './modules/crypto/rotation.ts';
import { createMailer } from './mailer.ts';

function readConfig() {
  try {
    return loadConfig(process.env);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : 'Error de configuración'}\n`);
    process.exit(1);
  }
}

const config = readConfig();
const logger = pino({ level: config.logLevel });
const db = createDb(config.databaseUrl);

try {
  await assertKeyringComplete(db, config.keyring);
} catch (error) {
  // Los errores de Prisma pueden citar la conexión; solo se muestra el nuestro.
  const reason = error instanceof Error && error.constructor === Error ? error.message : 'no se pudo consultar la base de datos';
  logger.fatal({ reason }, 'no se puede arrancar');
  process.exit(1);
}

const app = createApp({
  config,
  logger,
  checkDatabase: () => db.$queryRaw`SELECT 1`,
  webDist: fileURLToPath(new URL('../../web/dist', import.meta.url)),
  api: createApi({ config, db, logger, mailer: createMailer(config) }).router,
});

const server = app.listen(config.port, config.host, (error) => {
  if (error) {
    logger.fatal({ code: (error as NodeJS.ErrnoException).code }, 'no se pudo abrir el puerto');
    process.exit(1);
  }
  logger.info({ port: config.port }, 'servidor iniciado');
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close(async () => {
      await db.$disconnect();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  });
}
