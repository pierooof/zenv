import {
  createProjectSchema,
  LIMITS,
  projectListSchema,
  projectSchema,
  transferProjectSchema,
  updateProjectSchema,
} from '@zenv/shared';
import type { Deps } from '../../deps.ts';
import { HttpError } from '../../http/errors.ts';
import type { Routes } from '../../http/route.ts';
import { audit } from '../audit/index.ts';
import { createProjectKey } from '../crypto/index.ts';
import { displayOrder, present, withCount } from '../environments/index.ts';

export { type Access, AccessDenied, authorize } from './authorize.ts';
export { memberRoutes } from './members.ts';

const defaultEnvironments = [
  { name: 'Development', isProtected: false },
  { name: 'Staging', isProtected: false },
  { name: 'Production', isProtected: true },
];

export function projectRoutes({ db, config }: Deps, routes: Routes) {
  routes.signedIn({ method: 'get', path: '/projects', response: projectListSchema }, async ({ session }) => {
    const memberships = await db.projectMember.findMany({
      where: { userId: session.userId },
      include: { project: { include: { environments: { include: withCount, orderBy: displayOrder } } } },
      orderBy: { project: { name: 'asc' } },
    });
    const changes = await db.variable.groupBy({
      by: ['projectId'],
      where: { projectId: { in: memberships.map((m) => m.projectId) } },
      _max: { updatedAt: true },
    });
    const lastChange = new Map(changes.map((c) => [c.projectId, c._max.updatedAt]));
    return memberships.map(({ project, role }) => ({
      ...project,
      role,
      environments: project.environments.map(present),
      lastChangeAt: new Date(Math.max(project.updatedAt.getTime(), lastChange.get(project.id)?.getTime() ?? 0)),
    }));
  });

  routes.signedIn(
    { method: 'post', path: '/projects', body: createProjectSchema, response: projectSchema, status: 201 },
    ({ body, session, meta }) =>
      db.$transaction(async (tx) => {
        const { userId } = session;
        if ((await tx.projectMember.count({ where: { userId, role: 'OWNER' } })) >= LIMITS.projectsPerUser) {
          throw new HttpError(422, 'LIMIT_REACHED', `Puedes tener ${LIMITS.projectsPerUser} proyectos como máximo`);
        }
        const project = await tx.project.create({
          data: {
            ...body,
            members: { create: { userId, role: 'OWNER' } },
            // Un milisegundo entre cada uno: se muestran por orden de creación.
            environments: { create: defaultEnvironments.map((e, i) => ({ ...e, createdAt: new Date(Date.now() + i) })) },
          },
        });
        await createProjectKey(tx, config.keyring, project.id);
        await audit(tx, { action: 'project.created', meta, actorId: userId, projectId: project.id });
        return { ...project, role: 'OWNER' };
      }),
  );

  routes.inProject(
    { method: 'get', path: '/projects/:p', action: 'project.read', response: projectSchema },
    async ({ tx, access }) => ({
      ...(await tx.project.findUniqueOrThrow({ where: { id: access.projectId } })),
      role: access.role,
    }),
  );

  routes.inProject(
    { method: 'patch', path: '/projects/:p', action: 'project.update', body: updateProjectSchema, response: projectSchema },
    async ({ tx, access, body, session, meta }) => {
      const { projectId } = access;
      await audit(tx, { action: 'project.updated', meta, actorId: session.userId, projectId, metadata: { changed: Object.keys(body) } });
      const data = { ...(body.name !== undefined && { name: body.name }), ...(body.description !== undefined && { description: body.description }) };
      return { ...(await tx.project.update({ where: { id: projectId }, data })), role: access.role };
    },
  );

  routes.inProject(
    { method: 'delete', path: '/projects/:p', action: 'project.delete', reauth: 'always' },
    async ({ tx, access, session, meta }) => {
      await tx.project.delete({ where: { id: access.projectId } });
      await audit(tx, { action: 'project.deleted', meta, actorId: session.userId, projectId: access.projectId });
    },
  );

  routes.inProject(
    { method: 'post', path: '/projects/:p/transfer', action: 'project.transfer', reauth: 'always', body: transferProjectSchema },
    async ({ tx, access, body, session, meta }) => {
      const { projectId } = access;
      // El Owner actual baja primero: la base de datos no admite dos a la vez.
      await tx.projectMember.update({
        where: { projectId_userId: { projectId, userId: session.userId } },
        data: { role: 'ADMIN' },
      });
      const { count } = await tx.projectMember.updateMany({
        where: { projectId, userId: body.userId, NOT: { userId: session.userId } },
        data: { role: 'OWNER' },
      });
      if (!count) throw new HttpError(404, 'NOT_FOUND', 'Esa persona no es miembro del proyecto');
      await audit(tx, { action: 'project.transferred', meta, actorId: session.userId, projectId, target: { type: 'user', id: body.userId } });
    },
  );
}
