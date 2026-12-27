import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import type { ChangedPlanResponse, CurrentPlanResponse, GroceryLineResponse, PlanResponse } from '@eat2goal/shared';
import { indiaToday } from '../src/lib/planDates';
import { useAuthStore } from '../src/stores/authStore';
import { changedBody, dishBody, UNDO_ID } from '../test-utils/changeBody';
import { DAL, RICE, dalLine, groceryBody, riceLine } from '../test-utils/groceryBody';
import { errorBody, jsonResponse, profileBody, testUser } from '../test-utils/helpers';
import { PLAN_ID, planBody, targetsBody } from '../test-utils/planBody';
import { PlanFlow } from '../test-utils/PlanFlow';

// Changing an approved plan on the Plan tab. Fake API and made-up numbers only.

jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
  useRouter: () => ({ replace: jest.fn(), navigate: jest.fn(), push: jest.fn(), back: jest.fn(), canGoBack: () => true }),
}));

const DRAFT_ID = '65a1f0c2e4b0a1b2c3d4e5f6';
const A = '65a1f0c2e4b0a1b2c3d4e5a1';
const addDays = (date: string, n: number) => new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10);
const TODAY = indiaToday();

let current: CurrentPlanResponse;
let onChange: (path: string, body: Record<string, unknown>) => unknown;
let sent: string[];
let lists: string[];
const originalFetch = globalThis.fetch;

/** Days: yesterday, today, tomorrow and 4 more. */
function approved(change: (plan: PlanResponse) => void = () => undefined, extra: Partial<CurrentPlanResponse> = {}): CurrentPlanResponse {
  const plan = planBody({ status: 'approved', approvedAt: '2026-12-07T06:00:00.000Z', canChange: true });
  plan.days.forEach((d, i) => (d.date = addDays(TODAY, i - 1)));
  plan.weekStart = plan.days[0]!.date;
  change(plan);
  return { ...plan, ...extra };
}
const rename = (day: number, name: string) => (p: PlanResponse) => void (p.days[day]!.meals.find((m) => m.slot === 'lunch')!.name = name);
const unsafeToday = (p: PlanResponse) => void (p.days[1]!.meals.find((m) => m.slot === 'lunch')!.allergyAlert = ['milk']);
const buy = (foodId: string, name: string, grams: number) => ({ foodId, name, grams });
function answer(plan: PlanResponse, alsoBuy: ChangedPlanResponse['alsoBuy'] = [], items: GroceryLineResponse[] = [riceLine, dalLine], undoId?: string): ChangedPlanResponse {
  return { ...changedBody(plan, 900, undoId), groceryList: groceryBody(items), alsoBuy };
}
const error = (status: number, code: string, details = {}) => jsonResponse(status, { error: { ...errorBody(code, `API text for ${code}`).error, details } });

beforeEach(() => {
  jest.clearAllMocks();
  useAuthStore.setState({ status: 'signedIn', accessToken: 'access-1', user: testUser });
  current = approved();
  onChange = () => jsonResponse(200, answer(approved(rename(2, 'Chole'))));
  sent = [];
  lists = [];
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit) => {
    const path = url.split('/api/v1')[1]!;
    if (path === '/plans/current') return jsonResponse(200, current);
    if (path === '/profile/targets') return jsonResponse(200, targetsBody);
    if (path === '/profile') return jsonResponse(200, profileBody({ weeklyBudgetInr: 1000, householdSize: 1 }));
    if (path.endsWith('/grocery-list')) return jsonResponse(200, groceryBody());
    if (path.endsWith('/grocery-preview')) return jsonResponse(200, changedBody(planBody({ id: DRAFT_ID })).groceryPreview);
    if (init.method === 'GET' && path.includes('/dishes?')) {
      lists.push(path);
      return jsonResponse(200, { before: { kcal: 1900, protein: 88, carbs: 250, fat: 60, costInr: 120 }, dishes: [dishBody(A, 'Moong dal')] });
    }
    const change = /^\/(plans\/[^/]+\/(swap|dishes|dishes\/remove|undo))$/.exec(path);
    if (init.method === 'POST' && change) {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      sent.push(`${change[1]} ${String(body.date ?? body.undoId)}`);
      return onChange(change[2]!, body);
    }
    throw new Error(`Unexpected call: ${init.method} ${path}`);
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

async function open() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: 0 }, queries: { retryDelay: 0 } } });
  await render(
    <QueryClientProvider client={client}>
      <PlanFlow />
    </QueryClientProvider>,
  );
  await screen.findByTestId('meal-lunch');
  return client;
}
/** Shows a day of the plan: 0 is yesterday, 1 is today, 2 is tomorrow. */
async function goToDay(i: number) {
  const { date } = current.days[i]!;
  const names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  await fireEvent.press(screen.getByLabelText(`${names[current.days[i]!.weekday]} ${Number(date.slice(-2))}`));
}
const TOMORROW = addDays(TODAY, 1);

describe('Approved plan: which days can change', () => {
  it('today and past days have no buttons and say why. Tomorrow has them all', async () => {
    await open();
    expect(screen.getByText('Today stays as it is. You can change meals from tomorrow on.')).toBeTruthy();
    expect(screen.queryByTestId(/^(swap|options|add|remove)-/)).toBeNull();
    await goToDay(0);
    expect(screen.getByText('This day is over, so it stays as it is.')).toBeTruthy();
    expect(screen.queryByTestId(/^(swap|options|add|remove)-/)).toBeNull();
    await goToDay(2);
    expect(screen.queryByTestId('day-note')).toBeNull();
    for (const id of ['swap-lunch', 'options-lunch', 'add-lunch']) expect(screen.getByTestId(id)).toBeTruthy();
  });

  it('a plan from before this update opens, has no buttons, and offers a new plan', async () => {
    current = approved(undefined, { canChange: undefined });
    await open();
    await goToDay(2);
    expect(screen.getByText('Rajma 3')).toBeTruthy();
    expect(screen.queryByTestId(/^swap-/)).toBeNull();
    await fireEvent.press(screen.getByTestId('plan-too-old-new'));
    expect(screen.getByText(/Your approved plan and grocery list stay active/)).toBeTruthy();
  });

  it('an unsafe dish today: only that dish can be swapped', async () => {
    current = approved(unsafeToday);
    onChange = () => jsonResponse(200, { ...answer(approved(rename(1, 'Safe dal'))), undoId: undefined });
    await open();
    expect(screen.getByText(/Not safe for your allergy \(milk.*Swap it\./)).toBeTruthy();
    expect(screen.getByText('Today you can only change food that is not right for you.')).toBeTruthy();
    expect(screen.queryByTestId(/^add-/)).toBeNull();
    for (const slot of ['breakfast', 'snack', 'dinner']) expect(screen.queryByTestId(`swap-${slot}`)).toBeNull();
    await fireEvent.press(within(screen.getByTestId('fix-lunch')).getByText('Swap this dish'));
    expect(await screen.findByText('Safe dal')).toBeTruthy();
    expect(sent).toEqual([`plans/${PLAN_ID}/swap ${TODAY}`]);
    expect(screen.queryByText('Undo')).toBeNull();
    expect(screen.queryByTestId('swap-lunch')).toBeNull();
  });

  it('today from the plan before: the unsafe dish there is swapped through the active plan', async () => {
    const old = approved(unsafeToday);
    const next = approved((p) => p.days.forEach((d, i) => (d.date = addDays(TODAY, i + 1))));
    current = { ...next, today: old.days[1]! };
    onChange = () => jsonResponse(200, { ...answer(next), undoId: undefined, today: approved(rename(1, 'Safe dal')).days[1]! });
    await open();
    expect(screen.queryByTestId('plan-today-swap-dinner')).toBeNull();
    await fireEvent.press(screen.getByTestId('plan-today-swap-lunch'));
    expect(await screen.findByText('Meal swapped to Safe dal')).toBeTruthy();
    expect(within(screen.getByTestId('plan-today')).getByText('Safe dal')).toBeTruthy();
    expect(sent).toEqual([`plans/${PLAN_ID}/swap ${TODAY}`]);
  });

  it('while a draft waits: today goes to the approved plan, a later day to the draft, and the draft stays', async () => {
    const draft = planBody({ id: DRAFT_ID });
    draft.days.forEach((d, i) => (d.date = addDays(TODAY, i + 1)));
    current = approved(unsafeToday, { pendingDraft: draft });
    onChange = () => {
      current = approved(rename(1, 'Safe dal'), { pendingDraft: draft });
      return jsonResponse(200, { ...answer(approved(rename(1, 'Safe dal'))), undoId: undefined });
    };
    await open();
    await fireEvent.press(screen.getByTestId('plan-today-swap-lunch'));
    expect(await within(screen.getByTestId('plan-today')).findByText('Safe dal')).toBeTruthy();
    expect(screen.getByText('Draft')).toBeTruthy();
    onChange = () => jsonResponse(200, changedBody({ ...draft }));
    await fireEvent.press(screen.getByTestId('swap-lunch'));
    await waitFor(() => expect(sent).toEqual([`plans/${PLAN_ID}/swap ${TODAY}`, `plans/${DRAFT_ID}/swap ${TOMORROW}`]));
  });
});

describe('An unsafe side', () => {
  const FOOD = '507f1f77bcf86cd799439011';
  const curd = (alert = true) => ({ ...planBody().days[0]!.meals.find((m) => m.kind === 'side')!, slot: 'lunch' as const, ...(alert ? { allergyAlert: ['milk' as const] } : {}) });
  const withCurd = (day: number, alert = true) => (p: PlanResponse) => void p.days[day]!.meals.push(curd(alert));
  const short = (day: number) => (p: PlanResponse) => {
    p.days[day]!.checkPassed = false;
    p.days[day]!.misses = [{ rule: 'protein', direction: 'low', amount: 11 }];
  };
  const noUndo = (plan: PlanResponse) => jsonResponse(200, { ...answer(plan), undoId: undefined });

  it('today: Remove is next to the warning, only for that side, and there is a gentle note and no Undo', async () => {
    current = approved(withCurd(1));
    onChange = () => noUndo(approved(short(1)));
    await open();
    const lunch = within(screen.getByTestId('meal-lunch'));
    expect(lunch.getByText(/Not safe for your allergy \(milk.*Remove it\./)).toBeTruthy();
    expect(screen.queryByTestId(/^(swap|options|add|fix)-/)).toBeNull();
    await fireEvent.press(lunch.getByText('Remove'));
    expect(await screen.findByText('Curd removed. Today is 11 g short on protein.')).toBeTruthy();
    expect(sent).toEqual([`plans/${PLAN_ID}/dishes/remove ${TODAY}`]);
    expect(JSON.parse(String((globalThis.fetch as jest.Mock).mock.calls.find(([u]) => String(u).endsWith('/remove'))![1].body))).toEqual({ date: TODAY, slot: 'lunch', foodId: FOOD });
    expect(screen.queryByTestId(`remove-${FOOD}`)).toBeNull();
    expect(screen.queryByText('Undo')).toBeNull();
  });

  it('a safe side has no Remove button, today or later', async () => {
    current = approved((p) => [1, 2].forEach((i) => withCurd(i, false)(p)));
    await open();
    expect(screen.getByText(/1 katori curd/)).toBeTruthy();
    expect(screen.queryByText('Remove')).toBeNull();
    await goToDay(2);
    expect(screen.getByText(/1 katori curd/)).toBeTruthy();
    expect(screen.queryByText('Remove')).toBeNull();
  });

  it('tomorrow: a day that is still on target has no extra note, and a short one offers to add a dish', async () => {
    const both = (p: PlanResponse) => [2, 3].forEach((i) => withCurd(i)(p));
    current = approved(both);
    onChange = () => noUndo(approved(withCurd(3)));
    await open();
    await goToDay(2);
    await fireEvent.press(screen.getByTestId(`remove-${FOOD}`));
    expect(await screen.findByText('Curd removed.')).toBeTruthy();
    onChange = () => noUndo(approved(short(3)));
    await goToDay(3);
    await fireEvent.press(screen.getByTestId(`remove-${FOOD}`));
    expect(await screen.findByText('Curd removed. Thursday is 11 g short on protein. You can add a dish if you like.')).toBeTruthy();
  });

  it('works on the Today card, when today is from the plan before', async () => {
    const next = approved((p) => p.days.forEach((d, i) => (d.date = addDays(TODAY, i + 1))));
    current = { ...next, today: approved(withCurd(1)).days[1]! };
    onChange = () => jsonResponse(200, { ...answer(next), undoId: undefined, today: approved(short(1)).days[1]! });
    await open();
    await fireEvent.press(screen.getByTestId(`plan-today-remove-${FOOD}`));
    expect(await screen.findByText('Curd removed. Today is 11 g short on protein.')).toBeTruthy();
    expect(screen.queryByTestId(`plan-today-remove-${FOOD}`)).toBeNull();
  });

  it('not saved: the side and its warning stay', async () => {
    current = approved(withCurd(1));
    onChange = () => error(500, 'INTERNAL');
    await open();
    await fireEvent.press(screen.getByTestId(`remove-${FOOD}`));
    expect(await screen.findByText("We couldn't save this. Your plan stays the same.")).toBeTruthy();
    expect(screen.getByText(/Not safe for your allergy/)).toBeTruthy();
  });
});

describe('Approved plan: groceries', () => {
  it('says what to buy, saves the new list for the Grocery tab, and Undo takes it away', async () => {
    onChange = (path) =>
      jsonResponse(200, path === 'undo' ? { ...answer(approved()), undoId: undefined, alsoBuy: undefined } : answer(approved(rename(2, 'Chole')), [buy(DAL, 'Toor dal', 200), buy(RICE, 'Basmati rice', 1100)]));
    const client = await open();
    await goToDay(2);
    await fireEvent.press(screen.getByTestId('swap-lunch'));
    expect(await screen.findByText('Meal swapped to Chole. Also buy: Toor dal 200 g and 1 more')).toBeTruthy();
    const card = within(screen.getByTestId('plan-also-buy'));
    expect(card.getByText('Toor dal: 200 g')).toBeTruthy();
    expect(card.getByText('Basmati rice: 1.1 kg')).toBeTruthy();
    expect(client.getQueryData(['grocery', testUser.id, PLAN_ID])).toEqual(groceryBody([riceLine, dalLine]));
    await fireEvent.press(screen.getByText('Undo'));
    expect(await screen.findByText('Rajma 3')).toBeTruthy();
    expect(sent.at(-1)).toBe(`plans/${PLAN_ID}/undo ${UNDO_ID}`);
    expect(screen.queryByTestId('plan-also-buy')).toBeNull();
  });

  it('adds up over two changes, drops what the newest list no longer needs, and can be hidden', async () => {
    await open();
    await goToDay(2);
    onChange = () => jsonResponse(200, answer(approved(rename(2, 'Chole')), [buy(DAL, 'Toor dal', 200), buy(RICE, 'Basmati rice', 300)]));
    await fireEvent.press(screen.getByTestId('swap-lunch'));
    await screen.findByText('Toor dal: 200 g');
    onChange = () => jsonResponse(200, answer(approved(rename(2, 'Kadhi')), [buy(DAL, 'Toor dal', 100)], [dalLine], 'a'.repeat(24)));
    await fireEvent.press(screen.getByTestId('swap-lunch'));
    expect(await screen.findByText('Toor dal: 300 g')).toBeTruthy();
    expect(screen.queryByText(/^Basmati rice:/)).toBeNull();
    await fireEvent.press(screen.getByTestId('also-buy-hide'));
    expect(screen.queryByTestId('plan-also-buy')).toBeNull();
  });

  it('groceries ordered: asks before the first change, and only once', async () => {
    current = approved(undefined, { groceryOrder: 'placed' });
    await open();
    await goToDay(2);
    await fireEvent.press(screen.getByTestId('swap-lunch'));
    expect(screen.getByText(/You already ordered groceries for this plan/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('order-ask-cancel'));
    expect(screen.queryByTestId('order-ask')).toBeNull();
    expect(sent).toEqual([]);
    await fireEvent.press(screen.getByTestId('options-lunch'));
    expect(lists).toEqual([]);
    await fireEvent.press(screen.getByTestId('order-ask-cancel'));
    await fireEvent.press(screen.getByTestId('swap-lunch'));
    await fireEvent.press(screen.getByTestId('order-ask-confirm'));
    expect(await screen.findByText('Chole')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('swap-lunch'));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(screen.queryByTestId('order-ask')).toBeNull();
  });

  it('an order in progress: the change is refused, with the reason, and the old dish stays', async () => {
    onChange = () => error(409, 'ORDER_IN_PROGRESS');
    await open();
    await goToDay(2);
    await fireEvent.press(screen.getByTestId('swap-lunch'));
    expect(await screen.findByText(/Your meals stay the same for now\. Finish or cancel the order/)).toBeTruthy();
    expect(screen.getByText('Rajma 3')).toBeTruthy();
  });
});

describe('Request limit', () => {
  it('a swap says "Please wait a moment", keeps the old dish, and can be tried again', async () => {
    onChange = () => error(429, 'RATE_LIMITED', { retryAfterSeconds: 120 });
    await open();
    await goToDay(2);
    await fireEvent.press(screen.getByTestId('swap-lunch'));
    expect(await screen.findByText('Please wait a moment. This was not saved. Rajma 3 stays in your plan.')).toBeTruthy();
    expect(screen.getByText('Rajma 3')).toBeTruthy();
    onChange = () => jsonResponse(200, answer(approved(rename(2, 'Chole'))));
    await fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByText('Chole')).toBeTruthy();
  });

  it('says it when the plan cannot be loaded, with the time to wait', async () => {
    const answers = globalThis.fetch;
    globalThis.fetch = jest.fn(async (url: string, init: RequestInit) =>
      url.endsWith('/plans/current') ? error(429, 'RATE_LIMITED', { retryAfterSeconds: 120 }) : answers(url, init),
    ) as unknown as typeof fetch;
    await render(
      <QueryClientProvider client={new QueryClient()}>
        <PlanFlow />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Please wait a moment')).toBeTruthy();
    expect(screen.getByText(/Try again in 2 minutes/)).toBeTruthy();
  });
});
