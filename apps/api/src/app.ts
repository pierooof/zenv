import { join } from 'node:path';
import express, { type Router } from 'express';
import type { Logger } from 'pino';
import type { Config } from './config.ts';
import { errorHandler, HttpError } from './http/errors.ts';
import { limitRequests, requestLog, requireSameOrigin, securityHeaders } from './http/middleware.ts';

type Deps = {
  config: Pick<Config, 'appOrigin' | 'trustProxy' | 'peerIpHeader'>;
  logger: Logger;
  checkDatabase: () => Promise<unknown>;
  webDist: string;
  api: Router;
};

const json = express.json({ limit: '256kb' });
const largeJson = express.json({ limit: '1mb' });

export function createApp({ config, logger, checkDatabase, webDist, api }: Deps) {
  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');

  const { peerIpHeader } = config;
  if (peerIpHeader) {
    // Completa la cadena con quien conectó de verdad: si no es un proxy de confianza, lo anterior se ignora.
    app.use((req, _res, next) => {
      req.headers['x-forwarded-for'] = [req.headers['x-forwarded-for'], req.headers[peerIpHeader]].flat().filter(Boolean).join(', ');
      next();
    });
  }
  app.use(requestLog(logger), securityHeaders, limitRequests({ windowMs: 60_000, limit: 300 }));

  app.get('/healthz', async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      await checkDatabase();
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'error' });
    }
  });

  app.use(
    '/api',
    (_req, res, next) => {
      res.set('Cache-Control', 'no-store');
      next();
    },
    requireSameOrigin(config.appOrigin),
    // Un archivo de 256 KiB ocupa más dentro de JSON. El resto de rutas mantiene el límite pequeño.
    (req, res, next) => (/\/import(\/preview)?$/.test(req.path) ? largeJson : json)(req, res, next),
  );
  app.use('/api/v1', api);
  app.use('/api', () => {
    throw new HttpError(404, 'NOT_FOUND', 'No encontrado');
  });

  // Vite pone un hash en el nombre de cada archivo de assets, así que nunca cambian.
  app.use('/assets', express.static(join(webDist, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
  app.use(express.static(webDist, { index: false }));
  app.get('/{*path}', (_req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.sendFile('index.html', { root: webDist, cacheControl: false });
  });

  app.use(errorHandler(logger));
  return app;
}
