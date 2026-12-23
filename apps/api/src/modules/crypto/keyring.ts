import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { encodeContext, open, seal } from './cipher.ts';

const kek = z.base64().transform((text, ctx) => {
  const key = Buffer.from(text, 'base64');
  if (key.length === 32) return key;
  ctx.addIssue({ code: 'custom', message: 'cada clave debe tener 32 bytes en base64' });
  return z.NEVER;
});

/** Contenido del archivo de claves maestras (KEK). */
export const keyringSchema = z
  .string()
  .transform((text, ctx): unknown => {
    try {
      return JSON.parse(text);
    } catch {
      ctx.addIssue({ code: 'custom', message: 'no es JSON válido' });
      return z.NEVER;
    }
  })
  .pipe(z.strictObject({ active: z.string(), keys: z.record(z.string().regex(/^k\d+$/), kek) }))
  .refine((ring) => ring.active in ring.keys, { message: 'la clave activa no está en el archivo' });

export type Keyring = z.infer<typeof keyringSchema>;

type WrappedKey = { wrappedKey: Uint8Array; nonce: Uint8Array; tag: Uint8Array; kekId: string };
type KeyId = { projectId: string; version: number };

const context = ({ projectId, version }: KeyId, kekId: string) => encodeContext(['dek', projectId, version, kekId]);

function findKek(ring: Keyring, kekId: string) {
  const key = ring.keys[kekId];
  if (!key) throw new Error(`Falta la clave maestra ${kekId}`);
  return key;
}

// Estas dos funciones son el único uso de la KEK: el punto que cambiaría con un KMS.
export function wrapKey(ring: Keyring, id: KeyId, dek: Uint8Array) {
  const { ciphertext, nonce, tag } = seal(findKek(ring, ring.active), dek, context(id, ring.active));
  return { wrappedKey: ciphertext, nonce, tag, kekId: ring.active };
}

export function unwrapKey(ring: Keyring, id: KeyId, { wrappedKey, nonce, tag, kekId }: WrappedKey): Buffer {
  const sealed = { ciphertext: new Uint8Array(wrappedKey), nonce: new Uint8Array(nonce), tag: new Uint8Array(tag) };
  return open(findKek(ring, kekId), sealed, context(id, kekId));
}

/** Texto de un llavero nuevo, o del existente con una KEK más, que pasa a ser la activa. */
export function withNewKek(current: Keyring | undefined): string {
  const ids = Object.keys(current?.keys ?? {});
  const id = `k${Math.max(0, ...ids.map((name) => Number(name.slice(1)))) + 1}`;
  const keys = Object.fromEntries(Object.entries(current?.keys ?? {}).map(([name, key]) => [name, key.toString('base64')]));
  return JSON.stringify({ active: id, keys: { ...keys, [id]: randomBytes(32).toString('base64') } });
}
