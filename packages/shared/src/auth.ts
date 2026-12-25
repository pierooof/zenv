import { z } from 'zod';
import { PASSWORD_MIN } from './rules.ts';

/** Fecha que sale de la base de datos como Date y viaja como texto ISO. */
export const isoDate = z.union([z.string(), z.date().transform((date) => date.toISOString())]);

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const name = z.string().trim().min(1).max(100);
const token = z.string().length(43);
/** Contraseña ya existente: sin reglas, solo un tope para no calcular hashes enormes. */
const currentPassword = z.string().min(1).max(128);

const newPassword = z
  .string()
  .min(PASSWORD_MIN)
  .max(128)
  .refine((value) => !value.toLowerCase().includes('zenv'), { message: 'demasiado previsible' });

export const registerSchema = z.strictObject({ email, name, password: newPassword });
export const emailSchema = z.strictObject({ email });
export const loginSchema = z.strictObject({ email, password: currentPassword });
export const verifyEmailSchema = z.strictObject({ token, password: currentPassword });
export const resetPasswordSchema = z.strictObject({ token, password: newPassword });
export const reauthenticateSchema = z.strictObject({ password: currentPassword });
export const updateMeSchema = z.strictObject({ name });
export const changePasswordSchema = z.strictObject({ currentPassword, newPassword });

export const meSchema = z.object({ id: z.string(), email: z.string(), name: z.string() });
export type Me = z.infer<typeof meSchema>;

export const sessionsSchema = z.array(
  z.object({
    id: z.string(),
    createdAt: isoDate,
    lastSeenAt: isoDate,
    ip: z.string().nullable(),
    userAgent: z.string().nullable(),
    isCurrent: z.boolean(),
  }),
);
export type SessionInfo = z.infer<typeof sessionsSchema>[number];

export const publicConfigSchema = z.object({ registrationEnabled: z.boolean(), demoMode: z.boolean(), demoLoginEnabled: z.boolean() });
export type PublicConfig = z.infer<typeof publicConfigSchema>;
