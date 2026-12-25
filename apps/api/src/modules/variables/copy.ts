// Operaciones entre dos entornos del mismo proyecto.
import { can, compareSchema, comparisonSchema, copySummarySchema, duplicateSchema } from '@zenv/shared';
import type { Deps } from '../../deps.ts';
import { HttpError } from '../../http/errors.ts';
import { limitPerUser, type Routes } from '../../http/route.ts';
import { audit } from '../audit/index.ts';
import { withProjectCipher } from '../crypto/index.ts';
import { createEnvironment } from '../environments/index.ts';
import { authorize } from '../projects/authorize.ts';
import { insertVariables, listActive, lockEnvironment, readValues, updateVariable } from './store.ts';

export function copyRoutes({ config: { keyring } }: Deps, routes: Routes) {
  routes.inProject(
    {
      method: 'post', path: '/projects/:p/environments/:e/duplicate', action: 'variable.reveal', reauth: 'protected',
      body: duplicateSchema, response: copySummarySchema, limits: [limitPerUser(60_000, 10)],
    },
    async ({ tx, access, body: { target, acceptUnprotected }, session, meta }) => {
      const { projectId } = access;
      const { userId } = session;
      const source = access.environment!;
      let environmentId: string;
      if ('newName' in target) {
        await authorize(tx, userId, projectId, 'environment.manage');
        const created = await createEnvironment(tx, { projectId, name: target.newName, isProtected: source.isProtected });
        environmentId = created.id;
        await audit(tx, {
          action: 'environment.created', meta, actorId: userId, projectId, environmentId,
          metadata: { name: created.name, isProtected: created.isProtected },
        });
      } else {
        environmentId = target.environmentId;
      }
      const { environment: destination } = await authorize(tx, userId, projectId, 'variable.write', environmentId);
      if (environmentId === source.id) throw new HttpError(400, 'VALIDATION_ERROR', 'Elige un entorno distinto');
      const losesProtection = source.isProtected && !destination!.isProtected;
      if (losesProtection && !acceptUnprotected) {
        throw new HttpError(422, 'CONFIRMATION_REQUIRED', 'Confirma que quieres copiar valores protegidos a un entorno sin proteger');
      }

      return withProjectCipher(tx, keyring, projectId, async (cipher) => {
        await lockEnvironment(tx, environmentId);
        const scope = { projectId, environmentId, authorId: userId };
        const [from, to] = [await listActive(tx, source.id), await listActive(tx, environmentId)];
        // Se descifra y se vuelve a cifrar: el texto cifrado solo vale en su entorno.
        const [fromValues, toValues] = [await readValues(tx, cipher, from), await readValues(tx, cipher, to)];
        const existing = new Map(to.map((v) => [v.name, v]));

        const added = from.filter((v) => !existing.has(v.name));
        await insertVariables(tx, cipher, scope, added.map((v) => ({
          name: v.name, value: fromValues.get(v.id)!, description: v.description,
          // Fuera del entorno protegido, un valor no sensible lo vería hasta un Viewer.
          isSensitive: v.isSensitive || losesProtection,
        })));
        let updated = 0;
        if ('strategy' in target && target.strategy === 'overwrite') {
          for (const variable of from) {
            const current = existing.get(variable.name);
            const value = fromValues.get(variable.id)!;
            if (!current || toValues.get(current.id) === value) continue;
            // Un valor sensible sigue siéndolo en el destino.
            const isSensitive = current.isSensitive || variable.isSensitive || losesProtection;
            await updateVariable(tx, cipher, scope, { variable: current, expectedVersion: current.currentVersion, value, isSensitive });
            updated++;
          }
        }
        const summary = { created: added.length, updated, skipped: from.length - added.length - updated };
        await audit(tx, {
          action: 'environment.duplicated', meta, actorId: userId, projectId, environmentId,
          target: { type: 'environment', id: source.id }, metadata: { from: source.name, to: destination!.name, ...summary },
        });
        return { environmentId, ...summary };
      });
    },
  );

  routes.inProject(
    { method: 'post', path: '/projects/:p/environments/compare', action: 'project.read', demo: true, body: compareSchema, response: comparisonSchema },
    async ({ tx, access, body, session, meta }) => {
      const { projectId, role } = access;
      const find = async (id: string) => (await authorize(tx, session.userId, projectId, 'variable.read', id)).environment!;
      const [left, right] = [await find(body.left), await find(body.right)];
      // Saber que dos valores coinciden equivale a leer uno conociendo el otro.
      const canCompare = [left, right].every((e) => can(role, 'variable.reveal', e.isProtected));

      return withProjectCipher(tx, keyring, projectId, async (cipher) => {
        const [a, b] = [await listActive(tx, left.id), await listActive(tx, right.id)];
        const [aValues, bValues] = canCompare
          ? [await readValues(tx, cipher, a), await readValues(tx, cipher, b)]
          : [new Map<string, string>(), new Map<string, string>()];
        const inLeft = new Map(a.map((v) => [v.name, v.id]));
        const inRight = new Map(b.map((v) => [v.name, v.id]));
        const status = (name: string) => {
          const [l, r] = [inLeft.get(name), inRight.get(name)];
          if (!l) return 'MISSING_LEFT';
          if (!r) return 'MISSING_RIGHT';
          if (!canCompare) return 'PRESENT_BOTH';
          return aValues.get(l) === bValues.get(r) ? 'EQUAL' : 'DIFFERENT';
        };
        await audit(tx, {
          action: 'environment.compared', meta, actorId: session.userId, projectId, environmentId: left.id,
          target: { type: 'environment', id: right.id }, metadata: { left: left.name, right: right.name },
        });
        return [...new Set([...inLeft.keys(), ...inRight.keys()])].toSorted().map((name) => ({ name, status: status(name) }));
      });
    },
  );
}
