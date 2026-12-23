import { randomBytes, randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { expectError, origin, password, startServer, type TestServer } from './server.ts';

let s: TestServer;
beforeAll(async () => void (s = await startServer()));
afterAll(() => s.stop());

const newEmail = () => `${randomUUID()}@zenv.test`;

test('T-AUT-01: el registro responde igual exista o no el correo, y no cambia la cuenta', async () => {
  const user = await s.signUp();
  const c = s.client();
  const existing = await c.post('/auth/register', { email: user.email.toUpperCase(), name: 'Otro', password: 'otra frase larga distinta' });
  const fresh = await c.post('/auth/register', { email: newEmail(), name: 'Otro', password });
  expect([existing.status, existing.body]).toEqual([fresh.status, fresh.body]);
  expect(existing.status).toBe(202);
  await expect.poll(() => s.mails.findLast((m) => m.to === user.email)?.subject).toContain('Ya tienes');
  expect((await s.client().post('/auth/login', { email: user.email, password })).status).toBe(204);
});

test('T-AUT-01: rechaza contraseñas débiles y respeta el registro desactivado', async () => {
  const email = newEmail();
  const attempt = (value: string) => s.client().post('/auth/register', { email, name: 'Ana', password: value });
  expectError(await attempt('corta'), 400, 'VALIDATION_ERROR');
  expectError(await attempt('mi clave de Zenv segura'), 400, 'VALIDATION_ERROR');
  expectError(await attempt(`${email} y algo`), 400, 'VALIDATION_ERROR');
  const closed = await startServer({ registrationEnabled: false });
  expectError(await closed.client().post('/auth/register', { email, name: 'Ana', password }), 403, 'REGISTRATION_DISABLED');
  await closed.stop();
});

test('T-AUT-02: verificar exige un token vigente, sin usar, y la contraseña correcta', async () => {
  const c = s.client();
  const email = newEmail();
  await c.post('/auth/register', { email, name: 'Ana', password });
  await expect.poll(() => s.tokenFor(email)).not.toBe('');
  const token = s.tokenFor(email);
  expectError(await c.post('/auth/login', { email, password }), 403, 'EMAIL_NOT_VERIFIED');
  expectError(await c.post('/auth/verify-email', { token, password: 'incorrecta' }), 401, 'INVALID_CREDENTIALS');
  expectError(await c.post('/auth/verify-email', { token: 'a'.repeat(43), password }), 400, 'INVALID_TOKEN');
  expectError(await c.post('/auth/reset-password', { token, password }), 400, 'INVALID_TOKEN');
  expect((await c.post('/auth/verify-email', { token, password })).status).toBe(204);
  expectError(await c.post('/auth/verify-email', { token, password }), 400, 'INVALID_TOKEN');
});

test('T-AUT-02: un token caducado no sirve y la base de datos solo guarda su hash', async () => {
  const user = await s.signUp();
  await s.client().post('/auth/forgot-password', { email: user.email });
  await expect.poll(() => s.mails.findLast((m) => m.to === user.email)?.subject).toContain('Elige');
  const token = s.tokenFor(user.email);
  const [row] = await s.db.userToken.findMany({ where: { userId: user.id, type: 'RESET_PASSWORD' } });
  expect(Buffer.from(row?.tokenHash ?? []).toString('base64url')).not.toBe(token);
  await s.db.userToken.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(0) } });
  expectError(await s.client().post('/auth/reset-password', { token, password }), 400, 'INVALID_TOKEN');
});

test('T-AUT-03: cada login crea una sesión nueva con una cookie segura', async () => {
  const user = await s.signUp();
  const first = user.state.cookie;
  await user.post('/auth/login', { email: user.email, password });
  expect(user.state.cookie).not.toBe(first);
  for (const part of [/^__Host-zenv_session=/, /HttpOnly/, /Secure/, /SameSite=Strict/, /Path=\/(;|$)/]) {
    expect(user.state.setCookie).toMatch(part);
  }
  expect(user.state.setCookie).not.toMatch(/Domain/i);
  expect((await user.get('/me')).body).toEqual({ id: user.id, email: user.email, name: 'Ana' });
});

test('T-AUT-04: rechaza credenciales y tokens no válidos', async () => {
  const user = await s.signUp();
  expectError(await s.client().post('/auth/login', { email: user.email, password: 'x' }), 401, 'INVALID_CREDENTIALS');
  expectError(await s.client().post('/auth/login', { email: newEmail(), password }), 401, 'INVALID_CREDENTIALS');
  expectError(await s.client().get('/me'), 401, 'UNAUTHENTICATED');

  const { id: sid } = await s.db.session.findFirstOrThrow({ where: { userId: user.id } });
  const sign = (key: Uint8Array, { iss = 'zenv', aud = origin, exp = '1h', alg = 'HS256' } = {}) =>
    new SignJWT({ sid }).setProtectedHeader({ alg }).setSubject(user.id).setIssuer(iss).setAudience(aud)
      .setIssuedAt().setExpirationTime(exp).sign(key);
  const withJwt = (jwt: string) => {
    const c = s.client();
    c.state.cookie = `__Host-zenv_session=${jwt}`;
    return c.get('/me');
  };
  const key = s.config.jwtKey;
  expect((await withJwt(await sign(key))).status).toBe(200);
  const unsigned = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${user.state.cookie.split('.')[1]}.`;
  for (const jwt of [
    await sign(randomBytes(32)),
    await sign(key, { iss: 'otro' }),
    await sign(key, { aud: 'https://otro.test' }),
    await sign(key, { exp: '-1s' }),
    await sign(randomBytes(64), { alg: 'HS512' }),
    unsigned,
    'basura',
  ]) {
    expectError(await withJwt(jwt), 401, 'UNAUTHENTICATED');
  }
});

test('T-AUT-04: la sesión caduca por inactividad y por antigüedad', async () => {
  const user = await s.signUp();
  const where = { userId: user.id };
  await s.db.session.updateMany({ where, data: { lastSeenAt: new Date(Date.now() - 25 * 3600_000) } });
  expectError(await user.get('/me'), 401, 'UNAUTHENTICATED');
  await s.db.session.updateMany({ where, data: { lastSeenAt: new Date(), expiresAt: new Date(0) } });
  expectError(await user.get('/me'), 401, 'UNAUTHENTICATED');
});

test('T-AUT-04: limita los intentos por IP y por cuenta', async () => {
  const user = await s.signUp();
  const attacker = s.client();
  for (let i = 0; i < 10; i++) await attacker.post('/auth/login', { email: newEmail(), password: 'x' });
  expectError(await attacker.post('/auth/login', { email: user.email, password }), 429, 'RATE_LIMITED');
  for (let i = 0; i < 20; i++) await s.client().post('/auth/login', { email: user.email, password: 'x' });
  expectError(await s.client().post('/auth/login', { email: user.email, password }), 429, 'RATE_LIMITED');
});

test('T-AUT-05: tras cerrar sesión, la misma cookie deja de servir', async () => {
  const user = await s.signUp();
  const { cookie } = user.state;
  expect((await user.post('/auth/logout')).status).toBe(204);
  user.state.cookie = cookie;
  expectError(await user.get('/me'), 401, 'UNAUTHENTICATED');
});

test('T-AUT-06: recuperar la contraseña funciona una vez y cierra todas las sesiones', async () => {
  const user = await s.signUp();
  const c = s.client();
  expect((await c.post('/auth/forgot-password', { email: newEmail() })).status).toBe(202);
  expect((await c.post('/auth/forgot-password', { email: user.email })).status).toBe(202);
  await expect.poll(() => s.mails.findLast((m) => m.to === user.email)?.subject).toContain('Elige');
  const token = s.tokenFor(user.email);
  const changed = 'otra frase todavía más larga';
  expect((await c.post('/auth/reset-password', { token, password: changed })).status).toBe(204);
  expectError(await user.get('/me'), 401, 'UNAUTHENTICATED');
  expectError(await c.post('/auth/reset-password', { token, password: changed }), 400, 'INVALID_TOKEN');
  expectError(await c.post('/auth/login', { email: user.email, password }), 401, 'INVALID_CREDENTIALS');
  expect((await c.post('/auth/login', { email: user.email, password: changed })).status).toBe(204);
});

test('T-AUT-07: cambiar la contraseña cierra las demás sesiones y conserva la actual', async () => {
  const user = await s.signUp();
  const other = s.client();
  await other.post('/auth/login', { email: user.email, password });
  const newPassword = 'otra frase todavía más larga';
  expectError(await user.post('/me/password', { currentPassword: 'x', newPassword }), 401, 'INVALID_CREDENTIALS');
  expect((await user.post('/me/password', { currentPassword: password, newPassword })).status).toBe(204);
  expect((await user.get('/me')).status).toBe(200);
  expectError(await other.get('/me'), 401, 'UNAUTHENTICATED');
});

test('T-AUT-07: gestiona sus sesiones, nunca las ajenas', async () => {
  const [user, stranger] = [await s.signUp(), await s.signUp()];
  const other = s.client();
  await other.post('/auth/login', { email: user.email, password });
  const { body } = await user.get('/me/sessions');
  expect(body).toHaveLength(2);
  const otherId = body.find((x: { isCurrent: boolean }) => !x.isCurrent).id;
  expectError(await stranger.delete(`/me/sessions/${otherId}`), 404, 'NOT_FOUND');
  expect((await user.delete(`/me/sessions/${otherId}`)).status).toBe(204);
  expectError(await other.get('/me'), 401, 'UNAUTHENTICATED');
});

test('T-AUT-07: la baja pide contraseña reciente, se niega a un Owner y anonimiza', async () => {
  const user = await s.signUp();
  await s.db.session.updateMany({ where: { userId: user.id }, data: { reauthenticatedAt: new Date(0) } });
  expectError(await user.delete('/me'), 403, 'REAUTH_REQUIRED');
  expectError(await user.post('/auth/reauthenticate', { password: 'x' }), 401, 'INVALID_CREDENTIALS');
  expect((await user.post('/auth/reauthenticate', { password })).status).toBe(204);

  const project = await s.db.project.create({ data: { name: 'p', members: { create: { userId: user.id, role: 'OWNER' } } } });
  expectError(await user.delete('/me'), 409, 'ACCOUNT_OWNS_PROJECTS');
  await s.db.project.delete({ where: { id: project.id } });

  expect((await user.delete('/me')).status).toBe(204);
  const row = await s.db.user.findUniqueOrThrow({ where: { id: user.id } });
  expect(row).toMatchObject({ name: 'Usuario eliminado', passwordHash: '' });
  expect(row.email).not.toBe(user.email);
  expectError(await s.client().post('/auth/login', { email: user.email, password }), 401, 'INVALID_CREDENTIALS');
});

test('los eventos quedan auditados y nada sensible llega a los logs', async () => {
  const user = await s.signUp();
  await user.post('/auth/logout');
  const actions = (await s.db.auditEvent.findMany({ where: { actorId: user.id }, orderBy: { createdAt: 'asc' } })).map((e) => e.action);
  expect(actions).toEqual(['auth.registered', 'auth.email_verified', 'auth.logged_out']);
  const logs = s.logs.join('');
  for (const secret of [password, user.email, user.state.cookie || 'sin-cookie', s.tokenFor(user.email)]) expect(logs).not.toContain(secret);
});
