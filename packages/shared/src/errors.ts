import { z } from 'zod';

export const errorCodes = [
  'VALIDATION_ERROR',
  'INVALID_TOKEN',
  'UNAUTHENTICATED',
  'INVALID_CREDENTIALS',
  'FORBIDDEN',
  'EMAIL_NOT_VERIFIED',
  'REAUTH_REQUIRED',
  'REGISTRATION_DISABLED',
  'DEMO_READ_ONLY',
  'ORIGIN_REJECTED',
  'NOT_FOUND',
  'ACCOUNT_OWNS_PROJECTS',
  'NAME_TAKEN',
  'ALREADY_MEMBER',
  'ALREADY_INVITED',
  'LIMIT_REACHED',
  'VERSION_CONFLICT',
  'CONFIRMATION_REQUIRED',
  'VALUE_NOT_REPRESENTABLE',
  'PAYLOAD_TOO_LARGE',
  'RATE_LIMITED',
  'INTEGRITY_ERROR',
  'INTERNAL_ERROR',
] as const;

export type ErrorCode = (typeof errorCodes)[number];

export const errorResponseSchema = z.strictObject({
  error: z.strictObject({
    code: z.enum(errorCodes),
    message: z.string(),
    details: z.array(z.strictObject({ path: z.string(), code: z.string() })).optional(),
  }),
  requestId: z.string(),
});

export type ErrorResponse = z.infer<typeof errorResponseSchema>;
