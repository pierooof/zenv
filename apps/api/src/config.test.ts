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
const valid = {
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
    registrationEnabled: false,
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
