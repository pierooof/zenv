import { expect, test } from 'vitest';
import { type Action, actions, can, canManageRole, roles } from './rules.ts';

// Copia a mano de la matriz de docs/PROJECT_PLAN.md (14.1), a propósito sin derivarla del código.
// Orden: Viewer, Developer, Admin, Owner.
const expected: Record<Action, { normal: string; protected: string }> = {
  'project.read': { normal: '1111', protected: '1111' },
  'member.read': { normal: '1111', protected: '1111' },
  'history.read': { normal: '1111', protected: '1111' },
  'variable.read': { normal: '1111', protected: '1111' },
  'variable.reveal': { normal: '0111', protected: '0011' },
  'variable.write': { normal: '0111', protected: '0011' },
  'project.update': { normal: '0011', protected: '0011' },
  'environment.manage': { normal: '0011', protected: '0011' },
  'member.manage': { normal: '0011', protected: '0011' },
  'audit.read': { normal: '0011', protected: '0011' },
  'project.transfer': { normal: '0001', protected: '0001' },
  'project.delete': { normal: '0001', protected: '0001' },
};

test('T-PER-01: cada rol puede exactamente lo que dice la matriz', () => {
  for (const action of actions) {
    const row = (isProtected: boolean) => roles.map((role) => Number(can(role, action, isProtected))).join('');
    expect([action, row(false), row(true)]).toEqual([action, expected[action].normal, expected[action].protected]);
  }
});

test('T-PER-01: solo se gestionan roles inferiores, desde Admin', () => {
  const managed = Object.fromEntries(roles.map((actor) => [actor, roles.filter((target) => canManageRole(actor, target))]));
  expect(managed).toEqual({ VIEWER: [], DEVELOPER: [], ADMIN: ['VIEWER', 'DEVELOPER'], OWNER: ['VIEWER', 'DEVELOPER', 'ADMIN'] });
});
