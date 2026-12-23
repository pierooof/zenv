import type { ErrorCode, ErrorResponse } from '@zenv/shared';
import type { NextFunction, Request, Response } from 'express';
import type { Logger } from 'pino';
import { ZodError } from 'zod';

export class HttpError extends Error {
  status: number;
  code: ErrorCode;
  details: ErrorResponse['error']['details'];

  constructor(
    status: number,
    code: ErrorCode,
    message: string,
    details?: ErrorResponse['error']['details'],
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function toHttpError(error: unknown): HttpError | undefined {
  if (error instanceof HttpError) return error;
  if (error instanceof ZodError) {
    const details = error.issues.map((i) => ({ path: i.path.join('.'), code: String((i.code === 'custom' && i.params?.['code']) || i.code) }));
    return new HttpError(400, 'VALIDATION_ERROR', 'Los datos enviados no son válidos', details);
  }
  // Errores de cliente de Express y body-parser. Su mensaje puede citar el cuerpo recibido.
  const status = error instanceof Error && 'status' in error ? error.status : undefined;
  if (status === 413) {
    return new HttpError(413, 'PAYLOAD_TOO_LARGE', 'La petición es demasiado grande');
  }
  if (status === 404) return new HttpError(404, 'NOT_FOUND', 'No encontrado');
  if (typeof status === 'number' && status >= 400 && status < 500) {
    return new HttpError(400, 'VALIDATION_ERROR', 'La petición no es válida');
  }
  return undefined;
}

export function errorHandler(logger: Logger) {
  return (error: unknown, _req: Request, res: Response, next: NextFunction) => {
    const requestId: string = res.locals['requestId'];
    let httpError = toHttpError(error);
    if (!httpError) {
      // El mensaje puede contener datos del usuario; tipo y pila bastan para localizar el fallo.
      const stack = error instanceof Error ? error.stack?.match(/^ {4}at .*$/gm) : undefined;
      logger.error({ requestId, errorName: error instanceof Error ? error.name : typeof error, stack }, 'error no controlado');
      httpError = new HttpError(500, 'INTERNAL_ERROR', 'Se ha producido un error interno');
    }
    if (res.headersSent) return next(error);
    const { status, code, message, details } = httpError;
    const body: ErrorResponse = { error: { code, message, ...(details && { details }) }, requestId };
    res.status(status).json(body);
  };
}
