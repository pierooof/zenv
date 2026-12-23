// Prepara el entorno local: .env y secretos de desarrollo. No sobrescribe nada que ya exista.
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

process.chdir(new URL('..', import.meta.url).pathname);
mkdirSync('.secrets', { recursive: true, mode: 0o700 });

function ensure(path: string, create: () => void) {
  if (existsSync(path)) return console.log(`ya existe  ${path}`);
  create();
  console.log(`creado     ${path}`);
}

const secret = (path: string, content: () => string) =>
  ensure(path, () => writeFileSync(path, content(), { mode: 0o600 }));

ensure('.env', () => copyFileSync('.env.example', '.env'));
secret('.secrets/postgres_password', () => randomBytes(24).toString('hex'));
secret('.secrets/database_url', () => {
  const password = readFileSync('.secrets/postgres_password', 'utf8');
  return `postgresql://zenv:${password}@127.0.0.1:55432/zenv`;
});
