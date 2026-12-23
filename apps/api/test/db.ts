import { readFileSync } from 'node:fs';
import { createDb } from '../src/db.ts';

/** Ruta al archivo con la conexión de un rol a la base de datos de pruebas. */
export const urlFile = (role: 'app' | 'ops' | 'migrator') =>
  new URL(`../../../.secrets/zenv_test_${role}_url`, import.meta.url).pathname;

export const connect = (role: 'app' | 'ops') => createDb(readFileSync(urlFile(role), 'utf8'));
