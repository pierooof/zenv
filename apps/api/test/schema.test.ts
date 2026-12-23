import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, expect, test } from 'vitest';
import type { Prisma } from '../src/generated/prisma/client.ts';
import { connect } from './db.ts';

const app = connect('app');
const ops = connect('ops');
afterAll(() => Promise.all([app.$disconnect(), ops.$disconnect()]));

const bytes = (length: number) => new Uint8Array(randomBytes(length));
const createUser = () =>
  app.user.create({ data: { email: `${randomUUID()}@zenv.test`, name: 'Ana', passwordHash: 'x' } });
const keyData = (projectId: string, version = 1) => ({
  projectId, version, wrappedKey: bytes(32), nonce: bytes(12), tag: bytes(16), kekId: 'k1',
});
const versionData = (projectId: string, variableId: string, authorId: string) => ({
  projectId, variableId, authorId, version: 1, keyVersion: 1, ciphertext: bytes(5), nonce: bytes(12), tag: bytes(16),
});

/** Proyecto con dueño, clave, entorno y una variable con su primera versión. */
async function seed() {
  const user = await createUser();
  const project = await app.project.create({
    data: { name: 'p', members: { create: { userId: user.id, role: 'OWNER' } } },
  });
  await app.projectKey.create({ data: keyData(project.id) });
  const environment = await app.environment.create({ data: { projectId: project.id, name: 'Development' } });
  const variable = await app.variable.create({
    data: { id: randomUUID(), projectId: project.id, environmentId: environment.id, name: 'API_KEY' },
  });
  await app.variableVersion.create({ data: versionData(project.id, variable.id, user.id) });
  return { user, project, environment, variable };
}

const denied = /permission denied/;

test('eliminar un proyecto borra todo lo suyo y conserva la auditoría', async () => {
  const { project, variable } = await seed();
  await app.auditEvent.create({ data: { action: 'project.deleted', projectId: project.id } });
  await app.project.delete({ where: { id: project.id } });
  const where = { projectId: project.id };
  expect(await app.environment.count({ where })).toBe(0);
  expect(await app.projectKey.count({ where })).toBe(0);
  expect(await app.projectMember.count({ where })).toBe(0);
  expect(await app.variableVersion.count({ where: { variableId: variable.id } })).toBe(0);
  expect(await app.auditEvent.count({ where })).toBe(1);
});

test('T-AUD-03: la aplicación no puede modificar ni borrar la auditoría', async () => {
  const { id } = await app.auditEvent.create({ data: { action: 'prueba' } });
  await expect(app.auditEvent.update({ where: { id }, data: { action: 'x' } })).rejects.toThrow(denied);
  await expect(app.auditEvent.delete({ where: { id } })).rejects.toThrow(denied);
  await expect(app.$executeRaw`TRUNCATE audit_events`).rejects.toThrow(denied);
});

test('la aplicación no puede modificar versiones, claves ni la identidad de una variable', async () => {
  const { project, variable } = await seed();
  const where = { id: variable.id };
  await expect(app.variableVersion.updateMany({ where: { variableId: variable.id }, data: { tag: bytes(16) } })).rejects.toThrow(denied);
  await expect(app.variableVersion.deleteMany({ where: { variableId: variable.id } })).rejects.toThrow(denied);
  await expect(app.projectKey.updateMany({ where: { projectId: project.id }, data: { kekId: 'x' } })).rejects.toThrow(denied);
  await expect(app.variable.update({ where, data: { name: 'OTRO' } })).rejects.toThrow(denied);
  await expect(app.variable.delete({ where })).rejects.toThrow(denied);
  const updated = await app.variable.update({ where, data: { description: 'nueva', currentVersion: 2 } });
  expect(updated.description).toBe('nueva');
});

test('la aplicación no puede cambiar el esquema', async () => {
  await expect(app.$executeRaw`CREATE TABLE intrusa (id int)`).rejects.toThrow(denied);
  await expect(app.$executeRaw`ALTER TABLE users ADD COLUMN x int`).rejects.toThrow(/must be owner/);
});

test('operaciones puede rotar y purgar, pero no leer usuarios ni cambiar autoría', async () => {
  const { project, variable } = await seed();
  await ops.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM projects WHERE id = ${project.id}::uuid FOR UPDATE`;
    await tx.projectKey.update({ where: { projectId_version: { projectId: project.id, version: 1 } }, data: { status: 'RETIRING' } });
    await tx.projectKey.create({ data: keyData(project.id, 2) });
    await tx.variableVersion.updateMany({ where: { projectId: project.id }, data: { keyVersion: 2, ciphertext: bytes(5) } });
    await tx.projectKey.delete({ where: { projectId_version: { projectId: project.id, version: 1 } } });
  });
  await expect(ops.user.findMany()).rejects.toThrow(denied);
  await expect(ops.variableVersion.updateMany({ data: { authorId: randomUUID() } })).rejects.toThrow(denied);
  await ops.variable.delete({ where: { id: variable.id } });
  expect(await app.variableVersion.count({ where: { variableId: variable.id } })).toBe(0);
});

test('no se puede borrar una clave en uso', async () => {
  const { project } = await seed();
  await expect(ops.projectKey.deleteMany({ where: { projectId: project.id } })).rejects.toThrow(/foreign key/i);
  expect(await app.projectKey.count({ where: { projectId: project.id } })).toBe(1);
});

test('impide relaciones entre proyectos distintos', async () => {
  const [a, b] = [await seed(), await seed()];
  const variable = { id: randomUUID(), projectId: a.project.id, environmentId: b.environment.id, name: 'X' };
  await expect(app.variable.create({ data: variable })).rejects.toMatchObject({ code: 'P2003' });
  const version = { ...versionData(b.project.id, a.variable.id, a.user.id), version: 2 };
  await expect(app.variableVersion.create({ data: version })).rejects.toMatchObject({ code: 'P2003' });
});

test('un solo Owner y una sola clave activa por proyecto', async () => {
  const { project } = await seed();
  const other = await createUser();
  const member = { projectId: project.id, userId: other.id };
  await expect(app.projectMember.create({ data: { ...member, role: 'OWNER' } })).rejects.toMatchObject({ code: 'P2002' });
  await app.projectMember.create({ data: { ...member, role: 'ADMIN' } });
  await expect(app.projectKey.create({ data: keyData(project.id, 2) })).rejects.toMatchObject({ code: 'P2002' });
});

test('el nombre de una variable es único entre las no eliminadas', async () => {
  const { project, environment, variable } = await seed();
  const again = () =>
    app.variable.create({
      data: { id: randomUUID(), projectId: project.id, environmentId: environment.id, name: variable.name },
    });
  await expect(again()).rejects.toMatchObject({ code: 'P2002' });
  await app.variable.update({ where: { id: variable.id }, data: { deletedAt: new Date() } });
  await again();
});

test('una sola invitación pendiente por correo y nunca como Owner', async () => {
  const { user, project } = await seed();
  const invite = (extra: Partial<Prisma.InvitationUncheckedCreateInput> = {}) =>
    app.invitation.create({
      data: {
        projectId: project.id, email: 'luis@zenv.test', role: 'VIEWER', tokenHash: bytes(32),
        invitedById: user.id, expiresAt: new Date(), ...extra,
      },
    });
  await expect(invite({ role: 'OWNER' })).rejects.toThrow(/invitations_role/);
  const { id } = await invite();
  await expect(invite()).rejects.toMatchObject({ code: 'P2002' });
  await app.invitation.update({ where: { id }, data: { revokedAt: new Date() } });
  await invite();
});

test('las restricciones CHECK rechazan datos mal formados', async () => {
  const { user, project, environment, variable } = await seed();
  const name = (value: string) =>
    app.variable.create({ data: { id: randomUUID(), projectId: project.id, environmentId: environment.id, name: value } });
  for (const bad of ['1A', 'A-B', '', 'A\nB', 'A'.repeat(256)]) await expect(name(bad)).rejects.toThrow(/variables_name/);
  const version = { ...versionData(project.id, variable.id, user.id), version: 2 };
  for (const bad of [{ tag: bytes(4) }, { nonce: bytes(8) }, { ciphertext: bytes(32_769) }]) {
    await expect(app.variableVersion.create({ data: { ...version, ...bad } })).rejects.toThrow(/variable_versions_lengths/);
  }
  await expect(app.user.create({ data: { email: `A${randomUUID()}@zenv.test`, name: 'x', passwordHash: 'x' } })).rejects.toThrow(/users_email_lowercase/);
});
