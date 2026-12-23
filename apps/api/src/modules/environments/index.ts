import {
  createEnvironmentSchema,
  environmentListSchema,
  environmentSchema,
  LIMITS,
  updateEnvironmentSchema,
} from '@zenv/shared';
import type { Prisma } from '../../generated/prisma/client.ts';
import { HttpError } from '../../http/errors.ts';
import type { Routes } from '../../http/route.ts';
import { audit } from '../audit/index.ts';
import { requireRecentPassword } from '../auth/index.ts';

export const withCount = { _count: { select: { variables: { where: { deletedAt: null } } } } } satisfies Prisma.EnvironmentInclude;

/** Orden en que se muestran los entornos de un proyecto. */
export const displayOrder = [{ createdAt: 'asc' }, { name: 'asc' }] satisfies Prisma.EnvironmentOrderByWithRelationInput[];

export const present = ({ _count, ...environment }: Prisma.EnvironmentGetPayload<{ include: typeof withCount }>) => ({
  ...environment,
  variableCount: _count.variables,
});

export async function requireFreeName(tx: Prisma.TransactionClient, projectId: string, name: string, exceptId?: string) {
  const taken = await tx.environment.count({ where: { projectId, name, ...(exceptId && { id: { not: exceptId } }) } });
  if (taken) throw new HttpError(409, 'NAME_TAKEN', 'Ya hay un entorno con ese nombre');
}

export async function createEnvironment(
  tx: Prisma.TransactionClient,
  data: { projectId: string; name: string; isProtected: boolean },
) {
  if ((await tx.environment.count({ where: { projectId: data.projectId } })) >= LIMITS.environmentsPerProject) {
    throw new HttpError(422, 'LIMIT_REACHED', `Un proyecto admite ${LIMITS.environmentsPerProject} entornos como máximo`);
  }
  await requireFreeName(tx, data.projectId, data.name);
  return tx.environment.create({ data, include: withCount });
}

export function environmentRoutes(routes: Routes) {
  routes.inProject(
    { method: 'get', path: '/projects/:p/environments', action: 'project.read', response: environmentListSchema },
    async ({ tx, access }) => {
      const environments = await tx.environment.findMany({
        where: { projectId: access.projectId },
        include: withCount,
        orderBy: displayOrder,
      });
      return environments.map(present);
    },
  );

  routes.inProject(
    {
      method: 'post', path: '/projects/:p/environments', action: 'environment.manage',
      body: createEnvironmentSchema, response: environmentSchema, status: 201,
    },
    async ({ tx, access, body, session, meta }) => {
      const { projectId } = access;
      const environment = await createEnvironment(tx, { projectId, ...body });
      await audit(tx, {
        action: 'environment.created', meta, actorId: session.userId, projectId, environmentId: environment.id,
        metadata: { name: body.name, isProtected: body.isProtected },
      });
      return present(environment);
    },
  );

  routes.inProject(
    {
      method: 'patch', path: '/projects/:p/environments/:e', action: 'environment.manage',
      body: updateEnvironmentSchema, response: environmentSchema,
    },
    async ({ tx, access, body, session, meta }) => {
      const { projectId } = access;
      const before = access.environment!;
      if (before.isProtected && body.isProtected === false) requireRecentPassword(session);
      if (body.name !== undefined) await requireFreeName(tx, projectId, body.name, before.id);
      const environment = await tx.environment.update({
        where: { id: before.id },
        data: { ...(body.name !== undefined && { name: body.name }), ...(body.isProtected !== undefined && { isProtected: body.isProtected }) },
        include: withCount,
      });
      await audit(tx, {
        action: 'environment.updated', meta, actorId: session.userId, projectId, environmentId: before.id,
        metadata: {
          from: { name: before.name, isProtected: before.isProtected },
          to: { name: environment.name, isProtected: environment.isProtected },
        },
      });
      return present(environment);
    },
  );

  routes.inProject(
    { method: 'delete', path: '/projects/:p/environments/:e', action: 'environment.manage', reauth: 'always' },
    async ({ tx, access, session, meta }) => {
      const { id, name } = access.environment!;
      await tx.environment.delete({ where: { id } });
      await audit(tx, { action: 'environment.deleted', meta, actorId: session.userId, projectId: access.projectId, environmentId: id, metadata: { name } });
    },
  );
}
