import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { loadConfig } from './config.ts';

const dir = mkdtempSync(join(tmpdir(), 'zenv-'));
const urlFile = join(dir, 'url');
writeFileSync(urlFile, 'postgresql://secreto\n');
const keyFile = join(dir, 'key');
const jwtKey = Buffer.alloc(32, 7);
writeFileSync(keyFile, jwtKey.toString('base64'), { mode: 0o600 });
const keyringFile = join(dir, 'keyring');
const keyring = (value: unknown) => writeFileSync(keyringFile, JSON.stringify(value), { mode: 0o600 });
keyring({ active: 'k1', keys: { k1: jwtKey.toString('base64') } });
const valid = {
  KEYRING_FILE: keyringFile,
  NODE_ENV: 'production',
  APP_ORIGIN: 'https://zenv.example.com',
  DATABASE_URL_FILE: urlFile,
  JWT_KEY_FILE: keyFile,
  SMTP_HOST: 'smtp.example.com',
  SMTP_USER: '',
  MAIL_FROM: 'no-reply@example.com',
};

test('lee el secreto del archivo y aplica los valores por defecto', () => {
  expect(loadConfig(valid)).toMatchObject({
    port: 3000,
    host: '0.0.0.0',
    appOrigin: 'https://zenv.example.com',
    databaseUrl: 'postgresql://secreto',
    jwtKey,
    keyring: { active: 'k1', keys: { k1: jwtKey } },
    registrationEnabled: false,
    demoLoginEnabled: false,
    trustProxy: 0,
    logLevel: 'info',
  });
});

test.each([
  ['APP_ORIGIN', 'https://zenv.example.com/'],
  ['APP_ORIGIN', 'http://zenv.example.com'],
  ['APP_ORIGIN', 'marcador-secreto'],
  ['DATABASE_URL_FILE', '/no/existe/marcador-secreto'],
  ['PORT', 'marcador-secreto'],
])('rechaza %s=%s nombrando la variable y sin mostrar el valor', (name, value) => {
  expect(() => loadConfig({ ...valid, [name]: value })).toThrow(name);
  expect(() => loadConfig({ ...valid, [name]: value })).not.toThrow(value);
});

test('rechaza un archivo de secreto vacío', () => {
  const empty = join(dir, 'vacio');
  writeFileSync(empty, '\n');
  expect(() => loadConfig({ ...valid, DATABASE_URL_FILE: empty })).toThrow('DATABASE_URL_FILE');
});

test('T-CIF-06: rechaza una clave corta o que otros usuarios pueden leer', () => {
  const bad = join(dir, 'bad');
  writeFileSync(bad, Buffer.alloc(16).toString('base64'), { mode: 0o600 });
  expect(() => loadConfig({ ...valid, JWT_KEY_FILE: bad })).toThrow(/JWT_KEY_FILE.*32 bytes/);
  chmodSync(keyFile, 0o644);
  expect(() => loadConfig({ ...valid, JWT_KEY_FILE: keyFile })).toThrow(/JWT_KEY_FILE.*chmod/);
  chmodSync(keyFile, 0o600);
});

test('T-CIF-06: rechaza un archivo de claves maestras mal formado', () => {
  const good = jwtKey.toString('base64');
  for (const bad of [{}, { active: 'k2', keys: { k1: good } }, { active: 'k1', keys: { k1: 'AAAA' } }, { active: 'k1', keys: {} }]) {
    keyring(bad);
    expect(() => loadConfig(valid)).toThrow('KEYRING_FILE');
  }
  writeFileSync(keyringFile, 'marcador-secreto');
  expect(() => loadConfig(valid)).toThrow('KEYRING_FILE');
  expect(() => loadConfig(valid)).not.toThrow('marcador-secreto');
});

test('admite redes de proxies y exige una forma de enviar correo', () => {
  keyring({ active: 'k1', keys: { k1: jwtKey.toString('base64') } });
  expect(loadConfig({ ...valid, TRUST_PROXY: '1' }).trustProxy).toBe(1);
  expect(loadConfig({ ...valid, TRUST_PROXY: '100.64.0.0/10,2400:cb00::/32' }).trustProxy).toEqual(['100.64.0.0/10', '2400:cb00::/32']);
  expect(() => loadConfig({ ...valid, SMTP_HOST: '' })).toThrow('SMTP_HOST');
  expect(loadConfig({ ...valid, SMTP_HOST: '', RESEND_API_KEY_FILE: urlFile }).resendKey).toBeDefined();
});
