import {
  createVariableSchema,
  revealedSchema,
  savedVariableSchema,
  updateVariableSchema,
  variableListSchema,
  versionListSchema,
} from '@zenv/shared';
import { z } from 'zod';
import type { Deps } from '../../deps.ts';
import type { Prisma } from '../../generated/prisma/client.ts';
import { HttpError } from '../../http/errors.ts';
import { limitPerUser, type Routes } from '../../http/route.ts';
import { audit } from '../audit/index.ts';
import { withProjectCipher } from '../crypto/index.ts';
import type { Access } from '../projects/authorize.ts';
import { insertVariables, listActive, lockEnvironment, readValues, readVersion, updateVariable } from './store.ts';

const base = '/projects/:p/environments/:e/variables';
const params = z.object({ v: z.uuid() });

async function findVariable(tx: Prisma.TransactionClient, access: Access, id: string) {
  const variable = await tx.variable.findFirst({
    where: { id, projectId: access.projectId, environmentId: access.environment!.id, deletedAt: null },
  });
  if (!variable) throw new HttpError(404, 'NOT_FOUND', 'No encontrado');
  return variable;
}

export function variableRoutes({ config }: Deps, routes: Routes) {
  const { keyring } = config;
  // Compartido por los dos revelados: frena a quien quiera extraerlo todo de uno en uno.
  const revealLimit = limitPerUser(60_000, 60);

  routes.inProject(
    { method: 'get', path: base, action: 'variable.read', response: variableListSchema },
    ({ tx, access }) =>
      withProjectCipher(tx, keyring, access.projectId, async (cipher) => {
        const { id, isProtected } = access.environment!;
        const variables = await listActive(tx, id);
        const values = await readValues(tx, cipher, isProtected ? [] : variables.filter((v) => !v.isSensitive));
        const authors = await tx.$queryRaw<{ id: string; name: string }[]>`
          SELECT v.id, u.name FROM variables v
          JOIN variable_versions vv ON vv.variable_id = v.id AND vv.version = v.current_version
          JOIN users u ON u.id = vv.author_id
          WHERE v.environment_id = ${id}::uuid AND v.deleted_at IS NULL`;
        const authorOf = new Map(authors.map((row) => [row.id, row.name]));
        return variables.map((v) => ({
          ...v,
          version: v.currentVersion,
          value: values.get(v.id) ?? null,
          masked: !values.has(v.id),
          updatedBy: authorOf.get(v.id),
        }));
      }),
  );

  routes.inProject(
    { method: 'post', path: base, action: 'variable.write', body: createVariableSchema, response: savedVariableSchema, status: 201 },
    ({ tx, access, body, session, meta }) =>
      withProjectCipher(tx, keyring, access.projectId, async (cipher) => {
        const scope = { projectId: access.projectId, environmentId: access.environment!.id, authorId: session.userId };
        await lockEnvironment(tx, scope.environmentId);
        const [created] = await insertVariables(tx, cipher, scope, [body]);
        const { id, name } = created!;
        await audit(tx, {
          action: 'variable.created', meta, actorId: session.userId, projectId: scope.projectId, environmentId: scope.environmentId,
          target: { type: 'variable', id }, metadata: { name },
        });
        return { id, version: 1 };
      }),
  );

  routes.inProject(
    { method: 'patch', path: `${base}/:v`, action: 'variable.write', params, body: updateVariableSchema, response: savedVariableSchema },
    ({ tx, access, params: { v }, body, session, meta }) =>
      withProjectCipher(tx, keyring, access.projectId, async (cipher) => {
        const variable = await findVariable(tx, access, v);
        const { projectId, environmentId, name } = variable;
        const { expectedVersion, ...fields } = body;
        const version = await updateVariable(tx, cipher, { projectId, environmentId, authorId: session.userId }, { variable, ...body });
        await audit(tx, {
          action: 'variable.updated', meta, actorId: session.userId, projectId, environmentId, target: { type: 'variable', id: v },
          metadata: { name, fromVersion: expectedVersion, toVersion: version, changed: Object.keys(fields) },
        });
        return { id: v, version };
      }),
  );

  routes.inProject(
    { method: 'delete', path: `${base}/:v`, action: 'variable.write', params },
    async ({ tx, access, params: { v }, session, meta }) => {
      const { name, projectId, environmentId } = await findVariable(tx, access, v);
      await tx.variable.update({ where: { id: v }, data: { deletedAt: new Date() } });
      await audit(tx, {
        action: 'variable.deleted', meta, actorId: session.userId, projectId, environmentId,
        target: { type: 'variable', id: v }, metadata: { name },
      });
    },
  );

  routes.inProject(
    { method: 'post', path: `${base}/:v/reveal`, action: 'variable.reveal', reauth: 'protected', demo: true, params, response: revealedSchema, limits: [revealLimit] },
    ({ tx, access, params: { v }, session, meta }) =>
      withProjectCipher(tx, keyring, access.projectId, async (cipher) => {
        const variable = await findVariable(tx, access, v);
        const { name, projectId, environmentId, currentVersion: version } = variable;
        await audit(tx, {
          action: 'variable.revealed', meta, actorId: session.userId, projectId, environmentId,
          target: { type: 'variable', id: v }, metadata: { name, version },
        });
        return { value: await readVersion(tx, cipher, variable, version) };
      }),
  );

  routes.inProject(
    { method: 'get', path: `${base}/:v/versions`, action: 'variable.read', params, response: versionListSchema },
    async ({ tx, access, params: { v } }) => {
      const { id } = await findVariable(tx, access, v);
      const versions = await tx.variableVersion.findMany({
        where: { variableId: id },
        select: { version: true, createdAt: true, author: { select: { name: true } } },
        orderBy: { version: 'desc' },
      });
      return versions.map((row) => ({ ...row, author: row.author.name }));
    },
  );

  routes.inProject(
    {
      method: 'post', path: `${base}/:v/versions/:n/reveal`, action: 'variable.reveal', reauth: 'protected', demo: true,
      params: params.extend({ n: z.coerce.number().int().positive().max(2 ** 31 - 1) }), response: revealedSchema, limits: [revealLimit],
    },
    ({ tx, access, params: { v, n }, session, meta }) =>
      withProjectCipher(tx, keyring, access.projectId, async (cipher) => {
        const variable = await findVariable(tx, access, v);
        const { name, projectId, environmentId } = variable;
        await audit(tx, {
          action: 'variable.version_revealed', meta, actorId: session.userId, projectId, environmentId,
          target: { type: 'variable', id: v }, metadata: { name, version: n },
        });
        return { value: await readVersion(tx, cipher, variable, n) };
      }),
  );
}
