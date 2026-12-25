import { roles } from '@zenv/shared';
import { z } from 'zod';
import type { RequestMeta } from '../../deps.ts';
import type { Prisma } from '../../generated/prisma/client.ts';

const none = z.strictObject({});
const role = z.enum(roles);
const counts = { created: z.number(), updated: z.number(), skipped: z.number() };
const environment = z.strictObject({ name: z.string(), isProtected: z.boolean() });

/** Datos que admite cada evento. Ninguno acepta valores de variables. */
const metadataSchemas = {
  'auth.registered': none,
  'auth.email_verified': none,
  'auth.login_succeeded': none,
  'auth.login_failed': none,
  'auth.logged_out': none,
  'auth.reauthenticated': none,
  'auth.password_reset_requested': none,
  'auth.password_reset': none,
  'auth.password_changed': none,
  'auth.session_revoked': none,
  'user.updated': none,
  'user.deleted': none,
  'project.created': none,
  'project.updated': z.strictObject({ changed: z.array(z.string()) }),
  'project.deleted': none,
  'project.transferred': none,
  'member.invited': z.strictObject({ role }),
  'member.invitation_revoked': none,
  'member.joined': z.strictObject({ role }),
  'member.role_changed': z.strictObject({ from: role, to: role }),
  'member.removed': z.strictObject({ role }),
  'environment.created': environment,
  'environment.updated': z.strictObject({ from: environment, to: environment }),
  'environment.deleted': z.strictObject({ name: z.string() }),
  'environment.duplicated': z.strictObject({ from: z.string(), to: z.string(), ...counts }),
  'environment.compared': z.strictObject({ left: z.string(), right: z.string() }),
  'environment.imported': z.strictObject(counts),
  'environment.exported': z.strictObject({ count: z.number() }),
  'variable.created': z.strictObject({ name: z.string() }),
  'variable.updated': z.strictObject({ name: z.string(), fromVersion: z.number(), toVersion: z.number(), changed: z.array(z.string()) }),
  'variable.deleted': z.strictObject({ name: z.string() }),
  'variable.revealed': z.strictObject({ name: z.string(), version: z.number() }),
  'variable.version_revealed': z.strictObject({ name: z.string(), version: z.number() }),
  'integrity.failed': none,
  'keys.rotation_started': z.strictObject({ kind: z.enum(['KEK', 'DEK']) }),
  'keys.rotation_completed': z.strictObject({ kind: z.enum(['KEK', 'DEK']) }),
  'access.denied': z.strictObject({ permission: z.string() }),
};

export type AuditAction = keyof typeof metadataSchemas;

type Entry<A extends AuditAction> = {
  action: A;
  meta: RequestMeta;
  actorId?: string | null;
  outcome?: 'SUCCESS' | 'DENIED' | 'FAILURE';
  projectId?: string;
  environmentId?: string;
  target?: { type: string; id: string };
  /** Solo para los datos de ejemplo de la demo. */
  createdAt?: Date;
} & (Record<string, never> extends z.input<(typeof metadataSchemas)[A]>
  ? { metadata?: undefined }
  : { metadata: z.input<(typeof metadataSchemas)[A]> });

/** Registra un evento. Debe recibir la misma transacción que el cambio que describe. */
export async function audit<A extends AuditAction>(tx: Prisma.TransactionClient, entry: Entry<A>) {
  await tx.auditEvent.create({
    data: {
      ...(entry.createdAt && { createdAt: entry.createdAt }),
      action: entry.action,
      outcome: entry.outcome ?? 'SUCCESS',
      actorId: entry.actorId ?? null,
      projectId: entry.projectId ?? null,
      environmentId: entry.environmentId ?? null,
      targetType: entry.target?.type ?? null,
      targetId: entry.target?.id ?? null,
      metadata: metadataSchemas[entry.action].parse(entry.metadata ?? {}),
      ip: entry.meta.ip,
      requestId: entry.meta.requestId,
    },
  });
}
