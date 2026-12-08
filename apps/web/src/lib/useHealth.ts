import { useQuery } from '@tanstack/react-query';
import { healthResponseSchema, type HealthResponse } from '@eat2goal/shared';

async function fetchHealth(): Promise<HealthResponse> {
  const response = await fetch('/api/v1/health');

  if (!response.ok) {
    throw new Error(`Health check failed with status ${response.status}`);
  }

  return healthResponseSchema.parse(await response.json());
}

export function useHealth() {
  return useQuery({
    queryKey: ['health'],
    queryFn: fetchHealth,
    retry: false,
    refetchInterval: 10_000,
  });
}
