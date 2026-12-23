// Operaciones de servidor sobre las claves. Se ejecutan con el rol zenv_ops, nunca por HTTP.
import type { Db } from '../../db.ts';
import type { Prisma } from '../../generated/prisma/client.ts';
import { audit } from '../audit/index.ts';
import { IntegrityError } from './cipher.ts';
import { newProjectKey, withProjectCipher } from './index.ts';
import { type Keyring, unwrapKey, wrapKey } from './keyring.ts';

const meta = { ip: null, requestId: null };
const lockProject = (tx: Prisma.TransactionClient, projectId: string) =>
  tx.$queryRaw`SELECT 1 FROM projects WHERE id = ${projectId}::uuid FOR UPDATE`;

/** Falla si la base de datos usa una KEK que no está en el archivo: mejor no arrancar que fallar al leer. */
export async function assertKeyringComplete(db: Db, keyring: Keyring) {
  const used = await db.projectKey.findMany({ distinct: ['kekId'], select: { kekId: true } });
  const missing = used.map((key) => key.kekId).filter((id) => !(id in keyring.keys));
  if (missing.length) throw new Error(`Faltan claves maestras que la base de datos todavía usa: ${missing.join(', ')}`);
}

/** Recifra con la KEK activa las claves de proyecto que usan otra. Se puede repetir. */
export async function rewrapKeys(db: Db, keyring: Keyring, projectId?: string): Promise<number> {
  const pending = await db.projectKey.findMany({ where: { kekId: { not: keyring.active }, ...(projectId && { projectId }) }, select: { projectId: true, version: true } });
  if (!pending.length) return 0;
  await audit(db, { action: 'keys.rotation_started', meta, metadata: { kind: 'KEK' } });
  let count = 0;
  for (const id of pending) {
    await db.$transaction(async (tx) => {
      await lockProject(tx, id.projectId);
      const row = await tx.projectKey.findUnique({ where: { projectId_version: id } });
      if (!row || row.kekId === keyring.active) return;
      const dek = unwrapKey(keyring, id, row);
      try {
        await tx.projectKey.update({ where: { projectId_version: id }, data: wrapKey(keyring, id, dek) });
        count++;
      } finally {
        dek.fill(0);
      }
    });
  }
  await audit(db, { action: 'keys.rotation_completed', meta, metadata: { kind: 'KEK' } });
  return count;
}

/** Cambia la clave de un proyecto y recifra todo su historial. Si se interrumpe, al repetirla continúa. */
export async function rotateProjectKey(db: Db, keyring: Keyring, projectId: string, batchSize = 100): Promise<number> {
  const active = await db.$transaction(async (tx) => {
    await lockProject(tx, projectId);
    const keys = await tx.projectKey.findMany({ where: { projectId } });
    const current = keys.find((key) => key.status === 'ACTIVE');
    if (!current) throw new Error('El proyecto no existe o no tiene clave');
    if (keys.some((key) => key.status === 'RETIRING')) return current.version;
    await tx.projectKey.update({ where: { projectId_version: { projectId, version: current.version } }, data: { status: 'RETIRING' } });
    const version = current.version + 1;
    await tx.projectKey.create({ data: newProjectKey(keyring, projectId, version) });
    await audit(tx, { action: 'keys.rotation_started', meta, projectId, metadata: { kind: 'DEK' } });
    return version;
  });

  let total = 0;
  for (;;) {
    const done = await db.$transaction((tx) => reencryptBatch(tx, keyring, projectId, active, batchSize), { timeout: 60_000 });
    if (!done) break;
    total += done;
  }

  await db.$transaction(async (tx) => {
    await lockProject(tx, projectId);
    if (await tx.variableVersion.count({ where: { projectId, keyVersion: { not: active } } })) {
      throw new Error('Quedan versiones por recifrar. Vuelve a ejecutar la orden');
    }
    const { count } = await tx.projectKey.deleteMany({ where: { projectId, status: 'RETIRING' } });
    if (count) await audit(tx, { action: 'keys.rotation_completed', meta, projectId, metadata: { kind: 'DEK' } });
  });
  return total;
}

async function reencryptBatch(tx: Prisma.TransactionClient, keyring: Keyring, projectId: string, active: number, size: number) {
  // SKIP LOCKED: dos rotaciones simultáneas se reparten el trabajo en lugar de repetirlo.
  const ids = await tx.$queryRaw<{ variableId: string; version: number }[]>`
    SELECT variable_id AS "variableId", version FROM variable_versions
    WHERE project_id = ${projectId}::uuid AND key_version <> ${active}
    LIMIT ${size} FOR UPDATE SKIP LOCKED`;
  if (!ids.length) return 0;
  const rows = await tx.variableVersion.findMany({ where: { OR: ids }, include: { variable: true } });
  return withProjectCipher(tx, keyring, projectId, async (cipher) => {
    for (const { variable, ...row } of rows) {
      const context = { environmentId: variable.environmentId, variableId: variable.id, name: variable.name, version: row.version };
      const encrypted = cipher.encrypt(context, cipher.decrypt(context, row));
      await tx.variableVersion.update({
        where: { variableId_version: { variableId: row.variableId, version: row.version } },
        data: encrypted,
      });
    }
    return rows.length;
  });
}

/** Descifra todo, sin mostrarlo, para comprobar que las claves y los datos son correctos. */
export async function verifyAll(db: Db, keyring: Keyring) {
  const keys = await db.projectKey.groupBy({ by: ['kekId'], _count: true });
  const failures: string[] = [];
  let checked = 0;
  for (const { id: projectId } of await db.project.findMany({ select: { id: true } })) {
    const variables = await db.variable.findMany({ where: { projectId } });
    await db.$transaction(
      (tx) =>
        withProjectCipher(tx, keyring, projectId, async (cipher) => {
          for (const variable of variables) {
            for (const row of await tx.variableVersion.findMany({ where: { variableId: variable.id } })) {
              try {
                cipher.decrypt({ environmentId: variable.environmentId, variableId: variable.id, name: variable.name, version: row.version }, row);
                checked++;
              } catch (error) {
                if (!(error instanceof IntegrityError)) throw error;
                failures.push(`proyecto ${projectId}, variable ${variable.id}, versión ${row.version}`);
              }
            }
          }
        }),
      { timeout: 600_000 },
    );
  }
  return { checked, failures, keks: Object.fromEntries(keys.map((key) => [key.kekId, key._count])) };
}
