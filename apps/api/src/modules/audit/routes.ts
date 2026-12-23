import { auditSchema, historySchema, pageQuerySchema } from '@zenv/shared';
import type { Request } from 'express';
import type { Prisma } from '../../generated/prisma/client.ts';
import type { Routes } from '../../http/route.ts';
import type { AuditAction } from './index.ts';

const PAGE_SIZE = 50;

/** Cambios visibles para cualquier miembro. Las lecturas y las denegaciones solo están en la auditoría. */
const historyActions: AuditAction[] = [
  'environment.created', 'environment.updated', 'environment.deleted', 'environment.duplicated', 'environment.imported',
  'variable.created', 'variable.updated', 'variable.deleted',
];

async function listEvents(tx: Prisma.TransactionClient, projectId: string, query: Request['query'], where: Prisma.AuditEventWhereInput) {
  const { cursor, environmentId } = pageQuerySchema.parse(query);
  const events = await tx.auditEvent.findMany({
    where: { ...where, projectId, ...(environmentId && { environmentId }) },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: PAGE_SIZE + 1,
    ...(cursor && { cursor: { id: cursor }, skip: 1 }),
  });
  const items = events.slice(0, PAGE_SIZE);
  // Sin clave foránea: los eventos sobreviven a los usuarios y entornos que mencionan.
  const users = await tx.user.findMany({ where: { id: { in: items.flatMap((e) => e.actorId ?? []) } }, select: { id: true, name: true } });
  const environments = await tx.environment.findMany({ where: { projectId } });
  const nameOf = new Map([...users, ...environments].map((row) => [row.id, row.name]));
  return {
    items: items.map((e) => ({ ...e, actor: nameOf.get(e.actorId ?? '') ?? null, environment: nameOf.get(e.environmentId ?? '') ?? null })),
    nextCursor: events.length > PAGE_SIZE ? items.at(-1)!.id : null,
  };
}

export function auditRoutes(routes: Routes) {
  routes.inProject(
    { method: 'get', path: '/projects/:p/history', action: 'history.read', response: historySchema },
    ({ tx, access, req }) => listEvents(tx, access.projectId, req.query, { action: { in: historyActions } }),
  );
  routes.inProject(
    { method: 'get', path: '/projects/:p/audit', action: 'audit.read', response: auditSchema },
    ({ tx, access, req }) => listEvents(tx, access.projectId, req.query, {}),
  );
}
