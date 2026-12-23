import { readFileSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// `prisma generate` no necesita conexión, así que el archivo es opcional aquí.
const urlFile = process.env['DATABASE_URL_FILE'];

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  ...(urlFile && { datasource: { url: readFileSync(urlFile, 'utf8').trim() } }),
});
