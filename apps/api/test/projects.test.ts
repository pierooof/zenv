import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { expectError, password, startServer, type TestServer, type User } from './server.ts';

let s: TestServer;
beforeAll(async () => void (s = await startServer()));
afterAll(() => s.stop());

const oldSession = (user: User) => s.expireReauth(user);
const createProject = (owner: User) => s.createProject(owner);
const invite = (...args: Parameters<TestServer['invite']>) => s.invite(...args);
const addMember = (...args: Parameters<TestServer['addMember']>) => s.addMember(...args);
const actionsOf = async (projectId: string) =>
  (await s.db.auditEvent.findMany({ where: { projectId }, orderBy: { createdAt: 'asc' } })).map((e) => e.action);

test('T-PRJ-01: crear, editar, listar y eliminar un proyecto', async () => {
  const owner = await s.signUp();
  const p = await createProject(owner);
  const environments = await s.db.environment.findMany({ where: { projectId: p }, orderBy: { name: 'asc' } });
  expect(environments.map((e) => [e.name, e.isProtected])).toEqual([['Development', false], ['Production', true], ['Staging', false]]);

  expect((await owner.patch(`/projects/${p}`, { name: 'pagos', description: 'Cobros' })).body).toEqual({ id: p, name: 'pagos', description: 'Cobros', role: 'OWNER' });
  const { dev } = await s.environments(owner, p);
  await owner.post(dev.variables, { name: 'A', value: 'x' });
  const { id: deleted } = (await owner.post(dev.variables, { name: 'B', value: 'x' })).body;
  await owner.delete(`${dev.variables}/${deleted}`);
  expect((await owner.get('/projects')).body).toMatchObject([{
    id: p, name: 'pagos', role: 'OWNER',
    environments: [
      { id: dev.id, name: 'Development', isProtected: false, variableCount: 1 },
      { name: 'Staging', isProtected: false, variableCount: 0 },
      { name: 'Production', isProtected: true, variableCount: 0 },
    ],
  }]);
  expectError(await owner.patch(`/projects/${p}`, { id: randomUUID() }), 400, 'VALIDATION_ERROR');

  await oldSession(owner);
  expectError(await owner.delete(`/projects/${p}`), 403, 'REAUTH_REQUIRED');
  await owner.post('/auth/reauthenticate', { password });
  expect((await owner.delete(`/projects/${p}`)).status).toBe(204);
  expectError(await owner.get(`/projects/${p}`), 404, 'NOT_FOUND');
  expect(await actionsOf(p)).toEqual([
    'project.created', 'project.updated', 'variable.created', 'variable.created', 'variable.deleted', 'project.deleted', 'access.denied',
  ]);
});

test('T-PRJ-02: invitar y aceptar, solo con el correo invitado y una vez', async () => {
  const [owner, guest, stranger] = [await s.signUp(), await s.signUp('Luis'), await s.signUp()];
  const p = await createProject(owner);
  await invite(owner, p, guest, 'DEVELOPER');
  expectError(await invite(owner, p, guest, 'VIEWER'), 409, 'ALREADY_INVITED');
  const token = s.tokenFor(guest.email);
  expectError(await stranger.post('/invitations/accept', { token }), 403, 'FORBIDDEN');
  expect((await guest.post('/invitations/accept', { token })).status).toBe(200);
  expectError(await guest.post('/invitations/accept', { token }), 400, 'INVALID_TOKEN');
  expectError(await invite(owner, p, guest, 'VIEWER'), 409, 'ALREADY_MEMBER');
  expect((await guest.get(`/projects/${p}/members`)).body).toEqual([
    { userId: owner.id, name: 'Ana', email: owner.email, role: 'OWNER' },
    { userId: guest.id, name: 'Luis', email: guest.email, role: 'DEVELOPER' },
  ]);
});

test('T-PRJ-02: una invitación caducada, revocada o de alguien sin permiso no sirve', async () => {
  const [owner, guest] = [await s.signUp(), await s.signUp()];
  const p = await createProject(owner);
  const accept = () => guest.post('/invitations/accept', { token: s.tokenFor(guest.email) });

  await invite(owner, p, guest, 'VIEWER');
  await s.db.invitation.updateMany({ where: { projectId: p }, data: { expiresAt: new Date(0) } });
  expectError(await accept(), 400, 'INVALID_TOKEN');

  const received = () => s.mails.filter((m) => m.to === guest.email).length;
  const before = received();
  await invite(owner, p, guest, 'VIEWER');
  await expect.poll(received).toBe(before + 1);
  const [pending] = (await owner.get(`/projects/${p}/invitations`)).body;
  expect((await owner.delete(`/projects/${p}/invitations/${pending.id}`)).status).toBe(204);
  expectError(await accept(), 400, 'INVALID_TOKEN');

  const admin = await addMember(owner, p, 'ADMIN');
  await invite(admin, p, guest, 'DEVELOPER');
  await expect.poll(received).toBe(before + 2);
  await owner.patch(`/projects/${p}/members/${admin.id}`, { role: 'VIEWER' });
  expectError(await accept(), 400, 'INVALID_TOKEN');
});

test('T-PRJ-02: las invitaciones no sirven para enviar spam', async () => {
  const owner = await s.signUp();
  const p = (await owner.post('/projects', { name: 'texto-del-spammer' })).body.id;
  const send = (email: string) => owner.post(`/projects/${p}/invitations`, { email, role: 'VIEWER' });
  const emails = Array.from({ length: 5 }, () => `${randomUUID()}@zenv.test`);
  for (const email of emails) expect((await send(email)).status).toBe(201);
  expectError(await send(`${randomUUID()}@zenv.test`), 429, 'RATE_LIMITED');
  const received = () => s.mails.filter((m) => emails.includes(m.to));
  await expect.poll(() => received().length).toBe(5);
  expect(JSON.stringify(received())).not.toContain('texto-del-spammer');
});

test('T-PRJ-02: transferir deja un único Owner', async () => {
  const owner = await s.signUp();
  const p = await createProject(owner);
  const dev = await addMember(owner, p, 'DEVELOPER');
  expectError(await owner.post(`/projects/${p}/transfer`, { userId: randomUUID() }), 404, 'NOT_FOUND');
  expectError(await owner.post(`/projects/${p}/transfer`, { userId: owner.id }), 404, 'NOT_FOUND');
  expect((await owner.get(`/projects/${p}`)).body.role).toBe('OWNER');
  expect((await owner.post(`/projects/${p}/transfer`, { userId: dev.id })).status).toBe(204);
  const members = (await dev.get(`/projects/${p}/members`)).body;
  expect(Object.fromEntries(members.map((m: { userId: string; role: string }) => [m.userId, m.role]))).toEqual({ [owner.id]: 'ADMIN', [dev.id]: 'OWNER' });
});

test('T-PER-01: nadie gestiona a su igual, se asciende ni expulsa al Owner', async () => {
  const owner = await s.signUp();
  const p = await createProject(owner);
  const [admin, admin2, dev] = [await addMember(owner, p, 'ADMIN'), await addMember(owner, p, 'ADMIN'), await addMember(owner, p, 'DEVELOPER')];
  const member = (id: string) => `/projects/${p}/members/${id}`;
  expectError(await admin.patch(member(admin2.id), { role: 'VIEWER' }), 403, 'FORBIDDEN');
  expectError(await admin.patch(member(dev.id), { role: 'ADMIN' }), 403, 'FORBIDDEN');
  expectError(await admin.patch(member(admin.id), { role: 'ADMIN' }), 403, 'FORBIDDEN');
  expectError(await admin.delete(member(owner.id)), 403, 'FORBIDDEN');
  expectError(await admin.post(`/projects/${p}/invitations`, { email: 'x@zenv.test', role: 'ADMIN' }), 403, 'FORBIDDEN');
  expectError(await owner.patch(member(dev.id), { role: 'OWNER' }), 400, 'VALIDATION_ERROR');
  expectError(await owner.delete(member(owner.id)), 403, 'FORBIDDEN');
  expectError(await dev.delete(member(admin.id)), 403, 'FORBIDDEN');
  expect((await admin.patch(member(dev.id), { role: 'VIEWER' })).status).toBe(204);
  expect((await dev.delete(member(dev.id))).status).toBe(204);
});

test('T-ACC-04: un miembro expulsado o degradado pierde el acceso en la siguiente petición', async () => {
  const owner = await s.signUp();
  const p = await createProject(owner);
  const admin = await addMember(owner, p, 'ADMIN');
  expect((await admin.patch(`/projects/${p}`, { name: 'x' })).status).toBe(200);
  await owner.patch(`/projects/${p}/members/${admin.id}`, { role: 'VIEWER' });
  expectError(await admin.patch(`/projects/${p}`, { name: 'y' }), 403, 'FORBIDDEN');
  await owner.delete(`/projects/${p}/members/${admin.id}`);
  expectError(await admin.get(`/projects/${p}`), 404, 'NOT_FOUND');
});

test('T-PER-02 y T-ACC-01: cada ruta declara su acceso y las de proyecto ocultan su existencia', async () => {
  const [owner, stranger] = [await s.signUp(), await s.signUp()];
  const p = await createProject(owner);
  const { id: e } = await s.db.environment.findFirstOrThrow({ where: { projectId: p } });
  const isPublic = s.routes.filter((r) => r.access === 'public').map((r) => r.path);
  expect(isPublic.toSorted()).toEqual([
    '/auth/demo', '/auth/forgot-password', '/auth/login', '/auth/register', '/auth/resend-verification',
    '/auth/reset-password', '/auth/verify-email', '/config',
  ]);

  for (const { method, path, access } of s.routes) {
    if (access === 'public') continue;
    const url = path.replace(':p', p).replace(':e', e).replace(':n', '1').replaceAll(/:\w+/g, () => randomUUID());
    expectError(await s.client()[method](url, {}), 401, 'UNAUTHENTICATED');
    if (!path.includes('/projects/:p')) continue;
    expect(access).not.toBe('session');
    const attempt = await stranger[method](url, validBody(path));
    expect([method, path, attempt.status]).toEqual([method, path, 404]);
    const missing = await stranger[method](url.replace(p, randomUUID()), validBody(path));
    expect(missing.body.error).toEqual(attempt.body.error);
  }
});

/** El cuerpo se valida antes que el acceso, así que la prueba necesita uno válido. */
function validBody(path: string) {
  if (path.endsWith('/transfer')) return { userId: randomUUID() };
  if (path.endsWith('/members/:userId')) return { role: 'VIEWER' };
  if (path.endsWith('/invitations')) return { email: 'x@zenv.test', role: 'VIEWER' };
  if (path.endsWith('/environments')) return { name: 'QA' };
  if (path.endsWith('/variables')) return { name: 'A', value: '' };
  if (path.endsWith('/variables/:v')) return { expectedVersion: 1 };
  if (path.endsWith('/duplicate')) return { target: { newName: 'QA' } };
  if (path.endsWith('/preview')) return { content: '' };
  if (path.endsWith('/import')) return { content: '', strategy: 'skip', expectedVersions: {} };
  if (path.endsWith('/compare')) return { left: randomUUID(), right: randomUUID() };
  return {};
}
