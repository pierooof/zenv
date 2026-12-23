import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { purgeExpired } from '../src/maintenance.ts';
import { connect } from './db.ts';
import { expectError, startServer, type TestServer } from './server.ts';

const ops = connect('ops');
let s: TestServer;
beforeAll(async () => void (s = await startServer()));
afterAll(() => Promise.all([s.stop(), ops.$disconnect()]));

async function setup() {
  const owner = await s.signUp();
  const p = await s.createProject(owner);
  return { owner, p, ...(await s.environments(owner, p)) };
}
type Event = { action: string; actor: string; environment: string | null; metadata: object; ip?: string };

const days = (count: number) => new Date(Date.now() - count * 24 * 3600_000);

test('T-AUD-01: cada cambio produce su evento, con actor, fecha y sin valores', async () => {
  const { owner, p, dev, staging } = await setup();
  const { id } = (await owner.post(dev.variables, { name: 'A', value: 'marcador' })).body;
  const variable = `${dev.variables}/${id}`;
  await owner.patch(variable, { expectedVersion: 1, value: 'marcador-2' });
  await owner.post(`${variable}/reveal`);
  await owner.post(`${variable}/versions/1/reveal`);
  await owner.post(`${dev.path}/import`, { content: 'B=marcador', strategy: 'skip', expectedVersions: {} });
  await owner.post(`${dev.path}/export`);
  await owner.post(`${dev.path}/duplicate`, { target: { environmentId: staging.id, strategy: 'skip' } });
  await owner.post(`/projects/${p}/environments/compare`, { left: dev.id, right: staging.id });
  await owner.delete(variable);
  const qa = (await owner.post(`/projects/${p}/environments`, { name: 'QA' })).body.id;
  await owner.patch(`/projects/${p}/environments/${qa}`, { name: 'QA2' });
  await owner.delete(`/projects/${p}/environments/${qa}`);

  const audit = (await owner.get(`/projects/${p}/audit`)).body.items as Event[];
  expect(audit.map((e) => e.action).toReversed()).toEqual([
    'project.created', 'variable.created', 'variable.updated', 'variable.revealed', 'variable.version_revealed', 'environment.imported',
    'environment.exported', 'environment.duplicated', 'environment.compared', 'variable.deleted', 'environment.created', 'environment.updated', 'environment.deleted',
  ]);
  expect(audit.every((e) => e.actor === 'Ana' && e.ip?.startsWith('10.'))).toBe(true);

  const history = await owner.get(`/projects/${p}/history`);
  const items = history.body.items as Event[];
  expect(items.map((e) => e.action).toReversed()).toEqual([
    'variable.created', 'variable.updated', 'environment.imported', 'environment.duplicated', 'variable.deleted', 'environment.created', 'environment.updated', 'environment.deleted',
  ]);
  expect(items.at(-2)).toMatchObject({ environment: 'Development', metadata: { name: 'A', fromVersion: 1, toVersion: 2, changed: ['value'] } });
  expect(JSON.stringify(history.body)).not.toMatch(/"ip"|marcador/);
  expect(JSON.stringify(audit)).not.toContain('marcador');
});

test('T-AUD-03: el historial es para todos los miembros y la auditoría para Admin y Owner', async () => {
  const { owner, p } = await setup();
  const developer = await s.addMember(owner, p, 'DEVELOPER');
  expect((await developer.get(`/projects/${p}/history`)).status).toBe(200);
  expectError(await developer.get(`/projects/${p}/audit`), 403, 'FORBIDDEN');
  const [denied] = (await owner.get(`/projects/${p}/audit`)).body.items;
  expect(denied).toMatchObject({ action: 'access.denied', outcome: 'DENIED', actor: 'DEVELOPER', metadata: { permission: 'audit.read' } });
});

test('el historial se pagina y se filtra por entorno', async () => {
  const { owner, p, dev, staging } = await setup();
  await s.db.auditEvent.createMany({
    data: Array.from({ length: 120 }, (_, i) => ({ action: 'variable.deleted', projectId: p, environmentId: i % 2 ? dev.id : staging.id, metadata: { name: `V${i}` } })),
  });
  const seen: string[] = [];
  let cursor: string | null = '';
  const sizes: number[] = [];
  while (cursor !== null) {
    const { body }: { body: { items: { id: string }[]; nextCursor: string | null } } = await owner.get(`/projects/${p}/history${cursor && `?cursor=${cursor}`}`);
    sizes.push(body.items.length);
    seen.push(...body.items.map((e) => e.id));
    cursor = body.nextCursor;
  }
  expect(sizes).toEqual([50, 50, 20]);
  expect(new Set(seen).size).toBe(120);
  const filtered = (await owner.get(`/projects/${p}/history?environmentId=${dev.id}`)).body.items as Event[];
  expect(new Set(filtered.map((e) => e.environment))).toEqual(new Set(['Development']));
  expectError(await owner.get(`/projects/${p}/history?cursor=x`), 400, 'VALIDATION_ERROR');
});

test('la actividad reúne los últimos cambios de los proyectos de cada uno', async () => {
  const [a, foreign] = [await setup(), await setup()];
  const guest = await s.addMember(a.owner, a.p, 'VIEWER');
  const activity = async () => (await guest.get('/activity')).body as (Event & { projectId: string; project: string })[];
  expect(await activity()).toEqual([]);

  const own = (await guest.post('/projects', { name: 'propio' })).body.id;
  const { id } = (await a.owner.post(a.dev.variables, { name: 'A', value: 'marcador' })).body;
  await a.owner.post(`${a.dev.variables}/${id}/reveal`);
  await guest.post((await s.environments(guest, own)).staging.variables, { name: 'B', value: 'marcador' });
  await foreign.owner.post(foreign.dev.variables, { name: 'AJENA', value: 'marcador' });
  const items = await activity();
  expect(items).toMatchObject([
    { action: 'variable.created', actor: 'VIEWER', projectId: own, project: 'propio', environment: 'Staging', metadata: { name: 'B' } },
    { action: 'variable.created', actor: 'Ana', projectId: a.p, project: 'api-pagos', environment: 'Development', metadata: { name: 'A' } },
  ]);
  expect(JSON.stringify(items)).not.toMatch(/"ip"|marcador/);

  await s.db.auditEvent.createMany({
    data: Array.from({ length: 10 }, (_, i) => ({ action: 'variable.deleted', projectId: a.p, metadata: { name: `V${i}` } })),
  });
  expect(await activity()).toHaveLength(8);
  await a.owner.delete(`/projects/${a.p}/members/${guest.id}`);
  expect((await activity()).map((e) => e.projectId)).toEqual([own]);
});

test('T-AUD-04: si no se puede auditar, no hay cambio ni valor', async () => {
  const { owner, p, dev } = await setup();
  const { id } = (await owner.post(dev.variables, { name: 'A', value: 'marcador' })).body;
  // Una IP que PostgreSQL rechaza hace fallar solo la inserción del evento.
  const broken = { 'x-forwarded-for': 'no-es-una-ip' };
  for (const [path, body] of [
    [`${dev.variables}/${id}/reveal`, undefined], [`${dev.path}/export`, undefined], [dev.variables, { name: 'B', value: 'x' }],
    [`${dev.path}/import`, { content: 'C=1', strategy: 'skip', expectedVersions: {} }], [`${dev.path}/duplicate`, { target: { newName: 'QA' } }],
  ] as const) {
    const res = await owner.post(path, body, broken);
    expectError(res, 500, 'INTERNAL_ERROR');
    expect(JSON.stringify(res.body)).not.toContain('marcador');
  }
  expect(await s.db.variable.count({ where: { projectId: p } })).toBe(1);
  expect(await s.db.environment.count({ where: { projectId: p } })).toBe(3);
});

test('T-CIF-05: un valor no aparece en ninguna tabla ni en los logs', async () => {
  const { owner, dev } = await setup();
  const marker = `marcador-${randomUUID()}`;
  const { id } = (await owner.post(dev.variables, { name: 'A', value: marker, isSensitive: false })).body;
  await owner.post(`${dev.variables}/${id}/reveal`);
  await owner.post(`${dev.path}/import`, { content: `B=${marker}`, strategy: 'skip', expectedVersions: {} });
  await owner.post(dev.variables, { name: 'MAL', value: `${marker}\0` });
  const tables = await s.db.$queryRaw<{ name: string }[]>`SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  expect(tables.length).toBeGreaterThan(9);
  const forms = [marker, Buffer.from(marker).toString('hex'), Buffer.from(marker).toString('base64').slice(0, 40)];
  for (const { name } of tables) {
    for (const form of forms) {
      const [row] = await s.db.$queryRawUnsafe<{ count: bigint }[]>(`SELECT count(*) FROM "${name}" t WHERE t::text LIKE $1`, `%${form}%`);
      expect([name, row?.count]).toEqual([name, 0n]);
    }
  }
  for (const form of forms) expect(s.logs.join('')).not.toContain(form);
});

test('el mantenimiento borra solo lo caducado', async () => {
  const { owner, p, dev } = await setup();
  const variable = (name: string, deletedAt: Date | null) => ({ id: randomUUID(), projectId: p, environmentId: dev.id, name, deletedAt });
  await s.db.variable.createMany({ data: [variable('VIVA', null), variable('RECIENTE', days(89)), variable('ANTIGUA', days(91))] });
  await s.db.auditEvent.createMany({ data: [364, 366].map((n) => ({ action: `hace.${n}`, projectId: p, createdAt: days(n) })) });
  await purgeExpired(ops);
  const names = (await s.db.variable.findMany({ where: { projectId: p }, orderBy: { name: 'asc' } })).map((v) => v.name);
  expect(names).toEqual(['RECIENTE', 'VIVA']);
  const events = await s.db.auditEvent.findMany({ where: { projectId: p, action: { startsWith: 'hace.' } } });
  expect(events.map((e) => e.action)).toEqual(['hace.364']);
  expect((await owner.get('/me')).status).toBe(200);
});
