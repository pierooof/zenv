import { z } from 'zod';
import { isoDate } from './auth.ts';
import { environmentName } from './environments.ts';
import { LIMITS, VARIABLE_NAME } from './rules.ts';

export const variableName = z.string().max(255).regex(VARIABLE_NAME);
/** Los mensajes de error nunca incluyen el valor recibido. */
export const variableValue = z
  .string()
  // Texto mal formado se guardaría cambiado al pasarlo a UTF-8.
  .refine((text) => text.isWellFormed() && !text.includes('\0'))
  .refine((text) => new TextEncoder().encode(text).length <= LIMITS.valueBytes, { params: { code: 'too_big' } });
const description = z.string().trim().max(500);
const version = z.number().int().positive();

export const createVariableSchema = z.strictObject({
  name: variableName,
  value: variableValue,
  description: description.default(''),
  isSensitive: z.boolean().default(true),
});
export const updateVariableSchema = z.strictObject({
  /** Versión que se estaba viendo: evita pisar el cambio de otra persona. */
  expectedVersion: version,
  value: variableValue.optional(),
  description: description.optional(),
  isSensitive: z.boolean().optional(),
});

export const variableListSchema = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    description: z.string(),
    isSensitive: z.boolean(),
    version,
    /** Nulo y con `masked` cuando hay que revelarlo aparte. */
    value: z.string().nullable(),
    masked: z.boolean(),
    updatedAt: isoDate,
    updatedBy: z.string(),
  }),
);
export type Variable = z.infer<typeof variableListSchema>[number];

export const savedVariableSchema = z.object({ id: z.string(), version });
export const revealedSchema = z.object({ value: z.string() });

export const versionListSchema = z.array(z.object({ version, author: z.string(), createdAt: isoDate }));
export type VariableVersion = z.infer<typeof versionListSchema>[number];

const strategy = z.enum(['skip', 'overwrite']);
export const duplicateSchema = z.strictObject({
  target: z.union([z.strictObject({ environmentId: z.uuid(), strategy }), z.strictObject({ newName: environmentName })]),
  /** Obligatorio para llevar valores de un entorno protegido a uno que no lo está. */
  acceptUnprotected: z.boolean().default(false),
});
export const copySummarySchema = z.object({
  environmentId: z.string(),
  created: z.number(),
  updated: z.number(),
  skipped: z.number(),
});
export type CopySummary = z.infer<typeof copySummarySchema>;

export const compareSchema = z.strictObject({ left: z.uuid(), right: z.uuid() });
export const comparisonSchema = z.array(
  z.object({ name: z.string(), status: z.enum(['MISSING_LEFT', 'MISSING_RIGHT', 'EQUAL', 'DIFFERENT', 'PRESENT_BOTH']) }),
);
export type Comparison = z.infer<typeof comparisonSchema>;
