import { randomBytes } from 'node:crypto';
import { expect, test } from 'vitest';
import { encodeContext, IntegrityError, open, seal } from './cipher.ts';
import { type Keyring, keyringSchema, unwrapKey, withNewKek, wrapKey } from './keyring.ts';

const key = randomBytes(32);
const context = encodeContext(['value', 'p']);
const hex = (text: string) => new Uint8Array(Buffer.from(text, 'hex'));

const ring = (): Keyring => ({ active: 'k1', keys: { k1: randomBytes(32) } });

test('T-CIF-01: cifrar dos veces lo mismo da resultados distintos', () => {
  const [a, b] = [seal(key, Buffer.from('igual'), context), seal(key, Buffer.from('igual'), context)];
  expect(a.nonce).not.toEqual(b.nonce);
  expect(a.ciphertext).not.toEqual(b.ciphertext);
});

test('T-CIF-02: vector conocido de AES-256-GCM (especificación de GCM, caso 16)', () => {
  const plaintext = open(
    hex('feffe9928665731c6d6a8f9467308308feffe9928665731c6d6a8f9467308308'),
    {
      nonce: hex('cafebabefacedbaddecaf888'),
      ciphertext: hex('522dc1f099567d07f47f37a32a84427d643a8cdcbfe5c0c97598a2bd2555d1aa8cb08e48590dbb3da7b08b1056828838c5f61e6393ba7a0abcc9f662'),
      tag: hex('76fc6ece0f4e1768cddf8853bb2d551b'),
    },
    Buffer.from('feedfacedeadbeeffeedfacedeadbeefabaddad2', 'hex'),
  );
  expect(plaintext.toString('hex')).toBe(
    'd9313225f88406e5a55909c5aff5269a86a7a9531534f7da2e4c303d8a318a721c3c0c95956809532fcf0e2449a6b525b16aedf5aa0de657ba637b39',
  );
});

test('T-CIF-03: ida y vuelta', () => {
  for (const text of ['', 'ñandú 🔑', 'una\nvarias\r\nlíneas', 'x'.repeat(32 * 1024)]) {
    expect(open(key, seal(key, Buffer.from(text), context), context).toString()).toBe(text);
  }
});

test('T-INT-01: alterar un bit o acortar el tag falla', () => {
  const sealed = seal(key, Buffer.from('valor'), context);
  for (const field of ['ciphertext', 'nonce', 'tag'] as const) {
    const changed = new Uint8Array(sealed[field]);
    changed[0]! ^= 1;
    expect(() => open(key, { ...sealed, [field]: changed }, context)).toThrow(IntegrityError);
  }
  expect(() => open(key, { ...sealed, tag: sealed.tag.slice(0, 12) }, context)).toThrow(IntegrityError);
  expect(() => open(key, sealed, encodeContext(['value', 'otro']))).toThrow(IntegrityError);
});

test('T-CIF-04: una KEK incorrecta falla sin dar detalles', () => {
  const [good, bad] = [ring(), ring()];
  const id = { projectId: 'p', version: 1 };
  const wrapped = wrapKey(good, id, key);
  expect(unwrapKey(good, id, wrapped)).toEqual(key);
  expect(() => unwrapKey(bad, id, wrapped)).toThrow(new IntegrityError());
  expect(() => unwrapKey(good, { ...id, projectId: 'q' }, wrapped)).toThrow(IntegrityError);
});

test('añadir una KEK conserva las anteriores y activa la nueva', () => {
  const first = keyringSchema.parse(withNewKek(undefined));
  const second = keyringSchema.parse(withNewKek(first));
  expect([first.active, second.active]).toEqual(['k1', 'k2']);
  expect(second.keys['k1']).toEqual(first.keys['k1']);
});
