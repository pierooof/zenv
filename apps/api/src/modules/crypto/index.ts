import { randomBytes } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/client.ts';
import { encodeContext, IntegrityError, open, seal, type Sealed } from './cipher.ts';
import { type Keyring, unwrapKey, wrapKey } from './keyring.ts';

export { IntegrityError } from './cipher.ts';
export { type Keyring, keyringSchema } from './keyring.ts';

/** Identidad del valor. Va autenticada: un valor movido a otro sitio no se descifra. */
export type ValueContext = { environmentId: string; variableId: string; name: string; version: number };
export type Encrypted = Sealed & { keyVersion: number };
type Stored = { ciphertext: Uint8Array; nonce: Uint8Array; tag: Uint8Array; keyVersion: number };

export type ProjectCipher = {
  encrypt: (context: ValueContext, plaintext: string) => Encrypted;
  decrypt: (context: ValueContext, stored: Stored) => string;
};

export function newProjectKey(keyring: Keyring, projectId: string, version: number) {
  const dek = randomBytes(32);
  try {
    return { projectId, version, ...wrapKey(keyring, { projectId, version }, dek) };
  } finally {
    dek.fill(0);
  }
}

export async function createProjectKey(tx: Prisma.TransactionClient, keyring: Keyring, projectId: string) {
  await tx.projectKey.create({ data: newProjectKey(keyring, projectId, 1) });
}

/**
 * Da acceso a las claves del proyecto mientras dura `use` y después las borra de la memoria.
 * El bloqueo compartido impide que una rotación retire una clave a mitad de la operación.
 */
export async function withProjectCipher<T>(
  tx: Prisma.TransactionClient,
  keyring: Keyring,
  projectId: string,
  use: (cipher: ProjectCipher) => Promise<T>,
): Promise<T> {
  await tx.$queryRaw`SELECT 1 FROM projects WHERE id = ${projectId}::uuid FOR SHARE`;
  const stored = await tx.projectKey.findMany({ where: { projectId } });
  const unwrapped = new Map<number, Buffer>();

  function dek(version: number) {
    const known = unwrapped.get(version);
    if (known) return known;
    const row = stored.find((key) => key.version === version);
    if (!row) throw new IntegrityError();
    const key = unwrapKey(keyring, { projectId, version }, row);
    unwrapped.set(version, key);
    return key;
  }
  const context = (c: ValueContext, keyVersion: number) =>
    encodeContext(['value', projectId, c.environmentId, c.variableId, c.name, c.version, keyVersion]);

  try {
    return await use({
      encrypt: (c, plaintext) => {
        const keyVersion = stored.find((key) => key.status === 'ACTIVE')?.version;
        if (keyVersion === undefined) throw new Error('El proyecto no tiene una clave activa');
        const bytes = Buffer.from(plaintext, 'utf8');
        try {
          return { ...seal(dek(keyVersion), bytes, context(c, keyVersion)), keyVersion };
        } finally {
          bytes.fill(0);
        }
      },
      decrypt: (c, { ciphertext, nonce, tag, keyVersion }) => {
        const sealed = { ciphertext: new Uint8Array(ciphertext), nonce: new Uint8Array(nonce), tag: new Uint8Array(tag) };
        const bytes = open(dek(keyVersion), sealed, context(c, keyVersion));
        try {
          return bytes.toString('utf8');
        } finally {
          bytes.fill(0);
        }
      },
    });
  } finally {
    for (const key of unwrapped.values()) key.fill(0);
  }
}
