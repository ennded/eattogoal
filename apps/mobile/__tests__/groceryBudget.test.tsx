import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ChangedPlanResponse, CurrentPlanResponse, PantryStaple } from '@eat2goal/shared';
import { fewerGrams, moreGrams } from '../src/lib/staples';
import { useAuthStore } from '../src/stores/authStore';
import { NO_ESTIMATE } from '../test-utils/estimateBody';
import { changedBody, previewBody } from '../test-utils/changeBody';
import { errorBody, jsonResponse, profileBody, testUser } from '../test-utils/helpers';
import { PLAN_ID, planBody, targetsBody } from '../test-utils/planBody';
import { PlanFlow, planFlowRouter } from '../test-utils/PlanFlow';

// Food at home, a plan that does not fit the budget, and the warning after a change. Fake API and made-up numbers only.

const mockPush = jest.fn((to: unknown) => planFlowRouter.push(to));
const mockBack = jest.fn(() => planFlowRouter.back());
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
  useRouter: () => ({ replace: jest.fn(), navigate: jest.fn(), push: mockPush, back: mockBack, canGoBack: () => true }),
}));

const id = (n: number) => `65a1f0c2e4b0a1b2c3d4e5${n}0`;
const SALT = id(9);
const LABELS = ['Atta', 'Toor dal', 'Moong dal', 'Mustard oil', 'Sunflower oil'];
const PACKS = [1000, 500, 500, 1000, 1000];

/** The server's side. What is saved stays saved. */
let server: { plan: CurrentPlanResponse | null; budget: number; total: number; pantry: { foodId: string; name: string; grams: number }[]; saveFails: boolean; change: ChangedPlanResponse };
let sent: { call: string; body: unknown }[];
const originalFetch = globalThis.fetch;
const bodies = (call: string) => sent.filter((s) => s.call === call).map((s) => s.body);
const staples = (): PantryStaple[] => LABELS.map((label, i) => ({ foodId: id(i + 1), label, packGrams: PACKS[i]!, grams: server.pantry.find((p) => p.foodId === id(i + 1))?.grams ?? 0 }));

beforeEach(() => {
  jest.clearAllMocks();
  useAuthStore.setState({ status: 'signedIn', accessToken: 'access-1', user: testUser });
  server = { plan: null, budget: 1000, total: 900, pantry: [{ foodId: SALT, name: 'Salt', grams: 300 }], saveFails: false, change: changedBody(planBody()) };
  sent = [];
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit) => {
    const call = `${init.method} ${url.split('/api/v1')[1]}`;
    const body = init.body ? (JSON.parse(String(init.body)) as unknown) : undefined;
    sent.push({ call, body });
    switch (call) {
      case 'GET /plans/current':
        return server.plan ? jsonResponse(200, server.plan) : jsonResponse(404, errorBody('NO_PLAN', 'No plan'));
      case 'GET /profile/targets':
        return jsonResponse(200, targetsBody);
      case 'GET /profile':
        return jsonResponse(200, profileBody({ weeklyBudgetInr: server.budget, householdSize: 1 }));
      case 'PUT /profile/budget':
        server.budget = (body as { weeklyBudgetInr: number }).weeklyBudgetInr;
        return jsonResponse(200, profileBody({ weeklyBudgetInr: server.budget, householdSize: 1 }));
      case 'GET /pantry/staples':
        return jsonResponse(200, { items: staples() });
      case 'GET /pantry/estimate':
        return jsonResponse(200, NO_ESTIMATE);
      case 'GET /pantry':
        return jsonResponse(200, { items: server.pantry });
      case 'PUT /pantry':
        if (server.saveFails) return jsonResponse(500, errorBody('INTERNAL', 'API text'));
        server.pantry = (body as { items: { foodId: string; grams: number }[] }).items.map((i) => ({ ...i, name: 'Food' }));
        return jsonResponse(200, { items: server.pantry });
      case `GET /plans/${PLAN_ID}/grocery-preview`:
        return jsonResponse(200, { ...previewBody(PLAN_ID, server.total), budgetInr: server.budget });
      case 'POST /plans':
        server.plan = planBody();
        return jsonResponse(201, server.plan);
      case `POST /plans/${PLAN_ID}/swap`:
      case `POST /plans/${PLAN_ID}/undo`:
        return jsonResponse(200, server.change);
      case `POST /plans/${PLAN_ID}/approve`:
        server.plan = planBody({ status: 'approved', approvedAt: '2026-12-07T06:00:00.000Z' });
        return jsonResponse(200, server.plan);
      case `GET /plans/${PLAN_ID}/grocery-list`:
        return jsonResponse(409, errorBody('PLAN_NOT_APPROVED', 'x'));
      default:
        throw new Error(`Unexpected call: ${call}`);
    }
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

async function open() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: 0 }, queries: { retryDelay: 0, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <PlanFlow />
    </QueryClientProvider>,
  );
}
const press = async (testID: string) => fireEvent.press(await screen.findByTestId(testID));
const checked = (label: string) => screen.getByTestId(`staple-${label}`).props.accessibilityState?.checked;

describe('What do you have at home?', () => {
  it('comes before the first plan. Nothing is marked, and "Skip" saves nothing', async () => {
    await open();
    await press('plan-build');
    expect(await screen.findByText('What do you have at home?')).toBeTruthy();
    await screen.findByTestId('staple-Atta');
    expect(LABELS.map(checked)).toEqual(LABELS.map(() => false));
    expect(bodies('POST /plans')).toEqual([]);
    await press('home-skip');
    expect(await screen.findByText('Review and approve')).toBeTruthy();
    expect(bodies('PUT /pantry')).toEqual([]);
    expect(bodies('POST /plans')).toHaveLength(1);
  });

  it('one tap marks one pack of that food only, the amount can be changed there, and other food at home stays', async () => {
    await open();
    await press('plan-build');
    await press('staple-Atta');
    expect(screen.getByText('Atta 1 kg')).toBeTruthy();
    await press('staple-Atta-plus');
    expect(screen.getByText('Atta 1.5 kg')).toBeTruthy();
    await press('staple-Toor dal');
    await press('staple-Toor dal-minus');
    expect(screen.getByText('Toor dal 250 g')).toBeTruthy();
    // Each dal and each oil has its own button
    expect(['Moong dal', 'Mustard oil', 'Sunflower oil'].map(checked)).toEqual([false, false, false]);
    await press('home-save');
    expect(await screen.findByText('Review and approve')).toBeTruthy();
    expect(bodies('PUT /pantry')).toEqual([{ items: [{ foodId: SALT, grams: 300 }, { foodId: id(1), grams: 1500 }, { foodId: id(2), grams: 250 }] }]);
    // Saved first, so the plan is built with it
    const calls = sent.map((s) => s.call);
    expect(calls.indexOf('PUT /pantry')).toBeLessThan(calls.indexOf('POST /plans'));
  });

  it('a second tap takes the food off again', async () => {
    await open();
    await press('plan-build');
    await press('staple-Atta');
    await press('staple-Atta');
    expect(checked('Atta')).toBe(false);
    await press('home-save');
    expect(await screen.findByText('Review and approve')).toBeTruthy();
    expect(bodies('PUT /pantry')).toEqual([]);
  });

  it('not saved: says so, keeps the marks and builds nothing', async () => {
    server.saveFails = true;
    await open();
    await press('plan-build');
    await press('staple-Atta');
    await press('home-save');
    expect(await screen.findByTestId('plan-notice')).toBeTruthy();
    expect(screen.getByText('Atta 1 kg')).toBeTruthy();
    expect(bodies('POST /plans')).toEqual([]);
  });

  it('steps are 250 g, 500 g and 1 kg, and never go below 250 g', () => {
    expect([250, 750, 1000, 1500, 2000].map(moreGrams)).toEqual([500, 1000, 1500, 2000, 3000]);
    expect([3000, 2000, 1500, 1000, 500, 250].map(fewerGrams)).toEqual([2000, 1500, 1000, 750, 250, 250]);
  });
});

describe('A plan that does not fit the budget', () => {
  const noFit = () => {
    server.total = 1450;
    server.plan = planBody({ groceryAtBuild: { totalInr: 1450, budgetInr: 1000 } });
  };

  it('says so with the lowest total, and offers to raise the budget or mark food at home', async () => {
    noFit();
    await open();
    expect(await screen.findByTestId('budget-no-fit')).toHaveTextContent(/No plan fits your budget yet\. Lowest total we found: Rs 1,450\./);
    expect(screen.getByTestId('budget-over')).toHaveTextContent('About Rs 450 over your weekly budget');
    expect(screen.getByText('Raise budget')).toBeTruthy();
    // We looked already: no button that cannot help
    expect(screen.queryByTestId('budget-cheaper')).toBeNull();
    await press('budget-home');
    await press('staple-Atta');
    await press('home-save');
    expect(await screen.findByText('Make a new plan with your food at home?')).toBeTruthy();
    expect(bodies('POST /plans')).toEqual([]);
    await press('remake-confirm');
    await waitFor(() => expect(bodies('POST /plans')).toHaveLength(1));
  });

  it('the final list shows it before approval, and approving is still allowed', async () => {
    noFit();
    await open();
    await press('plan-review');
    expect(await screen.findByTestId('review-no-fit')).toHaveTextContent(/Lowest total we found: Rs 1,450/);
    expect(screen.getByTestId('review-budget')).toHaveTextContent(/About Rs 450 over your weekly budget/);
    expect(screen.getByTestId('approve-over')).toHaveTextContent('Groceries are about Rs 450 over your budget. You can still approve.');
    await press('plan-approve');
    await waitFor(() => expect(bodies(`POST /plans/${PLAN_ID}/approve`)).toHaveLength(1));
  });

  it('on the final list the budget can be raised, and then it asks for a new plan', async () => {
    noFit();
    await open();
    await press('plan-review');
    await press('review-raise');
    await press('Weekly budget-plus');
    await press('budget-save');
    expect(await screen.findByText('Make a new plan with these numbers?')).toBeTruthy();
    expect(server.budget).toBeGreaterThan(1000);
  });

  it('after a change it only says how much it is over, not that it is the lowest', async () => {
    noFit();
    server.total = 1600;
    await open();
    expect(await screen.findByTestId('budget-over')).toHaveTextContent('About Rs 600 over your weekly budget');
    expect(screen.queryByTestId('budget-no-fit')).toBeNull();
  });

  it('inside the budget there is no warning', async () => {
    server.plan = planBody({ groceryAtBuild: { totalInr: 900, budgetInr: 1000 } });
    await open();
    await press('plan-review');
    expect(await screen.findByText('Within your weekly budget')).toBeTruthy();
    expect(screen.queryByTestId('approve-over')).toBeNull();
  });
});

describe('After a swap', () => {
  const changed = (total: number): ChangedPlanResponse => {
    const body = changedBody(planBody(), total);
    return { ...body, groceryPreview: { ...body.groceryPreview, budgetInr: 1000 } };
  };

  it.each([
    [1250, true],
    [1000, false],
  ])('a total of Rs %s with a budget of Rs 1,000: warns %s', async (total, warns) => {
    server.plan = planBody();
    server.change = changed(total);
    await open();
    await press('swap-lunch');
    await screen.findByTestId('toast');
    if (warns) expect(screen.getByText(/Your groceries are now about Rs 250 over your weekly budget\./)).toBeTruthy();
    else expect(screen.queryByText(/over your weekly budget/)).toBeNull();
  });
});
