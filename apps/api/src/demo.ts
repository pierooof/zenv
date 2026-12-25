// Datos inventados de la demo. Todo cuelga de identificadores fijos: es lo único que se borra y se vuelve a crear.
import { randomUUID } from 'node:crypto';
import { DEMO_USER_ID, type Role } from '@zenv/shared';
import type { Db } from './db.ts';
import type { Prisma } from './generated/prisma/client.ts';
import { audit } from './modules/audit/index.ts';
import { createProjectKey, type Keyring, withProjectCipher } from './modules/crypto/index.ts';
import { contextOf } from './modules/variables/store.ts';

const fixedId = (end: string) => `00000000-0000-4000-8000-00000000${end}`;
const [LUCIA, MARCOS, NORA] = [fixedId('de01'), fixedId('de02'), fixedId('de03')];

/** Sin contraseña y con un dominio que no existe: nadie puede entrar ni recibir correos. */
const people = [
  { id: DEMO_USER_ID, name: 'Demo', email: 'demo@zenv.invalid' },
  { id: LUCIA, name: 'Lucía Vega', email: 'lucia@ejemplo.invalid' },
  { id: MARCOS, name: 'Marcos Ruiz', email: 'marcos@ejemplo.invalid' },
  { id: NORA, name: 'Nora Gil', email: 'nora@ejemplo.invalid' },
];
/** Direcciones reservadas para documentación (RFC 5737). */
const ipOf = new Map([[LUCIA, '203.0.113.10'], [MARCOS, '203.0.113.24'], [NORA, '203.0.113.57']]);

const environments = [
  { name: 'Development', isProtected: false },
  { name: 'Staging', isProtected: false },
  { name: 'Production', isProtected: true },
];

type Values = string | string[] | null;
/** Nombre, descripción, si es sensible y, por entorno, sus versiones de la más antigua a la actual. */
type Sample = [name: string, description: string, isSensitive: boolean, development: Values, staging: Values, production: Values];
type SampleProject = { id: string; name: string; description: string; members: [string, Role][]; variables: Sample[] };

const projects: SampleProject[] = [
  {
    id: fixedId('de10'),
    name: 'api-pagos',
    description: 'Cobros y devoluciones de la tienda',
    // Admin es el rol mínimo que ve la auditoría.
    members: [[LUCIA, 'OWNER'], [DEMO_USER_ID, 'ADMIN'], [MARCOS, 'DEVELOPER'], [NORA, 'VIEWER']],
    variables: [
      ['CURRENCY', 'Moneda por defecto', false, 'EUR', 'EUR', 'EUR'],
      ['DATABASE_URL', 'Conexión a PostgreSQL', true,
        'postgres://pagos:clave-falsa@bd-dev.ejemplo.invalid/pagos',
        ['postgres://pagos:clave-falsa@bd-vieja.ejemplo.invalid/pagos', 'postgres://pagos:clave-falsa@bd-staging.ejemplo.invalid/pagos'],
        'postgres://pagos:clave-falsa@bd.ejemplo.invalid/pagos'],
      ['FEATURE_BIZUM', 'Activa el pago con Bizum', false, 'true', 'true', null],
      ['JWT_SECRET', 'Firma de las sesiones', true, 'valor-falso-dev', 'valor-falso-staging', ['valor-falso-uno', 'valor-falso-dos']],
      ['LOG_LEVEL', 'Detalle de los logs', false, 'debug', ['debug', 'info'], 'warn'],
      ['PORT', '', false, '3000', '3000', '3000'],
      ['REDIS_URL', 'Cola de trabajos', true, 'redis://cola-dev.ejemplo.invalid:6379', 'redis://cola.ejemplo.invalid:6379', 'redis://cola.ejemplo.invalid:6379'],
      ['SENTRY_DSN', 'Avisos de errores', true, null, 'https://falso@errores.ejemplo.invalid/1', 'https://falso@errores.ejemplo.invalid/2'],
      ['STRIPE_SECRET_KEY', 'Pasarela de pago', true,
        ['clave-falsa-de-prueba-1', 'clave-falsa-de-prueba-2', 'clave-falsa-de-prueba-3'], 'clave-falsa-de-prueba-3', 'clave-falsa-de-produccion'],
      ['STRIPE_WEBHOOK_SECRET', 'Comprueba los avisos de Stripe', true, 'aviso-falso-de-prueba', 'aviso-falso-de-prueba', 'aviso-falso-de-produccion'],
    ],
  },
  {
    id: fixedId('de11'),
    name: 'web-tienda',
    description: 'Tienda en línea',
    members: [[MARCOS, 'OWNER'], [DEMO_USER_ID, 'DEVELOPER'], [LUCIA, 'ADMIN']],
    variables: [
      ['API_URL', 'Dirección de api-pagos', false, 'http://localhost:3000', 'https://api-staging.ejemplo.invalid', 'https://api.ejemplo.invalid'],
      ['MAPS_API_KEY', 'Mapa de tiendas', true, 'mapa-falso-dev', ['mapa-falso-viejo', 'mapa-falso-staging'], 'mapa-falso-produccion'],
      ['SEARCH_API_KEY', 'Buscador del catálogo', true, 'busqueda-falsa', 'busqueda-falsa', 'busqueda-falsa-produccion'],
      ['SHOW_BANNER', 'Aviso de rebajas', false, ['false', 'true'], 'true', 'false'],
    ],
  },
];

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 3600_000);

async function createProject(tx: Prisma.TransactionClient, keyring: Keyring, sample: SampleProject, requestId: string) {
  const { id: projectId, name, description, members, variables } = sample;
  const owner = members[0]![0];
  const by = (actorId: string, days: number) => ({
    actorId, projectId, createdAt: daysAgo(days), meta: { ip: ipOf.get(actorId) ?? null, requestId },
  });

  await tx.project.create({
    data: {
      id: projectId, name, description, createdAt: daysAgo(40), updatedAt: daysAgo(40),
      members: { create: members.map(([userId, role], i) => ({ userId, role, createdAt: daysAgo(40 - i) })) },
    },
  });
  await createProjectKey(tx, keyring, projectId);
  await audit(tx, { action: 'project.created', ...by(owner, 40) });
  for (const [i, [userId, role]] of members.entries()) {
    // La persona de la demo no figura como autora: sus eventos son los de quienes la visitan.
    if (userId !== owner && userId !== DEMO_USER_ID) await audit(tx, { action: 'member.joined', ...by(userId, 40 - i), metadata: { role } });
  }

  const environmentIds: string[] = [];
  const stored = await withProjectCipher(tx, keyring, projectId, async (cipher) => {
    let count = 0;
    for (const [e, environment] of environments.entries()) {
      // Se muestran por orden de creación.
      const { id: environmentId } = await tx.environment.create({
        data: { projectId, ...environment, createdAt: daysAgo(40 - e / 1000), updatedAt: daysAgo(40) },
      });
      environmentIds.push(environmentId);
      const author = environment.isProtected ? LUCIA : MARCOS;

      for (const [i, [variableName, text, isSensitive, ...byEnvironment]] of variables.entries()) {
        const values = [byEnvironment[e] ?? []].flat();
        if (!values.length) continue;
        const row = { id: randomUUID(), name: variableName, environmentId, currentVersion: values.length };
        // La primera versión es de hace un mes; las siguientes se reparten por los últimos días.
        const dates = values.map((_, v) => (v === 0 ? 30 - e - i / 100 : (values.length - v) * 2 + (i % 5) + e / 10 - 1.7));
        await tx.variable.create({
          data: { ...row, projectId, description: text, isSensitive, createdAt: daysAgo(dates[0]!), updatedAt: daysAgo(dates.at(-1)!) },
        });
        const target = { type: 'variable', id: row.id };
        for (const [v, value] of values.entries()) {
          const version = v + 1;
          const event = { ...by(author, dates[v]!), environmentId, target };
          await tx.variableVersion.create({
            data: { variableId: row.id, projectId, version, authorId: author, createdAt: event.createdAt, ...cipher.encrypt(contextOf(row, version), value) },
          });
          if (v === 0) await audit(tx, { action: 'variable.created', ...event, metadata: { name: variableName } });
          else await audit(tx, { action: 'variable.updated', ...event, metadata: { name: variableName, fromVersion: v, toVersion: version, changed: ['value'] } });
          if (isSensitive && v > 0) {
            await audit(tx, { action: 'variable.revealed', ...event, createdAt: daysAgo(dates[v]! - 0.05), metadata: { name: variableName, version } });
          }
        }
        count++;
      }
    }
    return count;
  });

  const [development, staging, production] = environmentIds as [string, string, string];
  await audit(tx, { action: 'environment.compared', ...by(LUCIA, 1.4), environmentId: staging, target: { type: 'environment', id: production }, metadata: { left: 'Staging', right: 'Production' } });
  await audit(tx, { action: 'environment.exported', ...by(MARCOS, 2.6), environmentId: development, metadata: { count: variables.filter((v) => v[3]).length } });
  if (members.some(([userId]) => userId === NORA)) {
    await audit(tx, { action: 'access.denied', outcome: 'DENIED', ...by(NORA, 0.9), environmentId: production, metadata: { permission: 'variable.reveal' } });
  }
  return stored;
}

/**
 * Se puede repetir: rehace los proyectos de la demo, con fechas recientes, y borra lo que dejaron sus visitantes.
 * `db` usa el rol de la aplicación; `ops`, el único que puede borrar auditoría. Devuelve cuántas variables crea.
 */
export async function seedDemo(db: Db, ops: Db, keyring: Keyring) {
  const ids = projects.map((p) => p.id);
  // Marca los eventos de esta ejecución, para borrar después todos los demás.
  const requestId = randomUUID();
  const count = await db.$transaction(
    async (tx) => {
      for (const { id, ...person } of people) {
        const data = { ...person, passwordHash: '', emailVerifiedAt: daysAgo(41), createdAt: daysAgo(41) };
        await tx.user.upsert({ where: { id }, create: { id, ...data }, update: data });
      }
      await tx.project.deleteMany({ where: { id: { in: ids } } });
      let total = 0;
      for (const sample of projects) total += await createProject(tx, keyring, sample, requestId);
      return total;
    },
    { timeout: 60_000 },
  );
  await ops.auditEvent.deleteMany({ where: { projectId: { in: ids }, OR: [{ requestId: null }, { requestId: { not: requestId } }] } });
  return count;
}
