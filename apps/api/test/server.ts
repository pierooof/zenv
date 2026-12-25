import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { errorResponseSchema } from '@zenv/shared';
import { pino } from 'pino';
import { expect } from 'vitest';
import { createApi } from '../src/api.ts';
import { createApp } from '../src/app.ts';
import type { Config } from '../src/config.ts';
import type { Mail } from '../src/mailer.ts';
import type { Keyring } from '../src/modules/crypto/index.ts';
import { connect } from './db.ts';

/** Fijo: todas las pruebas comparten base de datos. */
export const testKeyring: Keyring = { active: 'k1', keys: { k1: Buffer.alloc(32, 1) } };
export const origin = 'https://zenv.test';
export const password = 'una frase larga y segura';

export async function startServer(overrides: Partial<Config> = {}) {
  const db = connect('app');
  const mails: Mail[] = [];
  const logs: string[] = [];
  const config = {
    appOrigin: origin,
    jwtKey: randomBytes(32),
    keyring: testKeyring,
    registrationEnabled: true,
    demoMode: false,
    demoLoginEnabled: false,
    trustProxy: 1,
    ...overrides,
  } as Config;
  const logger = pino({ level: 'info' }, { write: (line: string) => void logs.push(line) });
  const mailer = { send: async (mail: Mail) => void mails.push(mail) };
  const api = createApi({ config, db, logger, mailer });
  const app = createApp({ config, logger, checkDatabase: () => db.$queryRaw`SELECT 1`, webDist: '/no-existe', api: api.router });
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;

  /** Cliente con su propia cookie e IP, para no compartir límites entre pruebas. */
  function client() {
    const ip = `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
    const state = { cookie: '', setCookie: '' };
    async function send(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
      const res = await fetch(base + path, {
        method,
        headers: {
          origin,
          'x-forwarded-for': ip,
          ...(state.cookie && { cookie: state.cookie }),
          ...(body !== undefined && { 'content-type': 'application/json' }),
          ...headers,
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
      const setCookie = res.headers.get('set-cookie');
      if (setCookie) {
        state.setCookie = setCookie;
        state.cookie = setCookie.split(';')[0] ?? '';
      }
      const text = await res.text();
      // oxlint-disable-next-line typescript/no-explicit-any -- respuestas de forma variable en las pruebas
      return { status: res.status, headers: res.headers, body: (text ? JSON.parse(text) : undefined) as any };
    }
    return {
      state,
      get: (path: string) => send('GET', path),
      post: (path: string, body?: unknown, headers?: Record<string, string>) => send('POST', path, body, headers),
      patch: (path: string, body?: unknown) => send('PATCH', path, body),
      delete: (path: string) => send('DELETE', path),
    };
  }

  const tokenFor = (email: string) => {
    const mail = mails.findLast((m) => m.to === email && m.text.includes('#token='));
    return /#token=([\w-]+)/.exec(mail?.text ?? '')?.[1] ?? '';
  };

  /** Usuario verificado y con sesión iniciada. */
  async function signUp(name = 'Ana') {
    const c = client();
    const email = `${randomUUID()}@zenv.test`;
    await c.post('/auth/register', { email, name, password });
    await expect.poll(() => tokenFor(email)).not.toBe('');
    expect((await c.post('/auth/verify-email', { token: tokenFor(email), password })).status).toBe(204);
    const { id } = (await c.get('/me')).body as { id: string };
    return { ...c, email, id };
  }

  type SignedUp = Awaited<ReturnType<typeof signUp>>;

  async function createProject(owner: SignedUp) {
    const res = await owner.post('/projects', { name: 'api-pagos' });
    expect(res.status).toBe(201);
    return res.body.id as string;
  }

  async function invite(actor: SignedUp, p: string, guest: SignedUp, role: string) {
    const res = await actor.post(`/projects/${p}/invitations`, { email: guest.email, role });
    if (res.status !== 201) return res;
    await expect.poll(() => mails.findLast((m) => m.to === guest.email)?.subject).toContain('Invitación');
    return res;
  }

  async function addMember(actor: SignedUp, p: string, role: string) {
    const guest = await signUp(role);
    await invite(actor, p, guest, role);
    expect((await guest.post('/invitations/accept', { token: tokenFor(guest.email) })).body).toEqual({ projectId: p });
    return guest;
  }

  /** Rutas de los entornos que se crean con el proyecto. */
  async function environments(user: SignedUp, p: string) {
    const list = (await user.get(`/projects/${p}/environments`)).body as { id: string; name: string }[];
    const find = (name: string) => {
      const { id } = list.find((e) => e.name === name)!;
      return { id, path: `/projects/${p}/environments/${id}`, variables: `/projects/${p}/environments/${id}/variables` };
    };
    return { dev: find('Development'), staging: find('Staging'), prod: find('Production') };
  }

  /** Deja la sesión sin contraseña reciente. */
  const expireReauth = (user: SignedUp) =>
    db.session.updateMany({ where: { userId: user.id }, data: { reauthenticatedAt: new Date(0) } });

  return {
    createProject, environments, invite, addMember, expireReauth,
    db, mails, logs, client, signUp, tokenFor, routes: api.routes, config,
    stop: async () => {
      server.close();
      await db.$disconnect();
    },
  };
}

export type TestServer = Awaited<ReturnType<typeof startServer>>;
export type User = Awaited<ReturnType<TestServer['signUp']>>;

export function expectError(res: { status: number; body: unknown }, status: number, code: string) {
  expect([res.status, errorResponseSchema.parse(res.body).error.code]).toEqual([status, code]);
}
