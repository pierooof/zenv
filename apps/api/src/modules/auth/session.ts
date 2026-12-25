import { isDemo } from '@zenv/shared';
import { parseCookie } from 'cookie';
import type { Request, Response } from 'express';
import { jwtVerify, SignJWT } from 'jose';
import { z } from 'zod';
import type { Deps, RequestMeta } from '../../deps.ts';
import type { Prisma } from '../../generated/prisma/client.ts';
import { HttpError } from '../../http/errors.ts';

const COOKIE = '__Host-zenv_session';
const MAX_AGE_MS = 7 * 24 * 3600_000;
const IDLE_MS = 24 * 3600_000;
const TOUCH_MS = 5 * 60_000;
const REAUTH_MS = 10 * 60_000;
const cookieOptions = { httpOnly: true, secure: true, sameSite: 'strict', path: '/' } as const;
const claims = z.object({ sub: z.uuid(), sid: z.uuid() });

export type Session = { id: string; userId: string; reauthenticatedAt: Date };

export async function startSession(
  { config }: Pick<Deps, 'config'>,
  tx: Prisma.TransactionClient,
  req: Request,
  res: Response,
  userId: string,
  meta: RequestMeta,
) {
  const expiresAt = new Date(Date.now() + MAX_AGE_MS);
  const { id } = await tx.session.create({
    data: { userId, expiresAt, ip: meta.ip, userAgent: req.get('user-agent')?.slice(0, 300) ?? null },
  });
  const jwt = await new SignJWT({ sid: id })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuer('zenv')
    .setAudience(config.appOrigin)
    .setIssuedAt()
    .setExpirationTime(expiresAt)
    .sign(config.jwtKey);
  res.cookie(COOKIE, jwt, { ...cookieOptions, maxAge: MAX_AGE_MS });
}

export const clearSessionCookie = (res: Response) => res.clearCookie(COOKIE, cookieOptions);

export async function authenticate({ config, db }: Pick<Deps, 'config' | 'db'>, req: Request): Promise<Session> {
  const unauthenticated = new HttpError(401, 'UNAUTHENTICATED', 'Inicia sesión para continuar');
  const jwt = parseCookie(req.get('cookie') ?? '')[COOKIE];
  if (!jwt) throw unauthenticated;
  const { sub, sid } = await jwtVerify(jwt, config.jwtKey, {
    algorithms: ['HS256'],
    issuer: 'zenv',
    audience: config.appOrigin,
  }).then(
    ({ payload }) => claims.parse(payload),
    () => {
      throw unauthenticated;
    },
  );

  if (isDemo(sub) && !config.demoLoginEnabled) throw unauthenticated;

  const now = Date.now();
  const session = await db.session.findFirst({
    where: {
      id: sid,
      userId: sub,
      revokedAt: null,
      expiresAt: { gt: new Date(now) },
      lastSeenAt: { gt: new Date(now - IDLE_MS) },
      user: { deletedAt: null },
    },
  });
  if (!session) throw unauthenticated;
  // updateMany: la sesión pudo borrarse entre la lectura y esta escritura.
  if (now - session.lastSeenAt.getTime() > TOUCH_MS) {
    await db.session.updateMany({ where: { id: sid }, data: { lastSeenAt: new Date(now) } });
  }
  return session;
}

export function requireRecentPassword(session: Session) {
  // Sin esto, los 10 minutos posteriores a entrar valdrían como contraseña reciente.
  if (isDemo(session.userId)) {
    throw new HttpError(403, 'DEMO_READ_ONLY', 'Zenv pide aquí la contraseña del usuario, y la demo no tiene');
  }
  if (Date.now() - session.reauthenticatedAt.getTime() > REAUTH_MS) {
    throw new HttpError(403, 'REAUTH_REQUIRED', 'Vuelve a introducir tu contraseña');
  }
}

export const revokeSessions = (tx: Prisma.TransactionClient, userId: string, exceptId?: string) =>
  tx.session.updateMany({
    where: { userId, revokedAt: null, ...(exceptId && { id: { not: exceptId } }) },
    data: { revokedAt: new Date() },
  });
