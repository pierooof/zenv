import { afterAll, beforeAll, expect, test } from 'vitest';
import { expectError, password, startServer, type TestServer } from './server.ts';

let s: TestServer;
beforeAll(async () => void (s = await startServer()));
afterAll(() => s.stop());

async function setup() {
  const owner = await s.signUp();
  const p = await s.createProject(owner);
  const { dev, staging, prod } = await s.environments(owner, p);
  const load = (content: string, strategy = 'overwrite', expectedVersions = {}, path = dev.path) =>
    owner.post(`${path}/import`, { content, strategy, expectedVersions });
  const content = async (path = dev.path) => (await owner.post(`${path}/export`)).body.content as string;
  return { owner, p, dev, staging, prod, load, content };
}

test('T-IMP-04: vista previa, omitir y sobrescribir', async () => {
  const { owner, p, dev, load, content } = await setup();
  expect((await load('A=1\nB=2')).body).toEqual({ environmentId: dev.id, created: 2, updated: 0, skipped: 0 });
  const file = 'A=marcador\nB=2\nC=3';
  const preview = await owner.post(`${dev.path}/import/preview`, { content: file });
  expect(preview.body).toEqual({
    errors: [], references: [],
    entries: [
      { name: 'A', line: 1, status: 'CHANGED', version: 1 }, { name: 'B', line: 2, status: 'UNCHANGED', version: 1 }, { name: 'C', line: 3, status: 'NEW', version: null },
    ],
  });
  expect((await load(file, 'skip', { A: 1, B: 1 })).body).toMatchObject({ created: 1, updated: 0, skipped: 2 });
  expect(await content()).toBe('A=1\nB=2\nC=3\n');
  expect((await load(file, 'overwrite', { A: 1, B: 1, C: 1 })).body).toMatchObject({ created: 0, updated: 1, skipped: 2 });
  expect(await content()).toBe('A=marcador\nB=2\nC=3\n');
  const list = (await owner.get(dev.variables)).body;
  expect(list.map((v: { version: number; isSensitive: boolean }) => [v.version, v.isSensitive])).toEqual([[2, true], [1, true], [1, true]]);
  const events = await s.db.auditEvent.findMany({ where: { projectId: p } });
  expect(events.filter((e) => e.action === 'environment.imported')).toHaveLength(3);
  expect(JSON.stringify(events)).not.toContain('marcador');
});

test('T-IMP-02 y T-IMP-03: con errores o cambios de por medio no se aplica nada', async () => {
  const { owner, dev, load, content } = await setup();
  const invalid = await load('A=marcador\nA=2');
  expectError(invalid, 400, 'VALIDATION_ERROR');
  expect(invalid.body.error.details).toEqual([{ path: 'línea 2', code: 'DUPLICATE' }]);
  expect(JSON.stringify(invalid.body)).not.toContain('marcador');
  expect(await content()).toBe('');

  await owner.post(dev.variables, { name: 'B', value: 'ajeno' });
  expectError(await load('A=1\nB=2'), 409, 'VERSION_CONFLICT');
  expectError(await load('A=1\nB=2', 'overwrite', { B: 2 }), 409, 'VERSION_CONFLICT');
  expectError(await load('A=1\nB=2', 'overwrite', { A: 1, B: 1 }), 409, 'VERSION_CONFLICT');
  expect(await content()).toBe('B=ajeno\n');
});

test('T-IMP-03: superar el máximo del entorno revierte toda la importación', async () => {
  const { owner, dev, load, content } = await setup();
  await owner.post(dev.variables, { name: 'EXISTE', value: '' });
  const file = Array.from({ length: 500 }, (_, i) => `V${i}=x`).join('\n');
  expectError(await load(file), 422, 'LIMIT_REACHED');
  expect(await content()).toBe('EXISTE=\n');
});

test('T-IMP-04: el tamaño máximo es 256 KiB', async () => {
  const { load } = await setup();
  const line = `${'#'.repeat(1023)}\n`;
  expect((await load(line.repeat(256))).status).toBe(200);
  const tooBig = await load(`${line.repeat(256)}#`);
  expectError(tooBig, 400, 'VALIDATION_ERROR');
  expect(tooBig.body.error.details).toEqual([{ path: 'content', code: 'too_big' }]);
  expectError(await load('#'.repeat(1_100_000)), 413, 'PAYLOAD_TOO_LARGE');
});

test('T-EXP-02: permisos, contraseña reciente y valores no representables', async () => {
  const { owner, p, dev, prod, load } = await setup();
  const [viewer, developer] = [await s.addMember(owner, p, 'VIEWER'), await s.addMember(owner, p, 'DEVELOPER')];
  await load('A=1', 'skip', {}, prod.path);
  expectError(await viewer.post(`${dev.path}/export`), 403, 'FORBIDDEN');
  expectError(await viewer.post(`${dev.path}/import/preview`, { content: 'A=1' }), 403, 'FORBIDDEN');
  expect((await developer.post(`${dev.path}/export`)).status).toBe(200);
  expectError(await developer.post(`${prod.path}/export`), 403, 'FORBIDDEN');
  expectError(await developer.post(`${prod.path}/import/preview`, { content: 'A=1' }), 403, 'FORBIDDEN');
  await s.expireReauth(owner);
  expectError(await owner.post(`${prod.path}/export`), 403, 'REAUTH_REQUIRED');
  await owner.post('/auth/reauthenticate', { password });
  expect((await owner.post(`${prod.path}/export`)).body).toEqual({ content: 'A=1\n' });

  await owner.post(dev.variables, { name: 'CR', value: 'marcador\r' });
  const failed = await owner.post(`${dev.path}/export`);
  expectError(failed, 422, 'VALUE_NOT_REPRESENTABLE');
  expect(failed.body.error.message).toContain('CR');
  expect(JSON.stringify(failed.body)).not.toContain('marcador');
});
