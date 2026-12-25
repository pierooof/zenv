import {
  DEMO_USER_ID,
  emailSchema,
  loginSchema,
  publicConfigSchema,
  reauthenticateSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from '@zenv/shared';
import type { Request, Response } from 'express';
import type { Deps } from '../../deps.ts';
import { HttpError } from '../../http/errors.ts';
import { limitRequests } from '../../http/middleware.ts';
import type { Routes } from '../../http/route.ts';
import { sendInBackground } from '../../mailer.ts';
import { audit } from '../audit/index.ts';
import { hashPassword, verifyPassword } from './password.ts';
import { clearSessionCookie, revokeSessions, type Session, startSession } from './session.ts';
import { consumeToken, findTokenUser, issueUserToken } from './tokens.ts';

export { hashPassword, verifyPassword } from './password.ts';
export { hashToken, invalidToken, newToken } from './tokens.ts';
export { clearSessionCookie, requireRecentPassword, revokeSessions, type Session } from './session.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const wrongCredentials = () => new HttpError(401, 'INVALID_CREDENTIALS', 'Correo o contraseña incorrectos');

export function assertPasswordAllowed(password: string, email: string) {
  if (password.toLowerCase().includes(email)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'La contraseña no puede contener tu correo', [
      { path: 'password', code: 'contains_email' },
    ]);
  }
}

function accountKey(req: Request, res: Response) {
  const session: Session | undefined = res.locals['session'];
  const { email, token } = (req.body ?? {}) as Record<string, unknown>;
  return session?.userId ?? String(email ?? token ?? '').trim().toLowerCase().slice(0, 254);
}

/** Límites compartidos por todo lo que comprueba una contraseña. */
export function createPasswordLimits() {
  const byIp = limitRequests({ windowMs: 15 * MINUTE, limit: 10, onlyFailures: true });
  return [byIp, limitRequests({ windowMs: 15 * MINUTE, limit: 20, key: accountKey, onlyFailures: true })];
}

/** Correo con un enlace para fijar una contraseña nueva. */
export async function sendPasswordLink(deps: Deps, user: { id: string; email: string }, ttlMs: number) {
  const token = await issueUserToken(deps.db, user.id, 'RESET_PASSWORD', ttlMs);
  return {
    to: user.email,
    subject: 'Elige una contraseña nueva para Zenv',
    text: `Abre este enlace para elegir tu contraseña:\n\n${deps.config.appOrigin}/restablecer#token=${token}\n\nSolo funciona una vez y caduca pronto. Si no lo has pedido tú, ignora este mensaje.\n`,
  };
}

export function authRoutes(deps: Deps, routes: Routes, passwordLimits: ReturnType<typeof createPasswordLimits>) {
  const { config, db, logger, mailer } = deps;
  const emailLimits = [
    limitRequests({ windowMs: HOUR, limit: 5 }),
    limitRequests({
      windowMs: HOUR,
      limit: 5,
      key: (req) => String((req.body as { email?: unknown } | undefined)?.email).trim().toLowerCase().slice(0, 254),
    }),
  ];

  async function sendVerification(user: { id: string; email: string }) {
    const token = await issueUserToken(db, user.id, 'VERIFY_EMAIL', DAY);
    sendInBackground(mailer, logger, {
      to: user.email,
      subject: 'Confirma tu correo en Zenv',
      text: `Abre este enlace y escribe tu contraseña para activar la cuenta:\n\n${config.appOrigin}/verificar#token=${token}\n\nCaduca en 24 horas. Si no has creado esta cuenta, ignora este mensaje.\n`,
    });
  }

  routes.open({ method: 'get', path: '/config', response: publicConfigSchema }, async () => config);

  routes.open(
    { method: 'post', path: '/auth/register', body: registerSchema, status: 202, limits: emailLimits },
    async ({ body, meta }) => {
      if (!config.registrationEnabled) {
        throw new HttpError(403, 'REGISTRATION_DISABLED', 'El registro está desactivado');
      }
      assertPasswordAllowed(body.password, body.email);
      const passwordHash = await hashPassword(body.password);
      // skipDuplicates evita un error, y una diferencia visible, si el correo ya existe.
      const { count } = await db.$transaction(async (tx) => {
        const created = await tx.user.createMany({
          data: { email: body.email, name: body.name, passwordHash },
          skipDuplicates: true,
        });
        const { id } = await tx.user.findUniqueOrThrow({ where: { email: body.email }, select: { id: true } });
        if (created.count) await audit(tx, { action: 'auth.registered', meta, actorId: id });
        return created;
      });
      const user = await db.user.findUniqueOrThrow({ where: { email: body.email } });
      if (count || !user.emailVerifiedAt) return sendVerification(user);
      sendInBackground(mailer, logger, {
        to: user.email,
        subject: 'Ya tienes una cuenta en Zenv',
        text: `Alguien ha intentado registrarse con tu correo, pero ya tienes una cuenta.\n\nSi has sido tú, inicia sesión en ${config.appOrigin}/entrar o recupera tu contraseña en ${config.appOrigin}/recuperar.\n`,
      });
    },
  );

  routes.open(
    { method: 'post', path: '/auth/resend-verification', body: emailSchema, status: 202, limits: emailLimits },
    async ({ body }) => {
      const user = await db.user.findFirst({ where: { email: body.email, deletedAt: null, emailVerifiedAt: null } });
      if (user) await sendVerification(user);
    },
  );

  // Pide también la contraseña: quien registró un correo ajeno no consigue que su dueño active la cuenta.
  routes.open(
    { method: 'post', path: '/auth/verify-email', body: verifyEmailSchema, limits: passwordLimits },
    async ({ req, res, body, meta }) => {
      const user = await findTokenUser(db, body.token, 'VERIFY_EMAIL');
      if (!(await verifyPassword(body.password, user.passwordHash))) {
        await audit(db, { action: 'auth.login_failed', meta, actorId: user.id, outcome: 'FAILURE' });
        throw wrongCredentials();
      }
      await db.$transaction(async (tx) => {
        await consumeToken(tx, body.token, 'VERIFY_EMAIL');
        await tx.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
        await startSession(deps, tx, req, res, user.id, meta);
        await audit(tx, { action: 'auth.email_verified', meta, actorId: user.id });
      });
    },
  );

  routes.open(
    { method: 'post', path: '/auth/login', body: loginSchema, limits: passwordLimits },
    async ({ req, res, body, meta }) => {
      const user = await db.user.findFirst({ where: { email: body.email, deletedAt: null } });
      if (!(await verifyPassword(body.password, user?.passwordHash)) || !user) {
        await audit(db, { action: 'auth.login_failed', meta, actorId: user?.id ?? null, outcome: 'FAILURE' });
        throw wrongCredentials();
      }
      if (!user.emailVerifiedAt) {
        throw new HttpError(403, 'EMAIL_NOT_VERIFIED', 'Confirma tu correo antes de entrar');
      }
      await db.$transaction(async (tx) => {
        await startSession(deps, tx, req, res, user.id, meta);
        await audit(tx, { action: 'auth.login_succeeded', meta, actorId: user.id });
      });
    },
  );

  // Usuario fijo, sin contraseña y de solo lectura: ver `demo` en http/route.ts.
  routes.open(
    { method: 'post', path: '/auth/demo', limits: [limitRequests({ windowMs: 15 * MINUTE, limit: 10 })] },
    async ({ req, res, meta: { requestId } }) => {
      const user = config.demoLoginEnabled && (await db.user.findUnique({ where: { id: DEMO_USER_ID } }));
      if (!user) throw new HttpError(404, 'NOT_FOUND', 'La demo no está disponible');
      const meta = { ip: null, requestId };
      await db.$transaction(async (tx) => {
        await startSession(deps, tx, req, res, user.id, meta);
        await audit(tx, { action: 'auth.login_succeeded', meta, actorId: user.id });
      });
    },
  );

  routes.signedIn({ method: 'post', path: '/auth/logout', demo: true }, async ({ res, session, meta }) => {
    await db.$transaction(async (tx) => {
      await tx.session.updateMany({ where: { id: session.id }, data: { revokedAt: new Date() } });
      await audit(tx, { action: 'auth.logged_out', meta, actorId: session.userId });
    });
    clearSessionCookie(res);
  });

  routes.signedIn(
    { method: 'post', path: '/auth/reauthenticate', body: reauthenticateSchema, limits: passwordLimits },
    async ({ body, session, meta }) => {
      const user = await db.user.findUniqueOrThrow({ where: { id: session.userId } });
      if (!(await verifyPassword(body.password, user.passwordHash))) {
        await audit(db, { action: 'auth.login_failed', meta, actorId: user.id, outcome: 'FAILURE' });
        throw wrongCredentials();
      }
      await db.$transaction(async (tx) => {
        await tx.session.updateMany({ where: { id: session.id }, data: { reauthenticatedAt: new Date() } });
        await audit(tx, { action: 'auth.reauthenticated', meta, actorId: user.id });
      });
    },
  );

  routes.open(
    { method: 'post', path: '/auth/forgot-password', body: emailSchema, status: 202, limits: emailLimits },
    async ({ body, meta }) => {
      const user = await db.user.findFirst({ where: { email: body.email, deletedAt: null } });
      if (!user) return;
      const mail = await sendPasswordLink(deps, user, 30 * MINUTE);
      await audit(db, { action: 'auth.password_reset_requested', meta, actorId: user.id });
      sendInBackground(mailer, logger, mail);
    },
  );

  routes.open(
    { method: 'post', path: '/auth/reset-password', body: resetPasswordSchema, limits: passwordLimits },
    async ({ body, meta }) => {
      const user = await findTokenUser(db, body.token, 'RESET_PASSWORD');
      assertPasswordAllowed(body.password, user.email);
      const passwordHash = await hashPassword(body.password);
      await db.$transaction(async (tx) => {
        await consumeToken(tx, body.token, 'RESET_PASSWORD');
        await tx.user.update({
          where: { id: user.id },
          data: { passwordHash, emailVerifiedAt: user.emailVerifiedAt ?? new Date() },
        });
        await tx.userToken.deleteMany({ where: { userId: user.id, usedAt: null } });
        await revokeSessions(tx, user.id);
        await audit(tx, { action: 'auth.password_reset', meta, actorId: user.id });
      });
    },
  );
}
