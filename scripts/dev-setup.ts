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

// Modo 644: el usuario de PostgreSQL del contenedor debe poder leerlos. Los protege el directorio, con 700.
const secret = (name: string, content: string) =>
  ensure(`.secrets/${name}`, () => writeFileSync(`.secrets/${name}`, content, { mode: 0o644 }));
/** Claves maestras: la aplicación rechaza el archivo si otros usuarios pueden leerlo. */
const key = (name: string, content: string) =>
  ensure(`.secrets/${name}`, () => writeFileSync(`.secrets/${name}`, content, { mode: 0o600 }));
const password = () => randomBytes(24).toString('hex');

ensure('.env', () => copyFileSync('.env.example', '.env'));
secret('postgres_password', password());
key('zenv_jwt_key', randomBytes(32).toString('base64'));
key('zenv_keyring', JSON.stringify({ active: 'k1', keys: { k1: randomBytes(32).toString('base64') } }));
for (const role of ['migrator', 'app', 'ops']) {
  secret(`zenv_${role}_password`, password());
  const saved = readFileSync(`.secrets/zenv_${role}_password`, 'utf8');
  for (const db of ['zenv', 'zenv_test']) {
    secret(`${db}_${role}_url`, `postgresql://zenv_${role}:${saved}@127.0.0.1:55432/${db}`);
  }
}
