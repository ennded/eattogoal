import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { CurrentPlanResponse, PantryEstimateResponse } from '@eat2goal/shared';
import { compareTotals, listForText } from '../src/lib/groceryService';
import { useAuthStore } from '../src/stores/authStore';
import { previewBody } from '../test-utils/changeBody';
import { NO_ESTIMATE } from '../test-utils/estimateBody';
import { errorBody, jsonResponse, profileBody, testUser } from '../test-utils/helpers';
import { PLAN_ID, planBody, targetsBody } from '../test-utils/planBody';
import { PlanFlow, planFlowRouter } from '../test-utils/PlanFlow';

// "Is this still right?": the food at home before a new week. Fake API and made-up numbers only.

const mockPush = jest.fn((to: unknown) => planFlowRouter.push(to));
const mockBack = jest.fn(() => planFlowRouter.back());
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
  useRouter: () => ({ replace: jest.fn(), navigate: jest.fn(), push: mockPush, back: mockBack, canGoBack: () => true }),
}));

const id = (n: number) => `65a1f0c2e4b0a1b2c3d4e5${n}0`;
const [ATTA, RICE, BESAN, CURD, SUGAR] = [1, 2, 3, 4, 5].map(id) as [string, string, string, string, string];
const DUE: PantryEstimateResponse = {
  asOf: '2026-12-14T00:30:00.000Z', due: true, unchecked: true,
  items: [
    { foodId: ATTA, name: 'Wheat Flour (Atta)', grams: 300, bought: true },
    { foodId: BESAN, name: 'Besan', grams: 120, bought: true },
    { foodId: RICE, name: 'Rice', grams: 700, bought: false },
  ],
  fridge: [], notCounted: ['Milk', 'Tomato'],
};
const APPROVED = { status: 'approved' as const, approvedAt: '2026-12-07T06:00:00.000Z' };

let server: { plan: CurrentPlanResponse | null; estimate: PantryEstimateResponse; confirm: () => unknown };
let sent: { call: string; body: unknown }[];
const originalFetch = globalThis.fetch;
const bodies = (call: string) => sent.filter((s) => s.call === call).map((s) => s.body);

beforeEach(() => {
  jest.clearAllMocks();
  useAuthStore.setState({ status: 'signedIn', accessToken: 'access-1', user: testUser });
  sent = [];
  server = {
    plan: null,
    estimate: DUE,
    confirm: () => {
      server.estimate = NO_ESTIMATE;
      return jsonResponse(200, { items: [] });
    },
  };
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
        return jsonResponse(200, profileBody({ weeklyBudgetInr: 1000, householdSize: 1 }));
      case 'GET /pantry/staples':
        return jsonResponse(200, { items: [{ foodId: ATTA, label: 'Atta', packGrams: 1000, grams: 0 }, { foodId: SUGAR, label: 'Sugar', packGrams: 1000, grams: 0 }] });
      case 'GET /pantry/estimate':
        return jsonResponse(200, server.estimate);
      case 'PUT /pantry/confirm':
        return server.confirm();
      case `GET /plans/${PLAN_ID}/grocery-preview`:
        return jsonResponse(200, { ...previewBody(PLAN_ID, 900), budgetInr: 1000 });
      case `GET /plans/${PLAN_ID}/grocery-list`:
        return jsonResponse(409, errorBody('GROCERY_LIST_UNAVAILABLE', 'x'));
      case 'POST /plans':
        server.plan = planBody();
        return jsonResponse(201, server.plan);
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

describe('a new week', () => {
  it('shows the estimate, says it is a guess, and saves only after the user confirms', async () => {
    await open();
    await press('plan-build');
    expect(await screen.findByText('Is this still right?')).toBeTruthy();
    expect(await screen.findByText('Atta about 300 g')).toBeTruthy();
    expect(screen.getByText('Rice 700 g')).toBeTruthy(); // the user saved this one: no guess
    expect(screen.getByTestId('home-guess')).toHaveTextContent('"About" is our guess from your grocery list. We do not know what you really bought.');
    expect(screen.getByTestId('home-not-counted')).toHaveTextContent('Not counted, because it spoils: Milk, Tomato.');
    expect(screen.queryByText('Still in your fridge?')).toBeNull();
    expect(bodies('PUT /pantry/confirm')).toEqual([]);

    await press('home-save');
    expect(await screen.findByText('Review and approve')).toBeTruthy();
    expect(bodies('PUT /pantry/confirm')).toEqual([{ asOf: DUE.asOf, items: [{ foodId: ATTA, grams: 300 }, { foodId: BESAN, grams: 120 }, { foodId: RICE, grams: 700 }] }]);
    const calls = sent.map((s) => s.call);
    expect(calls.indexOf('PUT /pantry/confirm')).toBeLessThan(calls.indexOf('POST /plans'));
    expect(screen.queryByTestId('home-unchecked')).toBeNull();
  });

  it('any amount can be typed, a food removed and put back, and another food added', async () => {
    await open();
    await press('plan-build');
    await press('staple-Atta-edit');
    await fireEvent.changeText(await screen.findByTestId('pantry-amount'), '45');
    await press('pantry-save');
    expect(await screen.findByText('Atta 45 g')).toBeTruthy(); // typed: not a guess any more
    await press('staple-Besan');
    expect(checked('Besan')).toBe(false);
    await press('staple-Rice');
    await press('staple-Rice');
    expect(screen.getByText('Rice 700 g')).toBeTruthy();
    await press('staple-Sugar');
    expect(screen.getByText('Sugar 1 kg')).toBeTruthy();
    await press('home-save');
    await screen.findByText('Review and approve');
    expect(bodies('PUT /pantry/confirm')).toEqual([{ asOf: DUE.asOf, items: [{ foodId: ATTA, grams: 45 }, { foodId: RICE, grams: 700 }, { foodId: SUGAR, grams: 1000 }] }]);
  });

  it('two fast taps on Save send one request', async () => {
    await open();
    await press('plan-build');
    const save = await screen.findByTestId('home-save');
    // Both taps in one act: the second comes before the screen is drawn again
    await act(async () => {
      save.props.onClick();
      save.props.onClick();
    });
    await screen.findByText('Review and approve');
    expect(bodies('PUT /pantry/confirm')).toHaveLength(1);
  });

  it('Skip saves nothing, and both screens say that the list may be wrong', async () => {
    await open();
    await press('plan-build');
    await screen.findByText('Is this still right?');
    await press('home-skip');
    expect(await screen.findByTestId('home-unchecked')).toHaveTextContent(/Food at home was not checked.*So this grocery list may be wrong\./);
    expect(screen.getByText('Your saved amounts are kept. The grocery list may be wrong.')).toBeTruthy();
    await press('plan-review');
    expect(await screen.findByTestId('home-unchecked')).toBeTruthy();
    expect(bodies('PUT /pantry/confirm')).toEqual([]);
    await press('home-check');
    expect(await screen.findByText('Is this still right?')).toBeTruthy();
  });

  it('not saved: keeps the amounts and builds nothing. Checked on another phone: loads the new amounts', async () => {
    server.confirm = () => jsonResponse(500, errorBody('INTERNAL', 'API text'));
    await open();
    await press('plan-build');
    await press('staple-Besan');
    await press('home-save');
    expect(await screen.findByTestId('plan-notice')).toBeTruthy();
    expect(checked('Besan')).toBe(false);
    expect(bodies('POST /plans')).toEqual([]);

    server.confirm = () => jsonResponse(409, errorBody('PANTRY_CHANGED', 'Checked again.'));
    await press('home-save');
    server.estimate = { ...DUE, asOf: '2026-12-14T01:00:00.000Z', items: [{ foodId: ATTA, name: 'Atta', grams: 111, bought: true }] };
    await press('home-reload');
    expect(await screen.findByText('Atta about 111 g')).toBeTruthy();
  });
});

describe('a new plan in the middle of the week', () => {
  const midWeek = () => {
    server.plan = planBody(APPROVED);
    server.estimate = { ...DUE, fridge: [{ foodId: CURD, name: 'Curd', grams: 150 }] };
  };

  it('asks "Still in your fridge?". Nothing is marked there, and only a tapped food counts', async () => {
    midWeek();
    await open();
    await press('budget-home');
    expect(await screen.findByText('Still in your fridge?')).toBeTruthy();
    expect(checked('Curd')).toBe(false);
    await press('home-save');
    await waitFor(() => expect(bodies('PUT /pantry/confirm')).toHaveLength(1));
    expect(JSON.stringify(bodies('PUT /pantry/confirm'))).not.toContain(CURD);
  });

  it('a tapped food is saved with its amount, and then the new plan is offered', async () => {
    midWeek();
    await open();
    await press('budget-home');
    await press('staple-Curd');
    expect(screen.getByText('Curd about 150 g')).toBeTruthy();
    await press('home-save');
    expect(await screen.findByText('Make a new plan with your food at home?')).toBeTruthy();
    expect(bodies('PUT /pantry/confirm')).toEqual([{ asOf: DUE.asOf, items: expect.arrayContaining([{ foodId: CURD, grams: 150 }]) }]);
  });

  it('a new plan is not made before the check. After Skip the sheet says that the list may be wrong', async () => {
    midWeek();
    server.plan!.days[0]!.meals.find((m) => m.slot === 'dinner')!.dietAlert = 'jain';
    await open();
    await press('fix-dinner');
    expect(await screen.findByText('Is this still right?')).toBeTruthy();
    await press('home-skip');
    expect(await screen.findByText('Make a new plan for your diet?')).toBeTruthy();
    expect(screen.getByTestId('remake-skipped')).toHaveTextContent('Your saved amounts at home are kept. The new grocery list may be wrong.');
    expect(bodies('PUT /pantry/confirm')).toEqual([]);
    expect(bodies('POST /plans')).toEqual([]);
  });
});

it('a list after a check says it has only the meals still to come', () => {
  const list = { planId: PLAN_ID, weekStart: '2026-12-07', householdSize: 2, items: [], totalCostInr: 100, usedCostInr: 100, hasEstimates: false, unpricedCount: 0 };
  expect(listForText(7, list)).toBe('For 7 days, 2 people');
  expect(listForText(7, { ...list, mealsLeftOnly: true })).toBe('For the meals still to come, 2 people');
  const next = { ...previewBody(PLAN_ID, 200), householdSize: 2 };
  const line = 'You checked your food at home, so the old list has only the meals still to come.';
  expect(compareTotals(list, next)).not.toContain(line);
  expect(compareTotals({ ...list, mealsLeftOnly: true }, next)).toContain(line);
});
