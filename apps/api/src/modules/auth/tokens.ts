import { createHash, randomBytes } from 'node:crypto';
import type { Prisma, TokenType } from '../../generated/prisma/client.ts';
import { HttpError } from '../../http/errors.ts';

/** El token se envía por correo; en la base de datos solo queda su hash. */
export function newToken() {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashToken(token) };
}

export const hashToken = (token: string) => new Uint8Array(createHash('sha256').update(token).digest());

export const invalidToken = () => new HttpError(400, 'INVALID_TOKEN', 'El enlace no es válido o ha caducado');

export async function issueUserToken(tx: Prisma.TransactionClient, userId: string, type: TokenType, ttlMs: number) {
  const { token, tokenHash } = newToken();
  await tx.userToken.create({ data: { userId, type, tokenHash, expiresAt: new Date(Date.now() + ttlMs) } });
  return token;
}

const usable = (token: string, type: TokenType) => ({
  tokenHash: hashToken(token),
  type,
  usedAt: null,
  expiresAt: { gt: new Date() },
  user: { deletedAt: null },
});

export async function findTokenUser(tx: Prisma.TransactionClient, token: string, type: TokenType) {
  const found = await tx.userToken.findFirst({ where: usable(token, type), include: { user: true } });
  if (!found) throw invalidToken();
  return found.user;
}

/** Marca el token como usado. Si dos peticiones compiten, solo una lo consigue. */
export async function consumeToken(tx: Prisma.TransactionClient, token: string, type: TokenType) {
  const { count } = await tx.userToken.updateMany({ where: usable(token, type), data: { usedAt: new Date() } });
  if (count !== 1) throw invalidToken();
}
