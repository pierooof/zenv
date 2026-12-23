import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { errorResponseSchema } from '@zenv/shared';
import { Router } from 'express';
import { pino } from 'pino';
import { afterAll, beforeEach, expect, test } from 'vitest';
import { z } from 'zod';
import { createApp } from '../src/app.ts';
import { createDb } from '../src/db.ts';

const origin = 'https://zenv.test';
const marker = 'MARCADOR-SECRETO';
const db = createDb(readFileSync(new URL('../../../.secrets/database_url', import.meta.url), 'utf8'));
const closers: (() => void)[] = [];
let logs = '';

const webDist = mkdtempSync(join(tmpdir(), 'zenv-web-'));
mkdirSync(join(webDist, 'assets'));
writeFileSync(join(webDist, 'index.html'), '<title>Zenv</title>');
writeFileSync(join(webDist, 'assets/a.js'), '1');

async function start(checkDatabase: () => Promise<unknown> = () => db.$queryRaw`SELECT 1`) {
  const api = Router();
  api.post('/eco/:id', (req, res) => {
    z.strictObject({ name: z.string() }).parse(req.body);
    res.json({ ok: true });
  });
  api.get('/fallo', () => {
    throw new Error(`detalle ${marker}`);
  });
  const logger = pino({ level: 'info' }, { write: (line: string) => void (logs += line) });
  const app = createApp({ config: { appOrigin: origin, trustProxy: 0 }, logger, checkDatabase, webDist, api });
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  closers.push(() => server.close());
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const post = (url: string, body: string, headers: Record<string, string> = {}) =>
  fetch(url, { method: 'POST', body, headers: { origin, 'content-type': 'application/json', ...headers } });

async function expectError(res: Response, status: number, code: string) {
  const body = errorResponseSchema.parse(await res.json());
  expect([res.status, body.error.code]).toEqual([status, code]);
  expect(body.requestId).toBe(res.headers.get('x-request-id'));
  expect(JSON.stringify(body)).not.toContain(marker);
}

let base: string;
beforeEach(async () => {
  logs = '';
  base = await start();
});
afterAll(async () => {
  for (const close of closers) close();
  await db.$disconnect();
});

test('/healthz responde 200 con PostgreSQL real', async () => {
  const res = await fetch(`${base}/healthz`);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ status: 'ok' });
});

test('/healthz responde 503 sin detalles si falla la base de datos', async () => {
  const res = await fetch(`${await start(() => Promise.reject(new Error(marker)))}/healthz`);
  expect(res.status).toBe(503);
  expect(await res.json()).toEqual({ status: 'error' });
});

test('envía las cabeceras de seguridad', async () => {
  const { headers } = await fetch(base);
  const csp = headers.get('content-security-policy');
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).not.toContain('unsafe');
  expect(headers.get('strict-transport-security')).toContain('max-age=');
  expect(headers.get('x-content-type-options')).toBe('nosniff');
  expect(headers.get('referrer-policy')).toBe('no-referrer');
  expect(headers.get('x-powered-by')).toBeNull();
});

test('acepta una escritura válida y no la deja en caché', async () => {
  const res = await post(`${base}/api/v1/eco/1`, '{"name":"a"}');
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('no-store');
});

test('T-ACC-03: rechaza escrituras de otro origen, sin origen o que no son JSON', async () => {
  const url = `${base}/api/v1/eco/1`;
  await expectError(await post(url, '{}', { origin: 'https://otro.test' }), 403, 'ORIGIN_REJECTED');
  await expectError(
    await fetch(url, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } }),
    403,
    'ORIGIN_REJECTED',
  );
  await expectError(await post(url, 'name=a', { 'content-type': 'text/plain' }), 400, 'VALIDATION_ERROR');
});

test('los errores no devuelven ni registran lo recibido', async () => {
  const url = `${base}/api/v1/eco/${marker}?q=${marker}`;
  await expectError(await post(url, `{"${marker}`), 400, 'VALIDATION_ERROR');
  await expectError(await post(url, `{"name":1,"x":"${marker}"}`), 400, 'VALIDATION_ERROR');
  await expectError(await post(url, JSON.stringify({ name: 'a'.repeat(300_000) })), 413, 'PAYLOAD_TOO_LARGE');
  await expectError(await fetch(`${base}/api/v1/fallo`), 500, 'INTERNAL_ERROR');
  await expectError(await fetch(`${base}/api/v1/${marker}`), 404, 'NOT_FOUND');
  expect(logs).toContain('"route":"/eco/:id"');
  expect(logs).toContain('error no controlado');
  expect(logs).not.toContain(marker);
});

test('limita las peticiones por IP', async () => {
  const statuses = await Promise.all(Array.from({ length: 301 }, async () => (await fetch(`${base}/api/x`)).status));
  expect(statuses.filter((s) => s === 429)).toHaveLength(1);
  const res = await fetch(`${base}/api/x`);
  expect(res.headers.get('retry-after')).toBeTruthy();
  await expectError(res, 429, 'RATE_LIMITED');
});

test('sirve la SPA en cualquier ruta, sin ocultar recursos inexistentes', async () => {
  const page = await fetch(`${base}/proyectos/1`);
  expect(await page.text()).toContain('Zenv');
  expect(page.headers.get('cache-control')).toBe('no-cache');
  expect((await fetch(`${base}/assets/a.js`)).headers.get('cache-control')).toContain('immutable');
  await expectError(await fetch(`${base}/assets/no.js`), 404, 'NOT_FOUND');
});
