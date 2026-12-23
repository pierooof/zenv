import type { Role } from '@zenv/shared';
import { roleLabels } from '../../lib/labels.ts';

type Data = Record<string, unknown>;
type Settings = { name: string; isProtected: boolean };

const fields: Record<string, string> = { value: 'el valor', description: 'la descripción', isSensitive: 'si es sensible', name: 'el nombre' };
const list = (changed: unknown) => (changed as string[]).map((field) => fields[field] ?? field).join(', ');
const counts = (m: Data) => `${m['created']} creadas, ${m['updated']} actualizadas, ${m['skipped']} sin cambios`;
const role = (value: unknown) => roleLabels[value as Role];

function describeSettings(m: Data) {
  const [from, to] = [m['from'] as Settings, m['to'] as Settings];
  const changes = [
    from.name !== to.name && `renombró ${from.name} a ${to.name}`,
    from.isProtected !== to.isProtected && `${to.isProtected ? 'protegió' : 'dejó sin proteger'} ${to.name}`,
  ].filter(Boolean);
  return changes.join(' y ') || `guardó ${to.name} sin cambios`;
}

const descriptions: Record<string, (m: Data) => string> = {
  'project.created': () => 'creó el proyecto',
  'project.updated': (m) => `cambió ${list(m['changed'])} del proyecto`,
  'project.transferred': () => 'transfirió el proyecto',
  'member.invited': (m) => `invitó a una persona como ${role(m['role'])}`,
  'member.invitation_revoked': () => 'revocó una invitación',
  'member.joined': (m) => `se unió como ${role(m['role'])}`,
  'member.role_changed': (m) => `cambió un rol de ${role(m['from'])} a ${role(m['to'])}`,
  'member.removed': (m) => `quitó del proyecto a un ${role(m['role'])}, o salió`,
  'environment.created': (m) => `creó el entorno ${m['name']}`,
  'environment.updated': describeSettings,
  'environment.deleted': (m) => `eliminó el entorno ${m['name']}`,
  'environment.duplicated': (m) => `copió ${m['from']} en ${m['to']}: ${counts(m)}`,
  'environment.compared': (m) => `comparó ${m['left']} con ${m['right']}`,
  'environment.imported': (m) => `importó un archivo: ${counts(m)}`,
  'environment.exported': (m) => `exportó ${m['count']} variables`,
  'variable.created': (m) => `creó ${m['name']}`,
  'variable.updated': (m) => `cambió ${list(m['changed'])} de ${m['name']}${m['fromVersion'] === m['toVersion'] ? '' : ` (v${m['toVersion']})`}`,
  'variable.deleted': (m) => `eliminó ${m['name']}`,
  'variable.revealed': (m) => `vio el valor de ${m['name']}`,
  'variable.version_revealed': (m) => `vio la versión ${m['version']} de ${m['name']}`,
  'access.denied': (m) => `intentó algo sin permiso (${m['permission']})`,
  'integrity.failed': () => 'encontró un valor dañado o alterado',
  'keys.rotation_started': () => 'Empezó una rotación de claves',
  'keys.rotation_completed': () => 'Terminó una rotación de claves',
};

export const describe = (action: string, metadata: Data) => descriptions[action]?.(metadata) ?? action;
