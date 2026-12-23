import { z } from 'zod';
import type { RequestMeta } from '../../deps.ts';
import type { Prisma } from '../../generated/prisma/client.ts';

const none = z.strictObject({});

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
} & (Record<string, never> extends z.input<(typeof metadataSchemas)[A]>
  ? { metadata?: undefined }
  : { metadata: z.input<(typeof metadataSchemas)[A]> });

/** Registra un evento. Debe recibir la misma transacción que el cambio que describe. */
export async function audit<A extends AuditAction>(tx: Prisma.TransactionClient, entry: Entry<A>) {
  await tx.auditEvent.create({
    data: {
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
