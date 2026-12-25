// La aplicación detrás de HTTPS, como en producción: WebKit no guarda cookies Secure sin él.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream';
import { loadConfig, loadOpsConfig } from '../apps/api/src/config.ts';
import { createDb } from '../apps/api/src/db.ts';
import { seedDemo } from '../apps/api/src/demo.ts';

const dir = mkdtempSync(join(tmpdir(), 'zenv-e2e-'));
const [key, cert] = [join(dir, 'key.pem'), join(dir, 'cert.pem')];
execFileSync('openssl', [
  'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '1',
  '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost', '-keyout', key, '-out', cert,
], { stdio: 'ignore' });
const tls = { key: readFileSync(key), cert: readFileSync(cert) };
rmSync(dir, { recursive: true });

/** Un navegador que cierra la pestaña corta la conexión: no debe tumbar el servidor. */
const ignore = () => {};

createServer(tls, (req, res) => {
  const upstream = request(
    { port: process.env['PORT'], host: '127.0.0.1', method: req.method, path: req.url, headers: req.headers },
    (response) => {
      res.writeHead(response.statusCode ?? 502, response.headers);
      pipeline(response, res, ignore);
    },
  );
  upstream.on('error', () => res.destroy());
  pipeline(req, upstream, ignore);
}).listen(new URL(process.env['APP_ORIGIN'] ?? '').port);

const [db, ops] = [createDb(loadConfig(process.env).databaseUrl), createDb(loadOpsConfig(process.env).OPS_DATABASE_URL_FILE)];
await seedDemo(db, ops, loadConfig(process.env).keyring);
await Promise.all([db.$disconnect(), ops.$disconnect()]);

await import('../apps/api/src/server.ts');
