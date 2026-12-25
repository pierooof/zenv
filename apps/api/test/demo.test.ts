import { randomUUID } from 'node:crypto';
import { DEMO_USER_ID } from '@zenv/shared';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { seedDemo } from '../src/demo.ts';
import { connect } from './db.ts';
import { expectError, password, startServer, testKeyring } from './server.ts';

let s: Awaited<ReturnType<typeof startServer>>;
const ops = connect('ops');
const demoEmail = 'demo@zenv.invalid';

beforeAll(async () => {
  s = await startServer({ demoLoginEnabled: true });
  await seedDemo(s.db, ops, testKeyring);
});
afterAll(async () => {
  await s.stop();
  await ops.$disconnect();
});

type Row = { id: string; name: string; value: string | null };

async function visit() {
  const c = s.client();
  expect((await c.post('/auth/demo')).status).toBe(204);
  const list = (await c.get('/projects')).body as { id: string; name: string; role: string; environments: Row[] }[];
  const project = list.find((p) => p.name === 'api-pagos')!;
  const base = (name: string) => `/projects/${project.id}/environments/${project.environments.find((e) => e.name === name)!.id}`;
  const find = async (environment: string, name: string) =>
    ((await c.get(`${base(environment)}/variables`)).body as Row[]).find((v) => v.name === name)!;
  return { ...c, list, project, p: `/projects/${project.id}`, base, find };
}

test('la demo entra sin contraseña y puede leer', async () => {
  const demo = await visit();
  expect((await demo.get('/me')).body).toMatchObject({ id: DEMO_USER_ID, name: 'Demo' });
  expect(demo.list.map((p) => [p.name, p.role])).toEqual([['api-pagos', 'ADMIN'], ['web-tienda', 'DEVELOPER']]);
  for (const path of ['/activity', `${demo.p}/history`, `${demo.p}/audit`, `${demo.p}/members`, `${demo.p}/invitations`]) {
    expect([path, (await demo.get(path)).status]).toEqual([path, 200]);
  }
  const { id } = await demo.find('Development', 'STRIPE_SECRET_KEY');
  const variable = `${demo.base('Development')}/variables/${id}`;
  expect((await demo.post(`${variable}/reveal`)).body).toEqual({ value: 'clave-falsa-de-prueba-3' });
  expect((await demo.post(`${variable}/versions/1/reveal`)).body).toEqual({ value: 'clave-falsa-de-prueba-1' });
  expect((await demo.post(`${demo.base('Development')}/export`)).body.content).toContain('CURRENCY=');

  const idOf = (name: string) => demo.project.environments.find((e) => e.name === name)!.id;
  const compared = await demo.post(`${demo.p}/environments/compare`, { left: idOf('Staging'), right: idOf('Production') });
  expect(new Set((compared.body as { status: string }[]).map((row) => row.status))).toEqual(new Set(['EQUAL', 'DIFFERENT', 'MISSING_RIGHT']));
});

test('la demo no lee entornos protegidos, ni recién entrada', async () => {
  const demo = await visit();
  const secret = await demo.find('Production', 'STRIPE_SECRET_KEY');
  expect(secret.value).toBeNull();
  const path = `${demo.base('Production')}/variables/${secret.id}`;
  for (const url of [`${path}/reveal`, `${path}/versions/1/reveal`, `${demo.base('Production')}/export`]) {
    expectError(await demo.post(url), 403, 'DEMO_READ_ONLY');
  }
});

test('la demo no puede usar ninguna ruta de escritura', async () => {
  const readOnly = [
    '/auth/logout', '/projects/:p/environments/compare', '/projects/:p/environments/:e/export',
    '/projects/:p/environments/:e/variables/:v/reveal', '/projects/:p/environments/:e/variables/:v/versions/:n/reveal',
  ];
  const [demo, normal] = [await visit(), await s.signUp()];
  const { id: v } = await demo.find('Development', 'PORT');
  const environmentId = demo.project.environments[0]!.id;
  const state = async () => ({
    user: await s.db.user.findUnique({ where: { id: DEMO_USER_ID } }),
    project: await s.db.project.findUnique({
      where: { id: demo.project.id },
      include: { members: true, invitations: true, environments: { include: { variables: { include: { versions: true } } } } },
    }),
  });
  const before = await state();
  const allowed: string[] = [];
  let rejected = 0;
  // Recorre las rutas declaradas: una nueva queda cubierta sin tocar esta prueba.
  for (const { method, path, access } of s.routes) {
    if (method === 'get' || access === 'public') continue;
    if (readOnly.includes(path)) {
      allowed.push(path);
      continue;
    }
    const url = path.replace(':p', demo.project.id).replace(':e', environmentId).replace(':v', v)
      .replace(':userId', DEMO_USER_ID).replaceAll(/:\w+/g, () => randomUUID());
    const res = await demo[method](url, {});
    expect([method, path, res.status, res.body?.error?.code]).toEqual([method, path, 403, 'DEMO_READ_ONLY']);
    rejected++;
    // La misma petición de un usuario normal llega a su validación o a sus permisos de siempre.
    if (path !== '/me') expect((await normal[method](url, {})).body?.error?.code).not.toBe('DEMO_READ_ONLY');
  }
  expect(allowed.toSorted()).toEqual(readOnly.toSorted());
  expect(rejected).toBeGreaterThan(15);
  expect(await state()).toEqual(before);
});

test('nadie entra en la demo con contraseña ni le envía correos', async () => {
  const c = s.client();
  expectError(await c.post('/auth/login', { email: demoEmail, password }), 401, 'INVALID_CREDENTIALS');
  expect((await c.post('/auth/forgot-password', { email: demoEmail })).status).toBe(202);
  expect((await c.post('/auth/register', { email: demoEmail, name: 'X', password })).status).toBe(202);
  // Un correo posterior a una dirección normal sí sale: los anteriores ya habrían llegado.
  await s.signUp();
  expect(s.mails.filter((m) => m.to.endsWith('.invalid'))).toEqual([]);
  expectError(await c.post('/auth/login', { email: demoEmail, password }), 401, 'INVALID_CREDENTIALS');
});

test('un visitante no ve la IP ni las sesiones de los demás', async () => {
  const [one, two, outsider] = [await visit(), await visit(), await s.signUp('Nombre ajeno')];
  expectError(await outsider.get(one.p), 404, 'NOT_FOUND');
  const { id } = await one.find('Development', 'JWT_SECRET');
  await one.post(`${one.base('Development')}/variables/${id}/reveal`);
  const { items } = (await two.get(`${two.p}/audit`)).body as { items: { actor: string; ip: string | null }[] };
  const visits = items.filter((e) => e.actor === 'Demo');
  expect(items.map((e) => e.actor)).not.toContain('Nombre ajeno');
  expect(visits.length).toBeGreaterThan(0);
  expect(visits.filter((e) => e.ip !== null)).toEqual([]);
  expect((await two.get('/me/sessions')).body).toMatchObject([{ isCurrent: true, ip: null }]);
  expect(await s.db.session.count({ where: { userId: DEMO_USER_ID, ip: { not: null } } })).toBe(0);
  expect(await s.db.auditEvent.count({ where: { actorId: DEMO_USER_ID, projectId: { not: null }, ip: { not: null } } })).toBe(0);
});

test('salir cierra solo la sesión de ese visitante', async () => {
  const [one, two] = [await visit(), await visit()];
  const cookie = one.state.cookie;
  expect((await one.post('/auth/logout')).status).toBe(204);
  one.state.cookie = cookie;
  expectError(await one.get('/me'), 401, 'UNAUTHENTICATED');
  expect((await two.get('/me')).status).toBe(200);
});

test('los límites de la demo son por visitante, y entrar está limitado por IP', async () => {
  const [one, two] = [await visit(), await visit()];
  const path = `${one.base('Development')}/export`;
  for (let i = 0; i < 10; i++) expect((await one.post(path)).status).toBe(200);
  expectError(await one.post(path), 429, 'RATE_LIMITED');
  expect((await two.post(path)).status).toBe(200);

  const c = s.client();
  for (let i = 0; i < 10; i++) expect((await c.post('/auth/demo')).status).toBe(204);
  expectError(await c.post('/auth/demo'), 429, 'RATE_LIMITED');
});

test('con la variable apagada no hay demo, ni para quien ya había entrado', async () => {
  const demo = await visit();
  const off = await startServer({ jwtKey: s.config.jwtKey });
  try {
    const c = off.client();
    expect((await c.get('/config')).body).toMatchObject({ demoLoginEnabled: false });
    expectError(await c.post('/auth/demo'), 404, 'NOT_FOUND');
    c.state.cookie = demo.state.cookie;
    expectError(await c.get('/me'), 401, 'UNAUTHENTICATED');
  } finally {
    await off.stop();
  }
});

test('rehacer la demo borra lo de sus visitantes y no toca a nadie más', async () => {
  await seedDemo(s.db, ops, testKeyring);
  const demo = await visit();
  await demo.post(`${demo.base('Development')}/export`);
  const owner = await s.signUp();
  const { id: projectId } = (await owner.post('/projects', { name: 'propio' })).body as { id: string };
  const { id: environmentId } = await s.db.environment.findFirstOrThrow({ where: { projectId, isProtected: false } });
  await owner.post(`/projects/${projectId}/environments/${environmentId}/variables`, { name: 'A', value: 'x' });
  const others = async () => ({
    user: await s.db.user.findUnique({ where: { id: owner.id }, include: { sessions: true, memberships: true } }),
    project: await s.db.project.findUnique({ where: { id: projectId }, include: { keys: true, environments: { include: { variables: { include: { versions: true } } } } } }),
    events: await s.db.auditEvent.findMany({ where: { projectId }, orderBy: { id: 'asc' } }),
  });
  const before = await others();
  const seeded = { projectId: demo.project.id, actorId: { not: DEMO_USER_ID } };
  const events = await s.db.auditEvent.count({ where: seeded });

  expect(await seedDemo(s.db, ops, testKeyring)).toBe(await seedDemo(s.db, ops, testKeyring));
  expect(await others()).toEqual(before);
  expect(await s.db.auditEvent.count({ where: seeded })).toBe(events);
  expect(await s.db.auditEvent.count({ where: { ...seeded, actorId: DEMO_USER_ID } })).toBe(0);
  expect((await visit()).list).toHaveLength(2);
});
