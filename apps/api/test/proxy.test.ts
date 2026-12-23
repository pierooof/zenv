import { afterAll, beforeAll, expect, test } from 'vitest';
import { password, startServer, type TestServer } from './server.ts';

let s: TestServer;
beforeAll(async () => void (s = await startServer({ trustProxy: ['loopback', '173.245.48.0/20'], peerIpHeader: 'x-real-ip' })));
afterAll(() => s.stop());

test('la IP registrada es la real, también si alguien se salta el proxy y la falsifica', async () => {
  const user = await s.signUp();
  const ipFor = async (headers: Record<string, string>) => {
    const id = async () => (await s.db.session.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 1 }))[0]?.ip;
    expect((await s.client().post('/auth/login', { email: user.email, password }, headers)).status).toBe(204);
    return id();
  };
  expect(await ipFor({ 'x-forwarded-for': '6.6.6.6, 203.0.113.7', 'x-real-ip': '173.245.48.9' })).toBe('203.0.113.7');
  expect(await ipFor({ 'x-forwarded-for': '6.6.6.6', 'x-real-ip': '198.51.100.4' })).toBe('198.51.100.4');
});
