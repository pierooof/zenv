import { z } from 'zod';
import { LIMITS } from './rules.ts';

const content = z
  .string()
  .refine((text) => new TextEncoder().encode(text).length <= LIMITS.importBytes, { params: { code: 'too_big' } });

export const importErrorCodes = [
  'MISSING_EQUALS', 'INVALID_NAME', 'UNCLOSED_QUOTE', 'TEXT_AFTER_QUOTE', 'INVALID_VALUE', 'DUPLICATE', 'TOO_MANY',
] as const;
export type ImportErrorCode = (typeof importErrorCodes)[number];

export const importPreviewSchema = z.strictObject({ content });
export const importSchema = z.strictObject({
  content,
  strategy: z.enum(['skip', 'overwrite']),
  /** Versión de cada variable que ya existía en la vista previa. */
  expectedVersions: z.record(z.string(), z.number().int().positive()),
});

/** Nunca incluye valores ni el texto de las líneas con error. */
export const previewSchema = z.object({
  entries: z.array(
    z.object({ name: z.string(), line: z.number(), status: z.enum(['NEW', 'CHANGED', 'UNCHANGED']), version: z.number().nullable() }),
  ),
  errors: z.array(z.object({ line: z.number(), code: z.enum(importErrorCodes), firstLine: z.number().optional() })),
  /** Líneas con `${…}`, que se guarda tal cual. */
  references: z.array(z.number()),
});
export type ImportPreview = z.infer<typeof previewSchema>;

export const exportedSchema = z.object({ content: z.string() });
