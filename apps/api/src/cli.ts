// Operaciones de servidor: zenv <grupo> <orden> [argumentos]
import { existsSync, renameSync, writeFileSync } from 'node:fs';
import { emailSchema, updateMeSchema } from '@zenv/shared';
import { loadConfig, loadOpsConfig, readKeyring } from './config.ts';
import { createDb, type Db } from './db.ts';
import { seedDemo } from './demo.ts';
import { createMailer } from './mailer.ts';
import { purgeExpired } from './maintenance.ts';
import { sendPasswordLink } from './modules/auth/index.ts';
import type { Keyring } from './modules/crypto/index.ts';
import { withNewKek } from './modules/crypto/keyring.ts';
import { rewrapKeys, rotateProjectKey, verifyAll } from './modules/crypto/rotation.ts';
import { pino } from 'pino';

const print = (text: string) => void process.stdout.write(`${text}\n`);

async function withOps(run: (db: Db, keyring: Keyring) => Promise<void>) {
  const config = loadOpsConfig(process.env);
  const db = createDb(config.OPS_DATABASE_URL_FILE);
  try {
    await run(db, config.KEYRING_FILE);
  } finally {
    await db.$disconnect();
  }
}

const commands: Record<string, { usage: string; run: (args: string[]) => Promise<void> }> = {
  'users create': {
    usage: 'users create <correo> <nombre>   Crea un usuario y le envía un enlace para fijar su contraseña',
    run: async ([rawEmail, rawName]) => {
      const { email } = emailSchema.parse({ email: rawEmail });
      const { name } = updateMeSchema.parse({ name: rawName });
      const config = loadConfig(process.env);
      const db = createDb(config.databaseUrl);
      const mailer = createMailer(config);
      try {
        const user = await db.user.create({ data: { email, name, passwordHash: '' } });
        const deps = { config, db, mailer, logger: pino({ level: 'silent' }) };
        await mailer.send(await sendPasswordLink(deps, user, 24 * 3600_000));
        print(`Usuario creado. Se ha enviado un enlace a ${email}, válido durante 24 horas.`);
      } finally {
        await db.$disconnect();
      }
    },
  },
  'demo seed': {
    usage: 'demo seed                        Crea, o vuelve a crear, los datos de la demo. No toca a otros usuarios',
    run: () =>
      withOps(async (ops, keyring) => {
        const db = createDb(loadConfig(process.env).databaseUrl);
        try {
          print(`Demo preparada: ${await seedDemo(db, ops, keyring)} variables`);
        } finally {
          await db.$disconnect();
        }
      }),
  },
  'keys generate': {
    usage: 'keys generate <archivo>          Crea el archivo de claves maestras o le añade una, que pasa a ser la activa',
    run: async ([path]) => {
      if (!path) throw new Error('Indica el archivo');
      const exists = existsSync(path);
      // Se escribe aparte y se renombra: un corte no puede dejar el archivo a medias.
      writeFileSync(`${path}.nuevo`, withNewKek(exists ? readKeyring(path) : undefined), { mode: 0o400, flag: 'wx' });
      renameSync(`${path}.nuevo`, path);
      print(`${exists ? 'Clave añadida a' : 'Creado'} ${path}. Guarda ahora una copia fuera del servidor: sin ella, los datos no se pueden recuperar.`);
    },
  },
  'keys rewrap-kek': {
    usage: 'keys rewrap-kek                  Pasa todas las claves de proyecto a la clave maestra activa',
    run: () => withOps(async (db, keyring) => print(`Claves de proyecto recifradas: ${await rewrapKeys(db, keyring)}`)),
  },
  'keys rotate-dek': {
    usage: 'keys rotate-dek <proyecto|--all> Cambia la clave de un proyecto, o de todos, y recifra sus valores',
    run: ([target]) =>
      withOps(async (db, keyring) => {
        if (!target) throw new Error('Indica el identificador del proyecto o --all');
        const ids = target === '--all' ? (await db.project.findMany({ select: { id: true } })).map((p) => p.id) : [target];
        for (const id of ids) print(`${id}: ${await rotateProjectKey(db, keyring, id)} valores recifrados`);
      }),
  },
  maintenance: {
    usage: 'maintenance                      Borra lo caducado: sesiones, enlaces, variables eliminadas y auditoría antigua',
    run: () => withOps(async (db) => print(`Borrado: ${JSON.stringify(await purgeExpired(db))}`)),
  },
  'keys verify': {
    usage: 'keys verify                      Descifra todos los valores, sin mostrarlos, para comprobar claves y datos',
    run: () =>
      withOps(async (db, keyring) => {
        const { checked, failures, keks } = await verifyAll(db, keyring);
        print(`Valores correctos: ${checked}`);
        print(`Claves maestras en uso: ${Object.entries(keks).map(([id, count]) => `${id} (${count})`).join(', ') || 'ninguna'}`);
        for (const failure of failures) print(`DAÑADO: ${failure}`);
        if (failures.length) throw new Error(`${failures.length} valores no superan la comprobación`);
      }),
  },
};

const args = process.argv.slice(2);
const command = commands[args.slice(0, 2).join(' ')];
if (!command) {
  print(`Órdenes:\n${Object.values(commands).map((c) => `  ${c.usage}`).join('\n')}`);
  process.exitCode = 1;
} else {
  await command.run(args.slice(2)).catch((error: unknown) => {
    const duplicated = error instanceof Error && 'code' in error && error.code === 'P2002';
    process.stderr.write(`${duplicated ? 'Ya existe un usuario con ese correo' : error instanceof Error ? error.message : 'Error'}\n`);
    process.exitCode = 1;
  });
}
