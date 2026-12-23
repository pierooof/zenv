import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, onTestFinished, test } from 'vitest';
import { IntegrityError, type Keyring, withProjectCipher } from '../src/modules/crypto/index.ts';
import { assertKeyringComplete, rewrapKeys, rotateProjectKey, verifyAll } from '../src/modules/crypto/rotation.ts';
import { connect } from './db.ts';
import { startServer, testKeyring, type TestServer } from './server.ts';

const ops = connect('ops');
let s: TestServer;
beforeAll(async () => void (s = await startServer()));
afterAll(() => Promise.all([s.stop(), ops.$disconnect()]));

/** Proyecto real con una variable y `count` versiones: v1, v2… */
async function seed(count = 1) {
  const owner = await s.signUp();
  const projectId = await s.createProject(owner);
  const environment = await s.db.environment.findFirstOrThrow({ where: { projectId } });
  const variable = { id: randomUUID(), projectId, environmentId: environment.id, name: 'API_KEY' };
  const context = (version: number) => ({ environmentId: environment.id, variableId: variable.id, name: variable.name, version });
  await s.db.$transaction((tx) =>
    withProjectCipher(tx, testKeyring, projectId, async (cipher) => {
      await tx.variable.create({ data: { ...variable, currentVersion: count } });
      await tx.variableVersion.createMany({
        data: Array.from({ length: count }, (_, i) => ({
          projectId, variableId: variable.id, version: i + 1, authorId: owner.id, ...cipher.encrypt(context(i + 1), `v${i + 1}`),
        })),
      });
    }),
  );
  const read = (keyring: Keyring = testKeyring) =>
    s.db.$transaction((tx) =>
      withProjectCipher(tx, keyring, projectId, async (cipher) =>
        (await tx.variableVersion.findMany({ where: { variableId: variable.id }, orderBy: { version: 'asc' } })).map((row) =>
          cipher.decrypt(context(row.version), row),
        ),
      ),
    );
  return { owner, projectId, variable, context, read };
}
const values = (count: number) => Array.from({ length: count }, (_, i) => `v${i + 1}`);

test('T-INT-02: un valor fuera de su sitio no se descifra', async () => {
  const { projectId, variable, context } = await seed();
  const other = await seed();
  const row = await s.db.variableVersion.findFirstOrThrow({ where: { variableId: variable.id } });
  const decrypt = (project: string, change: object) =>
    s.db.$transaction((tx) => withProjectCipher(tx, testKeyring, project, async (cipher) => cipher.decrypt({ ...context(1), ...change }, row)));
  expect(await decrypt(projectId, {})).toBe('v1');
  for (const change of [{ environmentId: randomUUID() }, { variableId: randomUUID() }, { name: 'OTRA' }, { version: 2 }]) {
    await expect(decrypt(projectId, change)).rejects.toThrow(IntegrityError);
  }
  await expect(decrypt(other.projectId, {})).rejects.toThrow(IntegrityError);
});

test('T-ROT-01: rotar la KEK conserva los valores y deja de usar la anterior', async () => {
  await expect(assertKeyringComplete(s.db, testKeyring)).resolves.toBeUndefined();
  const { projectId, read } = await seed(2);
  // Las demás pruebas comparten la base de datos y no conocen k2.
  onTestFinished(async () => void (await s.db.project.delete({ where: { id: projectId } })));
  const k2 = randomBytes(32);
  const both: Keyring = { active: 'k2', keys: { ...testKeyring.keys, k2 } };
  // Dos a la vez: solo una recifra la clave.
  const counts = await Promise.all([rewrapKeys(ops, both, projectId), rewrapKeys(ops, both, projectId)]);
  expect(counts.toSorted()).toEqual([0, 1]);
  expect(await rewrapKeys(ops, both, projectId)).toBe(0);
  expect(await read({ active: 'k2', keys: { k2 } })).toEqual(['v1', 'v2']);
  await expect(assertKeyringComplete(s.db, { active: 'k9', keys: { k9: k2 } })).rejects.toThrow(/k1/);
});

test('T-ROT-02: rotar la DEK recifra el historial y borra la anterior', async () => {
  const { projectId, read } = await seed(5);
  const before = await s.db.variableVersion.findMany({ where: { projectId } });
  expect(await rotateProjectKey(ops, testKeyring, projectId, 2)).toBe(5);
  expect(await read()).toEqual(values(5));
  const keys = await s.db.projectKey.findMany({ where: { projectId } });
  expect(keys.map((k) => [k.version, k.status])).toEqual([[2, 'ACTIVE']]);
  const after = await s.db.variableVersion.findMany({ where: { projectId } });
  expect(after.some((row) => before.some((old) => Buffer.from(old.ciphertext).equals(row.ciphertext)))).toBe(false);
});

test('T-ROT-03: una rotación interrumpida se reanuda', async () => {
  const { projectId, read } = await seed(5);
  let batches = 0;
  // Se corta al empezar el tercer paso: la clave nueva ya existe y solo hay un lote recifrado.
  const failing = new Proxy(ops, {
    get: (target, name) => {
      if (name === '$transaction' && ++batches === 3) throw new Error('corte');
      const value = Reflect.get(target, name);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  await expect(rotateProjectKey(failing, testKeyring, projectId, 2)).rejects.toThrow('corte');
  expect(await s.db.projectKey.count({ where: { projectId } })).toBe(2);
  expect(await read()).toEqual(values(5));
  expect(await rotateProjectKey(ops, testKeyring, projectId, 2)).toBe(3);
  expect(await s.db.projectKey.count({ where: { projectId } })).toBe(1);
  expect(await read()).toEqual(values(5));
});

test('la verificación encuentra los valores dañados y no muestra ninguno', async () => {
  const { projectId, variable } = await seed(2);
  await ops.variableVersion.update({
    where: { variableId_version: { variableId: variable.id, version: 2 } },
    data: { tag: new Uint8Array(16) },
  });
  const { failures } = await verifyAll(ops, testKeyring);
  expect(failures.filter((f) => f.includes(projectId))).toEqual([`proyecto ${projectId}, variable ${variable.id}, versión 2`]);
});

test('la verificación no confunde una clave maestra ausente con un dato dañado', async () => {
  await seed();
  await expect(verifyAll(ops, { active: 'k9', keys: { k9: randomBytes(32) } })).rejects.toThrow('Falta la clave maestra');
});

test('T-ROT-03: no retira la clave anterior mientras quede un valor sin recifrar', async () => {
  const { projectId, read } = await seed(2);
  await ops.$transaction(async (tx) => {
    // Otra rotación tiene tomada una fila.
    await tx.$queryRaw`SELECT 1 FROM variable_versions WHERE project_id = ${projectId}::uuid AND version = 1 FOR UPDATE`;
    await expect(rotateProjectKey(ops, testKeyring, projectId)).rejects.toThrow('Quedan versiones por recifrar');
  });
  expect(await read()).toEqual(values(2));
  expect(await rotateProjectKey(ops, testKeyring, projectId)).toBe(1);
  expect(await read()).toEqual(values(2));
});

test('sin clave activa no se cifra, y sin la clave de un valor no se lee', async () => {
  const { projectId, context } = await seed();
  await expect(rotateProjectKey(ops, testKeyring, randomUUID())).rejects.toThrow('no tiene clave');
  await ops.projectKey.updateMany({ where: { projectId }, data: { status: 'RETIRING' } });
  const use = (run: Parameters<typeof withProjectCipher>[3]) => s.db.$transaction((tx) => withProjectCipher(tx, testKeyring, projectId, run));
  await expect(use(async (cipher) => cipher.encrypt(context(1), 'x'))).rejects.toThrow('clave activa');
  const row = await s.db.variableVersion.findFirstOrThrow({ where: { projectId } });
  await expect(use(async (cipher) => cipher.decrypt(context(1), { ...row, keyVersion: 7 }))).rejects.toThrow(IntegrityError);
});
