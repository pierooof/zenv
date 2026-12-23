import { afterAll, beforeAll, expect, test } from 'vitest';
import { expectError, password, startServer, type TestServer } from './server.ts';

let s: TestServer;
beforeAll(async () => void (s = await startServer()));
afterAll(() => s.stop());

test('T-ENT-01: crear, renombrar, proteger y eliminar entornos', async () => {
  const owner = await s.signUp();
  const base = `/projects/${await s.createProject(owner)}/environments`;
  const created = await owner.post(base, { name: 'QA' });
  expect(created.body).toEqual({ id: created.body.id, name: 'QA', isProtected: false, variableCount: 0 });
  expectError(await owner.post(base, { name: ' QA ' }), 409, 'NAME_TAKEN');
  expectError(await owner.patch(`${base}/${created.body.id}`, { name: 'Production' }), 409, 'NAME_TAKEN');
  expect((await owner.patch(`${base}/${created.body.id}`, { name: 'QA' })).status).toBe(200);
  expect((await owner.patch(`${base}/${created.body.id}`, { name: 'Pruebas', isProtected: true })).body).toMatchObject({ name: 'Pruebas', isProtected: true });

  await s.expireReauth(owner);
  expectError(await owner.patch(`${base}/${created.body.id}`, { isProtected: false }), 403, 'REAUTH_REQUIRED');
  expect((await owner.patch(`${base}/${created.body.id}`, { name: 'Pre' })).status).toBe(200);
  expectError(await owner.delete(`${base}/${created.body.id}`), 403, 'REAUTH_REQUIRED');
  await owner.post('/auth/reauthenticate', { password });
  expect((await owner.delete(`${base}/${created.body.id}`)).status).toBe(204);
  expect((await owner.get(base)).body).toHaveLength(3);
});

test('T-ENT-01: solo Admin y Owner gestionan entornos, y hay un máximo', async () => {
  const owner = await s.signUp();
  const p = await s.createProject(owner);
  const base = `/projects/${p}/environments`;
  const dev = await s.addMember(owner, p, 'DEVELOPER');
  expect((await dev.get(base)).body).toHaveLength(3);
  expectError(await dev.post(base, { name: 'QA' }), 403, 'FORBIDDEN');
  for (let i = 0; i < 7; i++) expect((await owner.post(base, { name: `E${i}` })).status).toBe(201);
  expectError(await owner.post(base, { name: 'uno más' }), 422, 'LIMIT_REACHED');
});

test('T-ACC-02: un entorno de otro proyecto no existe, aunque ambos sean propios', async () => {
  const owner = await s.signUp();
  const [a, b] = [await s.createProject(owner), await s.createProject(owner)];
  const [{ id }] = (await owner.get(`/projects/${b}/environments`)).body;
  expectError(await owner.patch(`/projects/${a}/environments/${id}`, { name: 'x' }), 404, 'NOT_FOUND');
  expectError(await owner.delete(`/projects/${a}/environments/${id}`), 404, 'NOT_FOUND');
});
