// Operaciones de servidor: zenv <grupo> <orden> [argumentos]
import { parseArgs } from 'node:util';
import { emailSchema, updateMeSchema } from '@zenv/shared';
import { loadConfig } from './config.ts';
import { createDb } from './db.ts';
import { createMailer } from './mailer.ts';
import { sendPasswordLink } from './modules/auth/index.ts';
import { pino } from 'pino';

const print = (text: string) => void process.stdout.write(`${text}\n`);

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
};

const { positionals } = parseArgs({ allowPositionals: true });
const command = commands[positionals.slice(0, 2).join(' ')];
if (!command) {
  print(`Órdenes:\n${Object.values(commands).map((c) => `  ${c.usage}`).join('\n')}`);
  process.exitCode = 1;
} else {
  await command.run(positionals.slice(2)).catch((error: unknown) => {
    const duplicated = error instanceof Error && 'code' in error && error.code === 'P2002';
    process.stderr.write(`${duplicated ? 'Ya existe un usuario con ese correo' : error instanceof Error ? error.message : 'Error'}\n`);
    process.exitCode = 1;
  });
}
