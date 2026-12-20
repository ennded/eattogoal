import { healthResponseSchema, type HealthResponse } from '@eat2goal/shared';
import { API_BASE_PATH, HEALTH_TIMEOUT_MS, getApiBaseUrl } from '../config';

/** GET /api/v1/health. Validates the answer with the shared Zod schema. Throws a readable Error on any failure. */
export async function fetchHealth(): Promise<HealthResponse> {
  const url = `${getApiBaseUrl()}${API_BASE_PATH}/health`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`API answered with status ${response.status}`);
    }
    return healthResponseSchema.parse(await response.json());
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`No answer from ${url} after ${HEALTH_TIMEOUT_MS / 1000} seconds`);
    }
    if (err instanceof TypeError) {
      throw new Error(`Cannot reach the API at ${url}`);
    }
    throw err instanceof Error ? err : new Error('Unknown error');
  } finally {
    clearTimeout(timer);
  }
}
