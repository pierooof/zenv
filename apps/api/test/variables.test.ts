import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { rotateProjectKey } from '../src/modules/crypto/rotation.ts';
import { connect } from './db.ts';
import { expectError, password, startServer, testKeyring, type TestServer, type User } from './server.ts';

const ops = connect('ops');
let s: TestServer;
beforeAll(async () => void (s = await startServer()));
afterAll(() => Promise.all([s.stop(), ops.$disconnect()]));

async function setup() {
  const owner = await s.signUp();
  const p = await s.createProject(owner);
  return { owner, p, ...(await s.environments(owner, p)) };
}
async function create(user: User, path: string, name: string, value: string, extra = {}) {
  const res = await user.post(path, { name, value, ...extra });
  expect(res.status).toBe(201);
  return `${path}/${res.body.id}`;
}
const reveal = async (user: User, variable: string) => (await user.post(`${variable}/reveal`)).body.value;
const lastEvent = (projectId: string, action: string) =>
  s.db.auditEvent.findFirst({ where: { projectId, action }, orderBy: { createdAt: 'desc' } });

test('T-VAR-01: crear valida el nombre y el valor, y no admite repetidos', async () => {
  const { owner, dev } = await setup();
  await create(owner, dev.variables, 'API_KEY', 'uno');
  expectError(await owner.post(dev.variables, { name: 'API_KEY', value: 'x' }), 409, 'NAME_TAKEN');
  const bad = [['1A', 'x'], ['A-B', 'x'], ['A\n', 'x'], ['', 'x'], ['A', 'nul\0'], ['A', '\ud800'], ['A', 'ñ'.repeat(16_385)]];
  for (const [name, value] of bad) expectError(await owner.post(dev.variables, { name, value }), 400, 'VALIDATION_ERROR');
  expect(JSON.stringify((await owner.post(dev.variables, { name: 'A', value: 'marcador\0' })).body)).not.toContain('marcador');
  const big = await create(owner, dev.variables, 'BIG', 'ñ'.repeat(16_384));
  expect(await reveal(owner, big)).toBe('ñ'.repeat(16_384));
});

test('T-VAR-01: un entorno admite 500 variables', async () => {
  const { owner, p, dev } = await setup();
  await s.db.variable.createMany({
    data: Array.from({ length: 500 }, (_, i) => ({ id: randomUUID(), projectId: p, environmentId: dev.id, name: `V${i}` })),
  });
  expectError(await owner.post(dev.variables, { name: 'UNA_MAS', value: '' }), 422, 'LIMIT_REACHED');
});

test('T-VAR-02: editar crea una versión y detecta ediciones simultáneas', async () => {
  const { owner, p, dev } = await setup();
  const variable = await create(owner, dev.variables, 'API_KEY', 'uno');
  const edits = await Promise.all(['dos', 'tres'].map((value) => owner.patch(variable, { expectedVersion: 1, value })));
  expect(edits.map((e) => e.status).toSorted()).toEqual([200, 409]);
  const winner = edits[0]!.status === 200 ? 'dos' : 'tres';
  expect(await reveal(owner, variable)).toBe(winner);

  expect((await owner.patch(variable, { expectedVersion: 2, description: 'Clave' })).body.version).toBe(2);
  expect((await owner.get(`${variable}/versions`)).body.map((v: { version: number; author: string }) => [v.version, v.author])).toEqual([[2, 'Ana'], [1, 'Ana']]);
  expect((await owner.post(`${variable}/versions/1/reveal`)).body).toEqual({ value: 'uno' });
  expectError(await owner.post(`${variable}/versions/9/reveal`), 404, 'NOT_FOUND');
  expect((await lastEvent(p, 'variable.version_revealed'))?.metadata).toEqual({ name: 'API_KEY', version: 1 });
});

test('T-VAR-03: eliminar oculta la variable y libera el nombre', async () => {
  const { owner, dev } = await setup();
  const variable = await create(owner, dev.variables, 'API_KEY', 'uno');
  expect((await owner.delete(variable)).status).toBe(204);
  expect((await owner.get(dev.variables)).body).toEqual([]);
  for (const res of [await owner.post(`${variable}/reveal`), await owner.get(`${variable}/versions`), await owner.delete(variable), await owner.patch(variable, { expectedVersion: 1 })]) {
    expectError(res, 404, 'NOT_FOUND');
  }
  await create(owner, dev.variables, 'API_KEY', 'otra');
});

test('T-VAR-04: el listado solo muestra valores no sensibles de entornos sin proteger', async () => {
  const { owner, dev, prod } = await setup();
  const list = async (path: string) => (await owner.get(path)).body[0];
  const variable = await create(owner, dev.variables, 'LOG_LEVEL', 'debug');
  expect(await list(dev.variables)).toMatchObject({ name: 'LOG_LEVEL', isSensitive: true, value: null, masked: true, version: 1, updatedBy: 'Ana' });
  await owner.patch(variable, { expectedVersion: 1, isSensitive: false });
  expect(await list(dev.variables)).toMatchObject({ value: 'debug', masked: false });
  await create(owner, prod.variables, 'LOG_LEVEL', 'warn', { isSensitive: false });
  expect(await list(prod.variables)).toMatchObject({ value: null, masked: true });
});

test('T-PER-01: quién lee y escribe valores según el rol y el entorno', async () => {
  const { owner, p, dev, prod } = await setup();
  const users = [await s.addMember(owner, p, 'VIEWER'), await s.addMember(owner, p, 'DEVELOPER'), await s.addMember(owner, p, 'ADMIN')];
  const inDev = await create(owner, dev.variables, 'A', 'x');
  const inProd = await create(owner, prod.variables, 'A', 'x');
  const statuses = async (variable: string) =>
    Promise.all(users.map(async (u) => [(await u.get(`${variable}/versions`)).status, (await u.post(`${variable}/reveal`)).status, (await u.post(`${variable}/versions/1/reveal`)).status, (await u.patch(variable, { expectedVersion: 1, description: 'd' })).status]));
  expect(await statuses(inDev)).toEqual([[200, 403, 403, 403], [200, 200, 200, 200], [200, 200, 200, 200]]);
  expect(await statuses(inProd)).toEqual([[200, 403, 403, 403], [200, 403, 403, 403], [200, 200, 200, 200]]);

  await s.expireReauth(owner);
  expect((await owner.post(`${inDev}/reveal`)).status).toBe(200);
  expectError(await owner.post(`${inProd}/reveal`), 403, 'REAUTH_REQUIRED');
  await owner.post('/auth/reauthenticate', { password });
  expect((await owner.post(`${inProd}/reveal`)).status).toBe(200);
});

test('T-ACC-02: una variable solo existe en su entorno y su proyecto', async () => {
  const [a, b] = [await setup(), await setup()];
  const variable = await create(a.owner, a.dev.variables, 'A', 'x');
  const id = variable.split('/').at(-1);
  expectError(await a.owner.post(`${a.staging.variables}/${id}/reveal`), 404, 'NOT_FOUND');
  expectError(await b.owner.post(`${b.dev.variables}/${id}/reveal`), 404, 'NOT_FOUND');
  expectError(await b.owner.delete(`${b.dev.variables}/${id}`), 404, 'NOT_FOUND');
  expectError(await a.owner.post(`/projects/${a.p}/environments/compare`, { left: a.dev.id, right: b.dev.id }), 404, 'NOT_FOUND');
  expectError(await a.owner.post(`${a.dev.path}/duplicate`, { target: { environmentId: b.dev.id, strategy: 'skip' } }), 404, 'NOT_FOUND');
});

test('T-INT-02: un valor alterado no se devuelve y queda auditado', async () => {
  const { owner, p, dev } = await setup();
  const variable = await create(owner, dev.variables, 'A', 'x');
  await ops.variableVersion.updateMany({ where: { projectId: p }, data: { ciphertext: new Uint8Array([0]) } });
  expectError(await owner.post(`${variable}/reveal`), 500, 'INTEGRITY_ERROR');
  expect(await lastEvent(p, 'integrity.failed')).toMatchObject({ outcome: 'FAILURE', actorId: owner.id, environmentId: dev.id });
  expect(await lastEvent(p, 'variable.revealed')).toBeNull();
});

test('T-ENT-02: duplicar recifra, omite o sobrescribe', async () => {
  const { owner, p, dev, staging } = await setup();
  await create(owner, dev.variables, 'A', 'a');
  await create(owner, dev.variables, 'B', 'b');
  const target = await create(owner, staging.variables, 'B', 'propio', { isSensitive: false });
  const copy = async (strategy: string) => (await owner.post(`${dev.path}/duplicate`, { target: { environmentId: staging.id, strategy } })).body;

  expect(await copy('skip')).toEqual({ environmentId: staging.id, created: 1, updated: 0, skipped: 1 });
  expect(await reveal(owner, target)).toBe('propio');
  expect(await copy('overwrite')).toEqual({ environmentId: staging.id, created: 0, updated: 1, skipped: 1 });
  expect(await reveal(owner, target)).toBe('b');
  expect((await owner.get(staging.variables)).body.map((v: { isSensitive: boolean }) => v.isSensitive)).toEqual([true, true]);

  const rows = await s.db.variableVersion.findMany({ where: { projectId: p, variable: { name: 'A' } } });
  expect(rows).toHaveLength(2);
  expect(Buffer.from(rows[0]!.ciphertext).equals(rows[1]!.ciphertext)).toBe(false);
});

test('T-ENT-02: duplicar un entorno protegido exige permiso, contraseña y confirmación', async () => {
  const { owner, p, dev, prod } = await setup();
  const developer = await s.addMember(owner, p, 'DEVELOPER');
  await create(owner, prod.variables, 'A', 'x', { isSensitive: false });
  const toDev = { target: { environmentId: dev.id, strategy: 'skip' } };
  expectError(await developer.post(`${prod.path}/duplicate`, toDev), 403, 'FORBIDDEN');
  expectError(await developer.post(`${dev.path}/duplicate`, { target: { environmentId: prod.id, strategy: 'skip' } }), 403, 'FORBIDDEN');
  expectError(await developer.post(`${dev.path}/duplicate`, { target: { newName: 'QA' } }), 403, 'FORBIDDEN');
  expectError(await owner.post(`${prod.path}/duplicate`, toDev), 422, 'CONFIRMATION_REQUIRED');
  expect((await owner.post(`${prod.path}/duplicate`, { ...toDev, acceptUnprotected: true })).body.created).toBe(1);
  expect((await owner.get(dev.variables)).body[0]).toMatchObject({ isSensitive: true, value: null });

  const created = await owner.post(`${prod.path}/duplicate`, { target: { newName: 'Copia' } });
  expect(await s.db.environment.findUnique({ where: { id: created.body.environmentId } })).toMatchObject({ name: 'Copia', isProtected: true });
  await s.expireReauth(owner);
  expectError(await owner.post(`${prod.path}/duplicate`, { target: { newName: 'Otra' } }), 403, 'REAUTH_REQUIRED');
});

const expected = (same: string, diff: string) => [
  { name: 'DIFF', status: diff }, { name: 'ONLY_DEV', status: 'MISSING_RIGHT' },
  { name: 'ONLY_PROD', status: 'MISSING_LEFT' }, { name: 'SAME', status: same },
];

test('T-ENT-03: comparar da cinco estados y no permite adivinar Production', async () => {
  const { owner, p, dev, prod } = await setup();
  const developer = await s.addMember(owner, p, 'DEVELOPER');
  for (const [name, value] of [['SAME', 'x'], ['DIFF', 'x'], ['ONLY_DEV', 'x']] as const) await create(owner, dev.variables, name, value);
  for (const [name, value] of [['SAME', 'x'], ['DIFF', 'y'], ['ONLY_PROD', 'x']] as const) await create(owner, prod.variables, name, value);
  const compare = async (user: User) => (await user.post(`/projects/${p}/environments/compare`, { left: dev.id, right: prod.id })).body;
  expect(await compare(owner)).toEqual(expected('EQUAL', 'DIFFERENT'));
  expect(await compare(developer)).toEqual(expected('PRESENT_BOTH', 'PRESENT_BOTH'));
});

test('T-ROT-04: leer y escribir durante una rotación no pierde datos', async () => {
  const { owner, p, dev } = await setup();
  const variables = await Promise.all(Array.from({ length: 8 }, (_, i) => create(owner, dev.variables, `V${i}`, 'v1')));
  const work = async (variable: string) => {
    for (let version = 1; version <= 10; version++) {
      expect((await owner.patch(variable, { expectedVersion: version, value: `v${version + 1}` })).status).toBe(200);
      expect((await owner.get(dev.variables)).status).toBe(200);
    }
  };
  const progress = { done: false };
  const working = Promise.all(variables.map(work)).finally(() => (progress.done = true));
  const rotate = async () => {
    while (!progress.done) await rotateProjectKey(ops, testKeyring, p, 3);
  };
  await Promise.all([working, rotate()]);
  expect(await Promise.all(variables.map((v) => reveal(owner, v)))).toEqual(variables.map(() => 'v11'));
  expect(await s.db.variableVersion.count({ where: { projectId: p } })).toBe(88);
  expect(await s.db.projectKey.count({ where: { projectId: p } })).toBe(1);
});
