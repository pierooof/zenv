import { randomUUID } from 'node:crypto';
import type { Request, RequestHandler, Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import type { Logger } from 'pino';
import { HttpError } from './errors.ts';

export function requestLog(logger: Logger): RequestHandler {
  return (req, res, next) => {
    const requestId = randomUUID();
    const start = performance.now();
    res.locals['requestId'] = requestId;
    res.setHeader('X-Request-Id', requestId);
    res.on('close', () => {
      // Solo la ruta declarada, nunca la URL ni baseUrl: podrían llevar datos del usuario.
      const route: string = req.route?.path ?? 'sin ruta';
      logger.info(
        { requestId, method: req.method, route, status: res.statusCode, ms: Math.round(performance.now() - start) },
        'petición',
      );
    });
    next();
  };
}

export const securityHeaders = helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'none'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      objectSrc: ["'none'"],
    },
  },
  xFrameOptions: { action: 'deny' },
});

type Limit = { windowMs: number; limit: number; key?: (req: Request, res: Response) => string; onlyFailures?: boolean };

// shortcut: contadores en memoria, pasar a un almacén compartido si hay más de una instancia.
export const limitRequests = ({ windowMs, limit, key, onlyFailures = false }: Limit): RequestHandler =>
  rateLimit({
    windowMs,
    limit,
    skipSuccessfulRequests: onlyFailures,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    ...(key && { keyGenerator: key }),
    handler: (_req, _res, next) =>
      next(new HttpError(429, 'RATE_LIMITED', 'Demasiadas peticiones. Inténtalo más tarde')),
  });

const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Protección CSRF: las escrituras deben venir de nuestro origen y, si llevan cuerpo, ser JSON. */
export function requireSameOrigin(appOrigin: string): RequestHandler {
  return (req, _res, next) => {
    if (safeMethods.has(req.method)) return next();
    if (req.get('origin') !== appOrigin) {
      return next(new HttpError(403, 'ORIGIN_REJECTED', 'Origen no permitido'));
    }
    if (req.get('content-length') !== '0' && req.is('application/json') === false) {
      return next(new HttpError(400, 'VALIDATION_ERROR', 'El contenido debe ser JSON'));
    }
    next();
  };
}
