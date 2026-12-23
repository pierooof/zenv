import { z } from 'zod';

export const environmentName = z.string().trim().min(1).max(50);

export const createEnvironmentSchema = z.strictObject({ name: environmentName, isProtected: z.boolean().default(false) });
export const updateEnvironmentSchema = z.strictObject({ name: environmentName.optional(), isProtected: z.boolean().optional() });

export const environmentSchema = z.object({
  id: z.string(),
  name: z.string(),
  isProtected: z.boolean(),
  variableCount: z.number(),
});
export type Environment = z.infer<typeof environmentSchema>;
export const environmentListSchema = z.array(environmentSchema);
