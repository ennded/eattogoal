import { logout } from '../src/lib/authService';
import { queryClient } from '../src/lib/queryClient';
import { saveRefreshToken } from '../src/lib/secureStore';
import { useAuthStore } from '../src/stores/authStore';
import { groceryBody, pantryBody, DAL } from '../test-utils/groceryBody';
import { jsonResponse, profileBody, testUser } from '../test-utils/helpers';
import { PLAN_ID, planBody, targetsBody } from '../test-utils/planBody';

const RECIPE_ID = '64b7f1f77bcf86cd79943901';

const originalFetch = globalThis.fetch;

function fillCache(userId: string) {
  queryClient.setQueryData(['plan', userId], planBody());
  queryClient.setQueryData(['grocery', userId, PLAN_ID], groceryBody());
  queryClient.setQueryData(['pantry', userId], pantryBody([{ foodId: DAL, grams: 700 }]));
  queryClient.setQueryData(['profile', userId], profileBody());
  queryClient.setQueryData(['targets', userId], targetsBody);
  queryClient.setQueryData(['recipe', userId, RECIPE_ID], { id: RECIPE_ID, name: 'Dal Tadka', cookMinutes: 25, steps: [], ingredients: [], nutrition: { kcal: 230, protein: 12, carbs: 32, fat: 6, fibre: 5 } });
}

beforeEach(() => {
  queryClient.clear();
  useAuthStore.setState({ status: 'signedIn', accessToken: 'access-1', user: testUser });
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('cached data of the last user', () => {
  it('Log out clears the grocery list, pantry, profile, targets and recipes, so the next user never sees them', async () => {
    globalThis.fetch = jest.fn(async () => jsonResponse(204, null)) as unknown as typeof fetch;
    await saveRefreshToken('refresh-1');
    fillCache(testUser.id);
    expect(queryClient.getQueryCache().getAll()).toHaveLength(6);

    await logout();

    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(queryClient.getQueryData(['grocery', testUser.id, PLAN_ID])).toBeUndefined();
    expect(queryClient.getQueryData(['profile', testUser.id])).toBeUndefined();
    expect(queryClient.getQueryData(['targets', testUser.id])).toBeUndefined();
    expect(queryClient.getQueryData(['recipe', testUser.id, RECIPE_ID])).toBeUndefined();
  });

  it('also clears when logging out offline', async () => {
    globalThis.fetch = jest.fn(async () => {
      throw new TypeError('Network request failed');
    }) as unknown as typeof fetch;
    fillCache(testUser.id);
    await logout();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  it('clears when another user signs in without a log out in between', () => {
    fillCache(testUser.id);
    useAuthStore.getState().setSession('access-2', { ...testUser, id: 'u2' });
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  it('a new access token for the same user keeps the cache', () => {
    fillCache(testUser.id);
    useAuthStore.getState().setSession('access-2', testUser);
    expect(queryClient.getQueryCache().getAll()).toHaveLength(6);
  });
});
