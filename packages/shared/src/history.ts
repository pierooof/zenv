import { z } from 'zod';
import { isoDate } from './auth.ts';

export const pageQuerySchema = z.object({
  /** Último evento recibido; la página sigue a partir de él. */
  cursor: z.uuid().optional(),
  environmentId: z.uuid().optional(),
});

const event = z.object({
  id: z.string(),
  createdAt: isoDate,
  action: z.string(),
  actor: z.string().nullable(),
  environment: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()),
});
const page = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item), nextCursor: z.string().nullable() });

export const historySchema = page(event);
export const auditSchema = page(event.extend({ outcome: z.enum(['SUCCESS', 'DENIED', 'FAILURE']), ip: z.string().nullable() }));
/** Últimos cambios de todos los proyectos de una persona. */
export const activitySchema = z.array(event.extend({ projectId: z.string(), project: z.string() }));
export type HistoryPage = z.infer<typeof historySchema>;
export type AuditPage = z.infer<typeof auditSchema>;
export type Activity = z.infer<typeof activitySchema>;
