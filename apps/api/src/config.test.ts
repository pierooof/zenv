import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { loadConfig } from './config.ts';

const dir = mkdtempSync(join(tmpdir(), 'zenv-'));
const urlFile = join(dir, 'url');
writeFileSync(urlFile, 'postgresql://secreto\n');
const valid = { NODE_ENV: 'production', APP_ORIGIN: 'https://zenv.example.com', DATABASE_URL_FILE: urlFile };

test('lee el secreto del archivo y aplica los valores por defecto', () => {
  expect(loadConfig(valid)).toEqual({
    port: 3000,
    host: '0.0.0.0',
    appOrigin: 'https://zenv.example.com',
    databaseUrl: 'postgresql://secreto',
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
