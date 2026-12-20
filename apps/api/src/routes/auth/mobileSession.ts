import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { z } from 'zod';
import { RefreshSessionModel } from '../../models/RefreshSession.js';
import { REFRESH_COOKIE_MAX_AGE_MS, signRefreshToken } from './jwtUtils.js';

// Mobile apps cannot use httpOnly cookies, so they send `X-Client: mobile` and keep the
// refresh token themselves (expo-secure-store). Web never sends this header.
export const MOBILE_CLIENT_HEADER = 'x-client';

export function isMobileClient(req: Request): boolean {
  return req.get(MOBILE_CLIENT_HEADER)?.trim().toLowerCase() === 'mobile';
}

export const mobileRefreshBodySchema = z.object({ refreshToken: z.string().min(1) });

/**
 * Creates a mobile session row and returns a signed refresh token for it.
 *
 * IMPORTANT: mobile refresh tokens are SINGLE-USE. A refresh call spends the token and returns
 * a new one. Clients must therefore run refresh calls ONE AT A TIME (a single in-flight refresh,
 * shared by every request that needs a new access token). If two refresh calls use the same token
 * at once, the second looks like token reuse: the server then revokes all mobile sessions of the
 * user and the user has to log in again.
 */
export async function issueMobileRefreshToken(
  userId: string,
  tokenVersion: number,
  secret: string,
): Promise<string> {
  const jti = randomUUID();
  await RefreshSessionModel.create({
    userId,
    jti,
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + REFRESH_COOKIE_MAX_AGE_MS),
  });
  return signRefreshToken(userId, tokenVersion, secret, jti);
}
