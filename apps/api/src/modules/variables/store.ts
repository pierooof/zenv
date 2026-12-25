// Lectura y escritura de valores. Todo pasa por aquí: edición, duplicado e importación.
import { randomUUID } from 'node:crypto';
import { LIMITS } from '@zenv/shared';
import type { Prisma } from '../../generated/prisma/client.ts';
import { HttpError } from '../../http/errors.ts';
import type { ProjectCipher } from '../crypto/index.ts';

type Tx = Prisma.TransactionClient;
type Row = { id: string; name: string; environmentId: string; currentVersion: number };
export type Scope = { projectId: string; environmentId: string; authorId: string };
export type NewVariable = { name: string; value: string; description?: string; isSensitive: boolean };
export type Change = {
  variable: Row;
  expectedVersion: number;
  value?: string | undefined;
  description?: string | undefined;
  isSensitive?: boolean | undefined;
};

export const contextOf = (variable: Row, version: number) => ({
  environmentId: variable.environmentId, variableId: variable.id, name: variable.name, version,
});

export const versionConflict = () =>
  new HttpError(409, 'VERSION_CONFLICT', 'Alguien ha cambiado esto mientras tanto. Vuelve a cargarlo y repite el cambio');

/** Las escrituras de un entorno van de una en una: así el máximo y los nombres repetidos se comprueban sin carreras. */
export const lockEnvironment = (tx: Tx, environmentId: string) =>
  tx.$queryRaw`SELECT 1 FROM environments WHERE id = ${environmentId}::uuid FOR NO KEY UPDATE`;

export const listActive = (tx: Tx, environmentId: string) =>
  tx.variable.findMany({ where: { environmentId, deletedAt: null }, orderBy: { name: 'asc' } });

/** Valores actuales descifrados, por identificador de variable. */
export async function readValues(tx: Tx, cipher: ProjectCipher, variables: Row[]): Promise<Map<string, string>> {
  if (!variables.length) return new Map();
  const rows = await tx.variableVersion.findMany({
    where: { OR: variables.map((v) => ({ variableId: v.id, version: v.currentVersion })) },
  });
  const byId = new Map(rows.map((row) => [row.variableId, row]));
  return new Map(
    variables.map((variable) => {
      const row = byId.get(variable.id);
      if (!row) throw new Error('Una variable no tiene su versión actual');
      return [variable.id, cipher.decrypt(contextOf(variable, row.version), row)];
    }),
  );
}

export async function readVersion(tx: Tx, cipher: ProjectCipher, variable: Row, version: number): Promise<string> {
  const row = await tx.variableVersion.findUnique({ where: { variableId_version: { variableId: variable.id, version } } });
  if (!row) throw new HttpError(404, 'NOT_FOUND', 'No encontrado');
  return cipher.decrypt(contextOf(variable, version), row);
}

/** Requiere `lockEnvironment`. */
export async function insertVariables(tx: Tx, cipher: ProjectCipher, scope: Scope, items: NewVariable[]) {
  const { projectId, environmentId, authorId } = scope;
  const active = { environmentId, deletedAt: null };
  if ((await tx.variable.count({ where: active })) + items.length > LIMITS.variablesPerEnvironment) {
    throw new HttpError(422, 'LIMIT_REACHED', `Un entorno admite ${LIMITS.variablesPerEnvironment} variables como máximo`);
  }
  if (await tx.variable.count({ where: { ...active, name: { in: items.map((item) => item.name) } } })) {
    throw new HttpError(409, 'NAME_TAKEN', 'Ya hay una variable con ese nombre');
  }
  const rows = items.map((item) => ({ ...item, id: randomUUID(), environmentId, currentVersion: 1 }));
  await tx.variable.createMany({
    data: rows.map(({ id, name, description = '', isSensitive }) => ({ id, projectId, environmentId, name, description, isSensitive })),
  });
  await tx.variableVersion.createMany({
    data: rows.map((row) => ({ variableId: row.id, projectId, version: 1, authorId, ...cipher.encrypt(contextOf(row, 1), row.value) })),
  });
  return rows.map(({ id, name }) => ({ id, name }));
}

/** Aplica un cambio si nadie se ha adelantado. Solo un valor nuevo crea una versión. */
export async function updateVariable(tx: Tx, cipher: ProjectCipher, scope: Scope, change: Change): Promise<number> {
  const { variable, expectedVersion, value, description, isSensitive } = change;
  const version = value === undefined ? expectedVersion : expectedVersion + 1;
  const { count } = await tx.variable.updateMany({
    where: { id: variable.id, currentVersion: expectedVersion, deletedAt: null },
    data: {
      currentVersion: version,
      ...(description !== undefined && { description }),
      ...(isSensitive !== undefined && { isSensitive }),
    },
  });
  if (!count) throw versionConflict();
  if (value !== undefined) {
    await tx.variableVersion.create({
      data: {
        variableId: variable.id, projectId: scope.projectId, version, authorId: scope.authorId,
        ...cipher.encrypt(contextOf(variable, version), value),
      },
    });
  }
  return version;
}
