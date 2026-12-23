import { type Action, can, type Role } from '@zenv/shared';
import type { Prisma } from '../../generated/prisma/client.ts';
import { HttpError } from '../../http/errors.ts';

export type Access = {
  projectId: string;
  role: Role;
  environment: { id: string; name: string; isProtected: boolean } | undefined;
};

export class AccessDenied extends HttpError {
  action: Action;

  constructor(status: 403 | 404, action: Action) {
    if (status === 404) super(404, 'NOT_FOUND', 'No encontrado');
    else super(403, 'FORBIDDEN', 'No tienes permiso para hacer esto');
    this.action = action;
  }
}

/**
 * Única función que decide el acceso a un proyecto.
 * Quien no es miembro recibe lo mismo que si el proyecto no existiera.
 */
export async function authorize(
  tx: Prisma.TransactionClient,
  userId: string,
  projectId: string,
  action: Action,
  environmentId?: string,
): Promise<Access> {
  const member = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId, userId } } });
  if (!member) throw new AccessDenied(404, action);

  const environment = environmentId
    ? await tx.environment.findFirst({ where: { id: environmentId, projectId } })
    : undefined;
  if (environment === null) throw new AccessDenied(404, action);

  if (!can(member.role, action, environment?.isProtected)) throw new AccessDenied(403, action);
  return { projectId, role: member.role, environment };
}
