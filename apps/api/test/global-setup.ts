import { execFileSync } from 'node:child_process';
import { urlFile } from './db.ts';

const prisma = (...args: string[]) =>
  execFileSync('pnpm', ['exec', 'prisma', ...args], {
    cwd: new URL('..', import.meta.url).pathname,
    env: { ...process.env, DATABASE_URL_FILE: urlFile('migrator') },
    encoding: 'utf8',
    stdio: 'pipe',
  });

export function setup() {
  prisma('migrate', 'deploy');
  // Falla si alguien cambia schema.prisma y olvida la migración, o al revés.
  prisma('migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--exit-code');
}
