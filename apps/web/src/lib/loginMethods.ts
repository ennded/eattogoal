import { useQuery } from '@tanstack/react-query';
import { publicConfigSchema, type PublicConfig } from '@eat2goal/shared';

async function fetchLoginMethods(): Promise<PublicConfig['login']> {
  // Not apiFetch: that one adds a login.
  const response = await fetch('/api/v1/config');
  if (!response.ok) throw new Error(`Request failed with status ${response.status}`);
  return publicConfigSchema.parse(await response.json()).login;
}

/** Which login methods the server has on. Asked each time, never kept and never guessed. */
export const useLoginMethods = () => useQuery({ queryKey: ['login-methods'], queryFn: fetchLoginMethods, retry: false, staleTime: 0, gcTime: 0 });
