import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

export type Sealed = { ciphertext: Uint8Array<ArrayBuffer>; nonce: Uint8Array<ArrayBuffer>; tag: Uint8Array<ArrayBuffer> };

/** El dato cifrado, o el contexto al que pertenece, no es el que se guardó. */
export class IntegrityError extends Error {
  constructor() {
    super('Los datos cifrados no superan la comprobación de integridad');
  }
}

/** Contexto autenticado. JSON con orden fijo: concatenar textos sería ambiguo. */
export const encodeContext = (parts: (string | number)[]) => Buffer.from(JSON.stringify(['zenv', 'v1', ...parts]));

/** El nonce se genera aquí y no se acepta como parámetro: repetirlo con la misma clave rompería GCM. */
export function seal(key: Uint8Array, plaintext: Uint8Array, context: Buffer): Sealed {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, nonce, { authTagLength: TAG_BYTES });
  cipher.setAAD(context);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return { ciphertext: new Uint8Array(ciphertext), nonce: new Uint8Array(nonce), tag: new Uint8Array(cipher.getAuthTag()) };
}

export function open(key: Uint8Array, { ciphertext, nonce, tag }: Sealed, context: Buffer): Buffer {
  // GCM admite tags más cortos, y por tanto más fáciles de falsificar.
  if (nonce.length !== NONCE_BYTES || tag.length !== TAG_BYTES) throw new IntegrityError();
  const decipher = createDecipheriv(ALGORITHM, key, nonce, { authTagLength: TAG_BYTES });
  decipher.setAAD(context);
  decipher.setAuthTag(tag);
  const plaintext = decipher.update(ciphertext);
  try {
    return Buffer.concat([plaintext, decipher.final()]);
  } catch {
    throw new IntegrityError();
  } finally {
    plaintext.fill(0);
  }
}
