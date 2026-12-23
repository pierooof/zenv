import type { Db } from './db.ts';

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 3600_000);

/** Borra lo que ha superado su plazo. Se ejecuta a diario con el rol zenv_ops. */
export async function purgeExpired(db: Db) {
  const expired = { expiresAt: { lt: daysAgo(0) } };
  const [sessions, tokens, invitations, variables, events] = await db.$transaction([
    db.session.deleteMany({ where: { OR: [expired, { revokedAt: { not: null } }] } }),
    db.userToken.deleteMany({ where: expired }),
    db.invitation.deleteMany({ where: expired }),
    db.variable.deleteMany({ where: { deletedAt: { lt: daysAgo(90) } } }),
    db.auditEvent.deleteMany({ where: { createdAt: { lt: daysAgo(365) } } }),
  ]);
  return { sessions: sessions.count, tokens: tokens.count, invitations: invitations.count, variables: variables.count, events: events.count };
}
