import jwt from 'jsonwebtoken';

export const REFRESH_COOKIE_NAME = 'eat2goal_refresh';
export const ACCESS_TOKEN_TTL = '15m';
export const REFRESH_TOKEN_TTL = '7d';
export const REFRESH_COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface AccessPayload {
  sub: string;
  role: 'user' | 'admin';
}

export interface RefreshPayload {
  sub: string;
  ver: number;
  /** Session id. Only mobile refresh tokens have one; web (cookie) tokens never do. */
  jti?: string;
}

export function signAccessToken(userId: string, role: 'user' | 'admin', secret: string): string {
  return jwt.sign({ sub: userId, role } satisfies AccessPayload, secret, {
    expiresIn: ACCESS_TOKEN_TTL,
  });
}

export function signRefreshToken(
  userId: string,
  tokenVersion: number,
  secret: string,
  jti?: string,
): string {
  const payload: RefreshPayload = { sub: userId, ver: tokenVersion, ...(jti ? { jti } : {}) };
  return jwt.sign(payload, secret, { expiresIn: REFRESH_TOKEN_TTL });
}

export function verifyAccessToken(token: string, secret: string): AccessPayload {
  return jwt.verify(token, secret) as AccessPayload;
}

export function verifyRefreshToken(token: string, secret: string): RefreshPayload {
  return jwt.verify(token, secret) as RefreshPayload;
}
