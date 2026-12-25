// Constantes y permisos que también usa la web. Sin Zod: así no entra en su bundle.
export const PASSWORD_MIN = 15;

export const LIMITS = {
  projectsPerUser: 20,
  environmentsPerProject: 10,
  membersPerProject: 50,
  variablesPerEnvironment: 500,
  valueBytes: 32 * 1024,
  importBytes: 256 * 1024,
} as const;

/** Usuario que comparten los visitantes de la demo. Fijo: nadie más puede tenerlo. */
export const DEMO_USER_ID = '00000000-0000-4000-8000-00000000de00';
export const isDemo = (userId: string) => userId === DEMO_USER_ID;

export const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** De menor a mayor: cada rol incluye los permisos de los anteriores. */
export const roles = ['VIEWER', 'DEVELOPER', 'ADMIN', 'OWNER'] as const;
export type Role = (typeof roles)[number];
export const invitableRoles = ['VIEWER', 'DEVELOPER', 'ADMIN'] as const;

/** Rol mínimo para cada acción, según si el entorno está protegido. */
const minimumRole = {
  'project.read': { normal: 'VIEWER', protected: 'VIEWER' },
  'member.read': { normal: 'VIEWER', protected: 'VIEWER' },
  'history.read': { normal: 'VIEWER', protected: 'VIEWER' },
  'variable.read': { normal: 'VIEWER', protected: 'VIEWER' },
  'variable.reveal': { normal: 'DEVELOPER', protected: 'ADMIN' },
  'variable.write': { normal: 'DEVELOPER', protected: 'ADMIN' },
  'project.update': { normal: 'ADMIN', protected: 'ADMIN' },
  'environment.manage': { normal: 'ADMIN', protected: 'ADMIN' },
  'member.manage': { normal: 'ADMIN', protected: 'ADMIN' },
  'audit.read': { normal: 'ADMIN', protected: 'ADMIN' },
  'project.transfer': { normal: 'OWNER', protected: 'OWNER' },
  'project.delete': { normal: 'OWNER', protected: 'OWNER' },
} as const satisfies Record<string, { normal: Role; protected: Role }>;

export type Action = keyof typeof minimumRole;
export const actions = Object.keys(minimumRole) as Action[];

const rank = (role: Role) => roles.indexOf(role);

export const can = (role: Role, action: Action, isProtected = false) =>
  rank(role) >= rank(minimumRole[action][isProtected ? 'protected' : 'normal']);

/** Admin gestiona a Developer y Viewer; Owner, también a Admin. Nadie gestiona a su igual ni concede su propio rol. */
export const canManageRole = (actor: Role, target: Role) => can(actor, 'member.manage') && rank(actor) > rank(target);
