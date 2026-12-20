import type { User } from '@eat2goal/shared';

export const testUser: User = {
  id: 'u1',
  phone: '+919876543210',
  role: 'user',
  createdAt: '2026-01-01T00:00:00.000Z',
};

export function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

export function authBody(accessToken = 'access-1', refreshToken = 'refresh-1') {
  return { accessToken, refreshToken, user: testUser };
}

export function errorBody(code: string, message: string) {
  return { error: { code, message } };
}
