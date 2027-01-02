import { useQuery } from '@tanstack/react-query';
import { publicConfigSchema } from '@eat2goal/shared';
import { HEALTH_TIMEOUT_MS } from '../config';
import { apiRequest } from './api';

/** Which login methods the server has on. Asked each time, never kept and never guessed. */
export const useLoginMethods = () =>
  useQuery({
    queryKey: ['login-methods'],
    queryFn: async () => (await apiRequest('/config', publicConfigSchema, { auth: false, timeoutMs: HEALTH_TIMEOUT_MS })).login,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
