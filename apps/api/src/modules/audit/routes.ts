import { activitySchema, auditSchema, historySchema, isDemo, pageQuerySchema } from '@zenv/shared';
import type { Request } from 'express';
import type { Deps } from '../../deps.ts';
import type { AuditEvent, Prisma } from '../../generated/prisma/client.ts';
import type { Routes } from '../../http/route.ts';
import type { AuditAction } from './index.ts';

const PAGE_SIZE = 50;
const ACTIVITY_SIZE = 8;

/** Cambios visibles para cualquier miembro. Las lecturas y las denegaciones solo están en la auditoría. */
const historyActions: AuditAction[] = [
  'environment.created', 'environment.updated', 'environment.deleted', 'environment.duplicated', 'environment.imported',
  'variable.created', 'variable.updated', 'variable.deleted',
];

/** Añade los nombres. Sin clave foránea: los eventos sobreviven a los usuarios y entornos que mencionan. */
async function withNames<E extends AuditEvent>(tx: Prisma.TransactionClient, events: E[]) {
  const users = await tx.user.findMany({ where: { id: { in: events.flatMap((e) => e.actorId ?? []) } }, select: { id: true, name: true } });
  const environments = await tx.environment.findMany({ where: { id: { in: events.flatMap((e) => e.environmentId ?? []) } }, select: { id: true, name: true } });
  const nameOf = new Map([...users, ...environments].map((row) => [row.id, row.name]));
  return events.map((e) => ({ ...e, actor: nameOf.get(e.actorId ?? '') ?? null, environment: nameOf.get(e.environmentId ?? '') ?? null }));
}

async function listEvents(tx: Prisma.TransactionClient, projectId: string, query: Request['query'], where: Prisma.AuditEventWhereInput) {
  const { cursor, environmentId } = pageQuerySchema.parse(query);
  const events = await tx.auditEvent.findMany({
    where: { ...where, projectId, ...(environmentId && { environmentId }) },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: PAGE_SIZE + 1,
    ...(cursor && { cursor: { id: cursor }, skip: 1 }),
  });
  const items = events.slice(0, PAGE_SIZE);
  return {
    items: await withNames(tx, items),
    nextCursor: events.length > PAGE_SIZE ? items.at(-1)!.id : null,
  };
}

export function auditRoutes({ db }: Deps, routes: Routes) {
  routes.signedIn({ method: 'get', path: '/activity', response: activitySchema }, async ({ session }) => {
    const memberships = await db.projectMember.findMany({
      where: { userId: session.userId },
      select: { project: { select: { id: true, name: true } } },
    });
    const projects = new Map(memberships.map(({ project }) => [project.id, project.name]));
    const events = await db.auditEvent.findMany({
      where: { projectId: { in: [...projects.keys()] }, action: { in: historyActions } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: ACTIVITY_SIZE,
    });
    return (await withNames(db, events)).map((e) => ({ ...e, project: projects.get(e.projectId!) }));
  });

  routes.inProject(
    { method: 'get', path: '/projects/:p/history', action: 'history.read', response: historySchema },
    ({ tx, access, req }) => listEvents(tx, access.projectId, req.query, { action: { in: historyActions } }),
  );
  routes.inProject(
    { method: 'get', path: '/projects/:p/audit', action: 'audit.read', response: auditSchema },
    async ({ tx, access, req, session }) => {
      const { projectId } = access;
      if (!isDemo(session.userId)) return listEvents(tx, projectId, req.query, {});
      // Quien abra un enlace de la demo con su propia cuenta deja una denegación con su nombre y su IP.
      const members = await tx.projectMember.findMany({ where: { projectId }, select: { userId: true } });
      return listEvents(tx, projectId, req.query, { actorId: { in: members.map((m) => m.userId) } });
    },
  );
}
