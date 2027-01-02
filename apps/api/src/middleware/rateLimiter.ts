import { isIPv6 } from 'node:net';
import type { Request, RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { RATE_LIMIT_MAX_REQUESTS, RATE_LIMIT_MAX_REQUESTS_PER_USER, RATE_LIMIT_WINDOW_MS } from '../config/constants.js';
import { REFRESH_COOKIE_NAME, verifyAccessToken, verifyRefreshToken } from '../routes/auth/jwtUtils.js';

/** Logging in, and the codes of delete account, are always counted by IP address, also when the request carries a valid login. */
const LOGIN_PATH = /^\/v1\/(auth\/(otp|google)|account\/deletion\/.)/i;
/** Calculating and saving an own dish. These have their own limits (createUserLimiter). */
const OWN_DISH_PATH = /^\/v1\/own-dishes(\/|$)/i;
const REFRESH_PATH = /^\/v1\/auth\/refresh\/?$/i;

/**
 * What counts as one address. One phone or home gets a whole IPv6 /64 block and can use any address in it, so the block
 * counts as one. An IPv4 address that is written as IPv6 (::ffff:1.2.3.4) is that IPv4 address.
 */
export function addressGroup(ip: string | undefined): string {
  if (!ip || !isIPv6(ip)) return String(ip);
  // URL writes every spelling of an address in one way, with no dots and no zeros in front.
  const [start = '', end] = new URL(`http://[${ip.split('%')[0]}]`).hostname.slice(1, -1).split('::');
  const [head, tail] = [start, end ?? ''].map((part) => (part ? part.split(':') : [])) as [string[], string[]];
  const groups = [...head, ...Array<string>(8 - head.length - tail.length).fill('0'), ...tail];
  if (groups.slice(0, 6).join(':') === '0:0:0:0:0:ffff') return groups.slice(6).flatMap((g) => [parseInt(g, 16) >> 8, parseInt(g, 16) & 255]).join('.');
  return `${groups.slice(0, 4).join(':')}::/64`;
}

function subjectOf(read: () => { sub?: unknown }): string | null {
  try {
    const { sub } = read();
    return typeof sub === 'string' && sub ? sub : null;
  } catch {
    return null;
  }
}

/**
 * Counts signed-in users one by one: many mobile users in India share one IP address, so they must not use up each other's
 * requests. The login is checked here, so a made-up token is counted by IP address like any other request.
 */
export function createApiLimiter({ jwtSecret, jwtRefreshSecret }: { jwtSecret: string; jwtRefreshSecret: string }): RequestHandler {
  function userOf(req: Request): string | null {
    if (LOGIN_PATH.test(req.path)) return null;
    const header = req.headers.authorization;
    if (header?.startsWith('Bearer ')) {
      const user = subjectOf(() => verifyAccessToken(header.slice(7), jwtSecret));
      if (user) return user;
    }
    // Every signed-in app refreshes its login every 15 minutes. That is not a login.
    if (!REFRESH_PATH.test(req.path)) return null;
    const token: unknown = (req.body as { refreshToken?: unknown } | undefined)?.refreshToken ?? (req.cookies as Record<string, unknown> | undefined)?.[REFRESH_COOKIE_NAME];
    return typeof token === 'string' ? subjectOf(() => verifyRefreshToken(token, jwtRefreshSecret)) : null;
  }

  return rateLimit({
    windowMs: RATE_LIMIT_WINDOW_MS,
    skip: (req) => req.method !== 'GET' && OWN_DISH_PATH.test(req.path) && userOf(req) !== null,
    limit: (req) => (userOf(req) ? RATE_LIMIT_MAX_REQUESTS_PER_USER : RATE_LIMIT_MAX_REQUESTS),
    keyGenerator: (req) => {
      const user = userOf(req);
      return user ? `user:${user}` : `ip:${addressGroup(req.ip)}`;
    },
    standardHeaders: true,
    legacyHeaders: false,
    handler: tooMany,
  });
}

const tooMany: RequestHandler = (req, res) => {
  const resetTime = (req as Request & { rateLimit?: { resetTime?: Date } }).rateLimit?.resetTime;
  const retryAfterSeconds = Math.max(1, Math.ceil(((resetTime?.getTime() ?? Date.now() + RATE_LIMIT_WINDOW_MS) - Date.now()) / 1000));
  res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Please wait a moment, then try again.', details: { retryAfterSeconds } } });
};

/** A limit for one kind of request of one signed-in user. Use it after `requireAuth`. */
export const createUserLimiter = (limit: number): RequestHandler =>
  rateLimit({ windowMs: RATE_LIMIT_WINDOW_MS, limit, keyGenerator: (req) => `user:${req.user!.sub}`, standardHeaders: true, legacyHeaders: false, handler: tooMany });
