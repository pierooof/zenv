import { z } from 'zod';
import { isoDate } from './auth.ts';
import { environmentListSchema } from './environments.ts';
import { invitableRoles, roles } from './rules.ts';

const name = z.string().trim().min(1).max(100);
const description = z.string().trim().max(500);
const role = z.enum(roles);
const invitableRole = z.enum(invitableRoles);

export const createProjectSchema = z.strictObject({ name, description: description.default('') });
export const updateProjectSchema = z.strictObject({ name: name.optional(), description: description.optional() });
export const transferProjectSchema = z.strictObject({ userId: z.uuid() });
export const updateMemberSchema = z.strictObject({ role: invitableRole });
export const inviteSchema = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  role: invitableRole,
});
export const acceptInvitationSchema = z.strictObject({ token: z.string().length(43) });

export const projectSchema = z.object({ id: z.string(), name: z.string(), description: z.string(), role });
export type Project = z.infer<typeof projectSchema>;

export const projectListSchema = z.array(
  projectSchema.extend({ environments: environmentListSchema, lastChangeAt: isoDate }),
);
export type ProjectListItem = z.infer<typeof projectListSchema>[number];

export const memberListSchema = z.array(
  z.object({ userId: z.string(), name: z.string(), email: z.string(), role }),
);
export type Member = z.infer<typeof memberListSchema>[number];

export const invitationListSchema = z.array(
  z.object({ id: z.string(), email: z.string(), role: invitableRole, expiresAt: isoDate }),
);
export type Invitation = z.infer<typeof invitationListSchema>[number];

export const acceptedInvitationSchema = z.object({ projectId: z.string() });
