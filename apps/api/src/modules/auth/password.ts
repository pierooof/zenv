import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const params = { N: 2 ** 15, r: 8, p: 3 };
// scrypt necesita algo más de 128·N·r bytes (32 MiB), que es justo el límite por defecto de Node.
const maxmem = 64 * 2 ** 20;
const MAX_CONCURRENT = 4;

let running = 0;
const waiting: (() => void)[] = [];

/** Cada cálculo ocupa 32 MiB: sin este tope, una ráfaga de logins agotaría la memoria. */
async function derive(password: string, salt: Buffer, options: typeof params): Promise<Buffer> {
  if (running >= MAX_CONCURRENT) await new Promise<void>((resolve) => waiting.push(resolve));
  else running++;
  try {
    return await new Promise((resolve, reject) => {
      scrypt(password.normalize('NFKC'), salt, 32, { ...options, maxmem }, (error, key) =>
        error ? reject(error) : resolve(key),
      );
    });
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, params);
  return ['scrypt', params.N, params.r, params.p, salt.toString('base64'), key.toString('base64')].join('$');
}

/** Sin hash válido (cuenta inexistente o sin contraseña) hace el mismo trabajo y devuelve false. */
export async function verifyPassword(password: string, stored: string | undefined): Promise<boolean> {
  const [scheme, N, r, p, salt, key] = stored?.split('$') ?? [];
  if (scheme !== 'scrypt' || !salt || !key) {
    await derive(password, randomBytes(16), params);
    return false;
  }
  const expected = Buffer.from(key, 'base64');
  const actual = await derive(password, Buffer.from(salt, 'base64'), { N: Number(N), r: Number(r), p: Number(p) });
  return timingSafeEqual(actual, expected);
}
