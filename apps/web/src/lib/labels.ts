import type { Role } from '@zenv/shared';

export const roleLabels: Record<Role, string> = { VIEWER: 'Viewer', DEVELOPER: 'Developer', ADMIN: 'Admin', OWNER: 'Owner' };

export const roleHints: Record<Role, string> = {
  VIEWER: 'Ve nombres y valores no sensibles',
  DEVELOPER: 'Lee y edita los entornos no protegidos',
  ADMIN: 'Lee y edita todo, y gestiona entornos y miembros',
  OWNER: 'Control total, incluida la eliminación',
};
