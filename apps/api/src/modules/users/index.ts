import { changePasswordSchema, isDemo, meSchema, sessionsSchema, updateMeSchema } from '@zenv/shared';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import type { Deps } from '../../deps.ts';
import { HttpError } from '../../http/errors.ts';
import type { Routes } from '../../http/route.ts';
import { audit } from '../audit/index.ts';
import { assertPasswordAllowed, clearSessionCookie, hashPassword, revokeSessions, verifyPassword } from '../auth/index.ts';

export function userRoutes({ db }: Deps, routes: Routes, passwordLimits: RequestHandler[]) {
  routes.signedIn({ method: 'get', path: '/me', response: meSchema }, ({ session }) =>
    db.user.findUniqueOrThrow({ where: { id: session.userId } }),
  );

  routes.signedIn(
    { method: 'patch', path: '/me', body: updateMeSchema, response: meSchema },
    ({ body, session, meta }) =>
      db.$transaction(async (tx) => {
        await audit(tx, { action: 'user.updated', meta, actorId: session.userId });
        return tx.user.update({ where: { id: session.userId }, data: body });
      }),
  );

  routes.signedIn(
    { method: 'post', path: '/me/password', body: changePasswordSchema, limits: passwordLimits },
    async ({ body, session, meta }) => {
      const user = await db.user.findUniqueOrThrow({ where: { id: session.userId } });
      if (!(await verifyPassword(body.currentPassword, user.passwordHash))) {
        throw new HttpError(401, 'INVALID_CREDENTIALS', 'La contraseña actual no es correcta');
      }
      assertPasswordAllowed(body.newPassword, user.email);
      const passwordHash = await hashPassword(body.newPassword);
      await db.$transaction(async (tx) => {
        await tx.user.update({ where: { id: user.id }, data: { passwordHash } });
        await tx.userToken.deleteMany({ where: { userId: user.id } });
        await revokeSessions(tx, user.id, session.id);
        await audit(tx, { action: 'auth.password_changed', meta, actorId: user.id });
      });
    },
  );

  routes.signedIn({ method: 'get', path: '/me/sessions', response: sessionsSchema }, async ({ session }) => {
    const sessions = await db.session.findMany({
      where: {
        userId: session.userId, revokedAt: null, expiresAt: { gt: new Date() },
        // Las demás sesiones de la demo son de otras personas.
        ...(isDemo(session.userId) && { id: session.id }),
      },
      orderBy: { lastSeenAt: 'desc' },
    });
    return sessions.map((s) => ({ ...s, isCurrent: s.id === session.id }));
  });

  routes.signedIn(
    { method: 'delete', path: '/me/sessions/:id', params: z.object({ id: z.uuid() }) },
    ({ params, session, meta }) =>
      db.$transaction(async (tx) => {
        const { count } = await tx.session.updateMany({
          where: { id: params.id, userId: session.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        if (!count) throw new HttpError(404, 'NOT_FOUND', 'No encontrado');
        await audit(tx, { action: 'auth.session_revoked', meta, actorId: session.userId });
      }),
  );

  routes.signedIn({ method: 'delete', path: '/me', reauth: true }, async ({ res, session, meta }) => {
    const { userId } = session;
    await db.$transaction(async (tx) => {
      if (await tx.projectMember.count({ where: { userId, role: 'OWNER' } })) {
        throw new HttpError(409, 'ACCOUNT_OWNS_PROJECTS', 'Transfiere o elimina antes los proyectos de los que eres dueño');
      }
      await tx.projectMember.deleteMany({ where: { userId } });
      await tx.invitation.updateMany({ where: { invitedById: userId, acceptedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.userToken.deleteMany({ where: { userId } });
      await tx.session.deleteMany({ where: { userId } });
      // La fila se conserva, sin datos personales: es autora de versiones y eventos.
      await tx.user.update({
        where: { id: userId },
        data: { email: `${userId}@eliminado.invalid`, name: 'Usuario eliminado', passwordHash: '', deletedAt: new Date() },
      });
      await audit(tx, { action: 'user.deleted', meta, actorId: userId });
    });
    clearSessionCookie(res);
  });
}
