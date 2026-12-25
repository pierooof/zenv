import { copySummarySchema, exportedSchema, importPreviewSchema, importSchema, previewSchema } from '@zenv/shared';
import type { Deps } from '../../deps.ts';
import { HttpError } from '../../http/errors.ts';
import { limitPerUser, type Routes } from '../../http/route.ts';
import { audit } from '../audit/index.ts';
import { withProjectCipher } from '../crypto/index.ts';
import { insertVariables, listActive, lockEnvironment, readValues, updateVariable, versionConflict } from '../variables/store.ts';
import { formatDotenv, parseDotenv } from './dotenv.ts';

const environmentPath = '/projects/:p/environments/:e';

export function transferRoutes({ config: { keyring } }: Deps, routes: Routes) {
  const limits = [limitPerUser(60_000, 10)];

  routes.inProject(
    { method: 'post', path: `${environmentPath}/import/preview`, action: 'variable.write', body: importPreviewSchema, response: previewSchema, limits },
    ({ tx, access, body }) =>
      withProjectCipher(tx, keyring, access.projectId, async (cipher) => {
        const { entries, errors, references } = parseDotenv(body.content);
        const existing = new Map((await listActive(tx, access.environment!.id)).map((v) => [v.name, v]));
        const values = await readValues(tx, cipher, entries.flatMap(({ name }) => existing.get(name) ?? []));
        return {
          errors,
          references,
          entries: entries.map(({ name, value, line }) => {
            const current = existing.get(name);
            const status = !current ? 'NEW' : values.get(current.id) === value ? 'UNCHANGED' : 'CHANGED';
            return { name, line, status, version: current?.currentVersion ?? null };
          }),
        };
      }),
  );

  routes.inProject(
    { method: 'post', path: `${environmentPath}/import`, action: 'variable.write', body: importSchema, response: copySummarySchema, limits },
    ({ tx, access, body, session, meta }) =>
      withProjectCipher(tx, keyring, access.projectId, async (cipher) => {
        const { entries, errors } = parseDotenv(body.content);
        if (errors.length) {
          const details = errors.map(({ line, code }) => ({ path: `línea ${line}`, code }));
          throw new HttpError(400, 'VALIDATION_ERROR', 'El archivo tiene errores', details);
        }
        const environmentId = access.environment!.id;
        const scope = { projectId: access.projectId, environmentId, authorId: session.userId };
        await lockEnvironment(tx, environmentId);
        const existing = new Map((await listActive(tx, environmentId)).map((v) => [v.name, v]));
        const expected = new Map(Object.entries(body.expectedVersions));
        for (const { name } of entries) {
          if (existing.get(name)?.currentVersion !== expected.get(name)) throw versionConflict();
        }

        const values = await readValues(tx, cipher, entries.flatMap(({ name }) => existing.get(name) ?? []));
        const added = entries.filter(({ name }) => !existing.has(name));
        await insertVariables(tx, cipher, scope, added.map(({ name, value }) => ({ name, value, isSensitive: true })));
        let updated = 0;
        for (const { name, value } of body.strategy === 'overwrite' ? entries : []) {
          const variable = existing.get(name);
          if (!variable || values.get(variable.id) === value) continue;
          await updateVariable(tx, cipher, scope, { variable, expectedVersion: variable.currentVersion, value });
          updated++;
        }
        const summary = { created: added.length, updated, skipped: entries.length - added.length - updated };
        await audit(tx, { action: 'environment.imported', meta, actorId: session.userId, projectId: scope.projectId, environmentId, metadata: summary });
        return { environmentId, ...summary };
      }),
  );

  routes.inProject(
    { method: 'post', path: `${environmentPath}/export`, action: 'variable.reveal', reauth: 'protected', demo: true, response: exportedSchema, limits },
    ({ tx, access, session, meta }) =>
      withProjectCipher(tx, keyring, access.projectId, async (cipher) => {
        const { id: environmentId } = access.environment!;
        const variables = await listActive(tx, environmentId);
        const values = await readValues(tx, cipher, variables);
        const lines = variables.map(({ id, name }) => {
          const line = formatDotenv(name, values.get(id)!);
          if (line === null) {
            throw new HttpError(422, 'VALUE_NOT_REPRESENTABLE', `El formato .env no puede conservar el valor exacto de ${name}`);
          }
          return `${line}\n`;
        });
        await audit(tx, {
          action: 'environment.exported', meta, actorId: session.userId, projectId: access.projectId, environmentId,
          metadata: { count: variables.length },
        });
        return { content: lines.join('') };
      }),
  );
}
