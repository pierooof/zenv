import {
  acceptedInvitationSchema,
  acceptInvitationSchema,
  canManageRole,
  invitationListSchema,
  inviteSchema,
  LIMITS,
  memberListSchema,
  type Role,
  updateMemberSchema,
} from '@zenv/shared';
import { z } from 'zod';
import type { Deps } from '../../deps.ts';
import type { Prisma } from '../../generated/prisma/client.ts';
import { HttpError } from '../../http/errors.ts';
import { limitRequests } from '../../http/middleware.ts';
import type { Routes } from '../../http/route.ts';
import { sendInBackground } from '../../mailer.ts';
import { audit } from '../audit/index.ts';
import { hashToken, invalidToken, newToken, type Session } from '../auth/index.ts';
import { AccessDenied } from './authorize.ts';

const INVITATION_MS = 7 * 24 * 3600_000;
const memberParams = z.object({ userId: z.uuid() });
const pending = { acceptedAt: null, revokedAt: null };

async function findMember(tx: Prisma.TransactionClient, projectId: string, userId: string) {
  const member = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId, userId } } });
  if (!member) throw new HttpError(404, 'NOT_FOUND', 'No encontrado');
  return member;
}

function requireManage(actor: Role, target: Role) {
  if (!canManageRole(actor, target)) throw new AccessDenied(403, 'member.manage');
}

async function requireRoom(tx: Prisma.TransactionClient, projectId: string) {
  if ((await tx.projectMember.count({ where: { projectId } })) >= LIMITS.membersPerProject) {
    throw new HttpError(422, 'LIMIT_REACHED', `Un proyecto admite ${LIMITS.membersPerProject} miembros como máximo`);
  }
}

export function memberRoutes(deps: Deps, routes: Routes) {
  const { db, config, logger, mailer } = deps;

  routes.inProject(
    { method: 'get', path: '/projects/:p/members', action: 'member.read', response: memberListSchema },
    async ({ tx, access }) => {
      const members = await tx.projectMember.findMany({
        where: { projectId: access.projectId },
        include: { user: true },
        orderBy: { createdAt: 'asc' },
      });
      return members.map(({ userId, role, user }) => ({ userId, role, name: user.name, email: user.email }));
    },
  );

  routes.inProject(
    { method: 'patch', path: '/projects/:p/members/:userId', action: 'member.manage', params: memberParams, body: updateMemberSchema },
    async ({ tx, access, params, body, session, meta }) => {
      const { projectId } = access;
      const member = await findMember(tx, projectId, params.userId);
      requireManage(access.role, member.role);
      requireManage(access.role, body.role);
      await tx.projectMember.update({ where: { projectId_userId: { projectId, userId: params.userId } }, data: { role: body.role } });
      await audit(tx, {
        action: 'member.role_changed', meta, actorId: session.userId, projectId,
        target: { type: 'user', id: params.userId }, metadata: { from: member.role, to: body.role },
      });
    },
  );

  // Cualquier miembro puede salir; expulsar a otro exige gestionar su rol.
  routes.inProject(
    { method: 'delete', path: '/projects/:p/members/:userId', action: 'member.read', params: memberParams },
    async ({ tx, access, params, session, meta }) => {
      const { projectId } = access;
      const member = await findMember(tx, projectId, params.userId);
      if (params.userId !== session.userId) requireManage(access.role, member.role);
      else if (member.role === 'OWNER') throw new AccessDenied(403, 'member.manage');
      await tx.projectMember.delete({ where: { projectId_userId: { projectId, userId: params.userId } } });
      await audit(tx, {
        action: 'member.removed', meta, actorId: session.userId, projectId,
        target: { type: 'user', id: params.userId }, metadata: { role: member.role },
      });
    },
  );

  routes.inProject(
    { method: 'get', path: '/projects/:p/invitations', action: 'member.manage', response: invitationListSchema },
    ({ tx, access }) =>
      tx.invitation.findMany({
        where: { projectId: access.projectId, ...pending, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'desc' },
      }),
  );

  routes.inProject(
    {
      method: 'post', path: '/projects/:p/invitations', action: 'member.manage', body: inviteSchema, status: 201,
      limits: [limitRequests({ windowMs: 3600_000, limit: 30, key: (_req, res) => (res.locals['session'] as Session).userId })],
    },
    async ({ tx, access, body, session, meta, afterCommit }) => {
      const { projectId } = access;
      const { email, role } = body;
      requireManage(access.role, role);
      await requireRoom(tx, projectId);
      if (await tx.projectMember.count({ where: { projectId, user: { email } } })) {
        throw new HttpError(409, 'ALREADY_MEMBER', 'Esa persona ya es miembro del proyecto');
      }
      const expired = { projectId, email, ...pending, expiresAt: { lte: new Date() } };
      await tx.invitation.updateMany({ where: expired, data: { revokedAt: new Date() } });

      const { token, tokenHash } = newToken();
      const id = crypto.randomUUID();
      const { count } = await tx.invitation.createMany({
        data: { id, projectId, email, role, tokenHash, invitedById: session.userId, expiresAt: new Date(Date.now() + INVITATION_MS) },
        skipDuplicates: true,
      });
      if (!count) throw new HttpError(409, 'ALREADY_INVITED', 'Ya hay una invitación pendiente para ese correo');
      await audit(tx, { action: 'member.invited', meta, actorId: session.userId, projectId, target: { type: 'invitation', id }, metadata: { role } });

      const project = await tx.project.findUniqueOrThrow({ where: { id: projectId } });
      afterCommit(() =>
        sendInBackground(mailer, logger, {
          to: email,
          // Sin saltos de línea: el nombre lo escribe un usuario y va en una cabecera.
          subject: `Invitación al proyecto ${project.name.replace(/\s+/g, ' ')} en Zenv`,
          text: `Te han invitado a un proyecto en Zenv. Entra con este correo y abre el enlace:\n\n${config.appOrigin}/invitacion#token=${token}\n\nCaduca en 7 días. Si no esperabas esta invitación, ignórala.\n`,
        }),
      );
    },
  );

  routes.inProject(
    { method: 'delete', path: '/projects/:p/invitations/:id', action: 'member.manage', params: z.object({ id: z.uuid() }) },
    async ({ tx, access, params, session, meta }) => {
      const { projectId } = access;
      const invitation = await tx.invitation.findFirst({ where: { id: params.id, projectId, ...pending } });
      if (!invitation) throw new HttpError(404, 'NOT_FOUND', 'No encontrado');
      requireManage(access.role, invitation.role);
      await tx.invitation.update({ where: { id: params.id }, data: { revokedAt: new Date() } });
      await audit(tx, { action: 'member.invitation_revoked', meta, actorId: session.userId, projectId, target: { type: 'invitation', id: params.id } });
    },
  );

  routes.signedIn(
    { method: 'post', path: '/invitations/accept', body: acceptInvitationSchema, response: acceptedInvitationSchema },
    ({ body, session, meta }) =>
      db.$transaction(async (tx) => {
        const { userId } = session;
        const valid = { tokenHash: hashToken(body.token), ...pending, expiresAt: { gt: new Date() } };
        const invitation = await tx.invitation.findFirst({ where: valid });
        if (!invitation) throw invalidToken();
        const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
        if (user.email !== invitation.email) {
          throw new HttpError(403, 'FORBIDDEN', 'Esta invitación es para otro correo');
        }
        const { projectId, role } = invitation;
        // Quien invitó pudo perder ese permiso después de enviar la invitación.
        const inviter = await tx.projectMember.findUnique({
          where: { projectId_userId: { projectId, userId: invitation.invitedById } },
        });
        if (!inviter || !canManageRole(inviter.role, role)) throw invalidToken();
        await requireRoom(tx, projectId);

        const { count } = await tx.invitation.updateMany({ where: valid, data: { acceptedAt: new Date() } });
        if (count !== 1) throw invalidToken();
        const added = await tx.projectMember.createMany({ data: { projectId, userId, role }, skipDuplicates: true });
        if (!added.count) throw new HttpError(409, 'ALREADY_MEMBER', 'Ya eres miembro de este proyecto');
        await audit(tx, { action: 'member.joined', meta, actorId: userId, projectId, metadata: { role } });
        return { projectId };
      }),
  );
}
