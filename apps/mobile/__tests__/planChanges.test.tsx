import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import type { CurrentPlanResponse, GroceryPreviewResponse, PlanDish, PlanResponse } from '@eat2goal/shared';
import { indiaToday } from '../src/lib/planDates';
import { UNDO_MS } from '../src/lib/usePlanChanges';
import { useAuthStore } from '../src/stores/authStore';
import { changedBody, dishBody, previewBody, UNDO_ID } from '../test-utils/changeBody';
import { errorBody, jsonResponse, profileBody, testUser } from '../test-utils/helpers';
import { planBody, targetsBody } from '../test-utils/planBody';
import { PlanFlow, planFlowRouter } from '../test-utils/PlanFlow';

// Undo, the dish list, Add a dish, the final list and the start date. Fake API and made-up numbers only.

const mockPush = jest.fn((to: unknown) => planFlowRouter.push(to));
const mockBack = jest.fn(() => planFlowRouter.back());
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
  useRouter: () => ({ replace: jest.fn(), navigate: jest.fn(), push: mockPush, back: mockBack, canGoBack: () => true }),
}));

const DAY = '2026-12-07';
const A = '65a1f0c2e4b0a1b2c3d4e5a1';
const B = '65a1f0c2e4b0a1b2c3d4e5a2';
const C = '65a1f0c2e4b0a1b2c3d4e5a3';
const DRAFT_ID = '65a1f0c2e4b0a1b2c3d4e5f6';
const BEFORE = { kcal: 1900, protein: 88, carbs: 250, fat: 60, costInr: 120 };

let current: CurrentPlanResponse;
let dishes: PlanDish[];
/** Answers a change by its path, for example "swap". */
let onChange: (path: string, body: Record<string, unknown>) => unknown;
let sent: { path: string; body: Record<string, unknown> }[];
let lists: string[];
let previewTotal: number;
let previewPrices: GroceryPreviewResponse['prices'];
const originalFetch = globalThis.fetch;

const offline = () => {
  throw new TypeError('Network request failed');
};
const error = (status: number, code: string) => jsonResponse(status, errorBody(code, `API text for ${code}`));
/** The made-up plan with other meals on the first day. */
function planWith(change: (plan: PlanResponse) => void): PlanResponse {
  const plan = planBody();
  change(plan);
  return plan;
}
const renamed = (name: string) => planWith((p) => {
  p.days[0]!.meals[1]!.name = name;
  p.days[0]!.totals.kcal = 1955;
});
const withAdded = () => planWith((p) => {
  p.days[0]!.meals.push({ ...p.days[0]!.meals[1]!, recipeId: A, name: 'Cucumber salad', homeMeasure: '1 bowl', kcal: 60, protein: 2, isAdded: true });
  p.days[0]!.totals.kcal = 1960;
});

beforeEach(() => {
  jest.clearAllMocks();
  useAuthStore.setState({ status: 'signedIn', accessToken: 'access-1', user: testUser });
  current = planBody();
  dishes = [dishBody(A, 'Moong dal'), dishBody(B, 'Chole')];
  onChange = () => jsonResponse(200, changedBody(renamed('Chole')));
  sent = [];
  lists = [];
  previewTotal = 900;
  previewPrices = undefined;
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit) => {
    const path = url.split('/api/v1')[1]!;
    if (path === '/plans/current') return jsonResponse(200, current);
    if (path === '/profile/targets') return jsonResponse(200, targetsBody);
    if (path === '/profile') return jsonResponse(200, profileBody({ weeklyBudgetInr: 1000, householdSize: 1 }));
    if (path.endsWith('/grocery-preview')) return jsonResponse(200, { ...previewBody(path.split('/')[2]!, previewTotal), ...(previewPrices ? { prices: previewPrices } : {}) });
    if (path.endsWith('/grocery-list')) return error(409, 'PLAN_NOT_APPROVED');
    if (init.method === 'GET' && path.includes('/dishes?')) {
      lists.push(path);
      return jsonResponse(200, { before: BEFORE, dishes });
    }
    const change = /^\/plans\/[^/]+\/(swap|dishes|dishes\/remove|undo|approve)$/.exec(path);
    if (init.method === 'POST' && change) {
      const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      sent.push({ path: change[1]!, body });
      return onChange(change[1]!, body);
    }
    throw new Error(`Unexpected call: ${init.method} ${path}`);
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

async function open() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: 0 }, queries: { retryDelay: 0, gcTime: 0 } } });
  await render(
    <QueryClientProvider client={client}>
      <PlanFlow />
    </QueryClientProvider>,
  );
  return client;
}
async function openReview() {
  const client = await open();
  await fireEvent.press(await screen.findByTestId('plan-review'));
  await screen.findByTestId('review-summary');
  return client;
}
const disabled = (testID: string) => screen.getByTestId(testID).props.accessibilityState?.disabled === true;

describe('Undo', () => {
  it('puts the old dish and the old numbers back', async () => {
    onChange = (path) => jsonResponse(200, path === 'undo' ? { ...changedBody(planBody()), undoId: undefined } : changedBody(renamed('Chole')));
    await open();
    await fireEvent.press(await screen.findByTestId('swap-lunch'));
    expect(await screen.findByText('Chole')).toBeTruthy();
    await fireEvent.press(within(screen.getByTestId('toast')).getByText('Undo'));

    expect(await screen.findByText('Rajma 1')).toBeTruthy();
    expect(within(screen.getByTestId('day-totals')).getByText(/1,900/)).toBeTruthy();
    expect(sent).toEqual([
      { path: 'swap', body: { date: DAY, slot: 'lunch' } },
      { path: 'undo', body: { undoId: UNDO_ID } },
    ]);
    expect(screen.getByText('Change undone')).toBeTruthy();
    expect(screen.queryByText('Undo')).toBeNull();
  });

  it('a swap that takes the fruit out says so in one line, and Undo brings both back', async () => {
    const plan = planBody();
    const day = plan.days.find((d) => d.date === DAY)!;
    const snack = day.meals.find((m) => m.slot === 'snack')!;
    const guava = { ...snack, recipeId: '65a1f0c2e4b0a1b2c3d4e5aa', name: 'Amrud (Guava)', homeMeasure: '1 guava (117 g to eat)', isAdded: true };
    const withFruit = { ...plan, days: plan.days.map((d) => (d.date === DAY ? { ...d, meals: [...d.meals, guava] } : d)) };
    current = withFruit;
    onChange = (path) => jsonResponse(200, path === 'undo' ? { ...changedBody(withFruit), undoId: undefined } : changedBody(renamed('Chole')));
    await open();
    expect(await screen.findByText('+ Amrud (Guava)')).toBeTruthy();
    await fireEvent.press(await screen.findByTestId('swap-lunch'));
    expect(await screen.findByText('Meal swapped to Chole. Amrud (Guava) removed so the meal fits')).toBeTruthy();
    expect(screen.queryByText('+ Amrud (Guava)')).toBeNull();
    await fireEvent.press(within(screen.getByTestId('toast')).getByText('Undo'));
    expect(await screen.findByText('Rajma 1')).toBeTruthy();
    expect(screen.getByText('+ Amrud (Guava)')).toBeTruthy();
  });

  it('is offered for 6 seconds', async () => {
    await open();
    await screen.findByTestId('swap-lunch');
    jest.useFakeTimers();
    try {
      await fireEvent.press(screen.getByTestId('swap-lunch'));
      await waitFor(() => expect(screen.getByText('Undo')).toBeTruthy());
      expect(UNDO_MS).toBe(6000);
      await act(async () => void jest.advanceTimersByTime(4500));
      expect(screen.getByText('Undo')).toBeTruthy();
      await act(async () => void jest.advanceTimersByTime(1600));
      expect(screen.queryByText('Undo')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('that comes too late says so, and loads the plan again', async () => {
    onChange = (path) => (path === 'undo' ? error(409, 'UNDO_GONE') : jsonResponse(200, changedBody(renamed('Chole'))));
    await open();
    await fireEvent.press(await screen.findByTestId('swap-lunch'));
    current = renamed('Chole');
    await fireEvent.press(await screen.findByText('Undo'));
    expect(await screen.findByText('This change can no longer be undone')).toBeTruthy();
    expect(screen.getByText('Chole')).toBeTruthy();
  });
});

describe('See more options', () => {
  it('shows the day before and after, and saves only on the button', async () => {
    await open();
    await fireEvent.press(await screen.findByTestId('options-lunch'));
    await fireEvent.press(await screen.findByTestId(`dish-${B}`));
    const change = within(screen.getByTestId('day-change'));
    for (const value of ['1,900 kcal', '2,110 kcal', '88 g', '100 g', '250 g', '275 g', '60 g', '66 g']) expect(change.getByText(value)).toBeTruthy();
    expect(screen.queryByTestId('goal-warning')).toBeNull();
    expect(sent).toEqual([]);

    await fireEvent.press(screen.getByTestId('dish-confirm'));
    expect(await within(screen.getByTestId('meal-lunch')).findByText('Chole')).toBeTruthy();
    expect(sent).toEqual([{ path: 'swap', body: { date: DAY, slot: 'lunch', recipeId: B } }]);
    expect(lists[0]).toContain(`change=swap&date=${DAY}&slot=lunch`);
    expect(screen.queryByTestId('dish-sheet')).toBeNull();
  });

  it('a dish against the goal or below the calorie floor has a red warning, and can be chosen', async () => {
    dishes = [dishBody(B, 'Chole', { misses: [{ rule: 'protein', direction: 'low', amount: 12 }], belowFloor: true })];
    await open();
    await fireEvent.press(await screen.findByTestId('options-lunch'));
    expect(within(await screen.findByTestId(`dish-${B}`)).getByText('Goes against your goal')).toBeTruthy();
    await fireEvent.press(screen.getByTestId(`dish-${B}`));
    const warning = within(screen.getByTestId('goal-warning'));
    expect(warning.getByText('With this dish, Monday is below the lowest calories we advise for you.')).toBeTruthy();
    expect(warning.getByText('With this dish, Monday is 12 g short on protein.')).toBeTruthy();
    expect(disabled('dish-confirm')).toBe(false);
    await fireEvent.press(screen.getByTestId('dish-confirm'));
    await waitFor(() => expect(sent).toHaveLength(1));
  });

  it('offline: the sheet says it was not saved, the old dish stays, and Try again checks the plan first', async () => {
    onChange = offline;
    await open();
    await fireEvent.press(await screen.findByTestId('options-lunch'));
    await fireEvent.press(await screen.findByTestId(`dish-${B}`));
    await fireEvent.press(screen.getByTestId('dish-confirm'));
    expect(await within(screen.getByTestId('dish-sheet')).findByText('Not saved')).toBeTruthy();
    expect(screen.getByText('Rajma 1')).toBeTruthy();

    // The first try did reach the server: nothing is sent twice.
    current = renamed('Chole');
    await fireEvent.press(within(screen.getByTestId('dish-sheet')).getByText('Try again'));
    expect(await within(screen.getByTestId('meal-lunch')).findByText('Chole')).toBeTruthy();
    expect(sent).toHaveLength(1);
  });
});

describe('Add a dish', () => {
  it('searches after a short wait, and blocks dishes that are not safe', async () => {
    await open();
    await fireEvent.press(await screen.findByTestId('add-lunch'));
    await screen.findByTestId(`dish-${A}`);
    dishes = [
      dishBody(A, 'Peanut chaat', { blocked: { reason: 'allergen', allergens: ['peanut'] } }),
      dishBody(B, 'Egg curry', { blocked: { reason: 'diet' } }),
      dishBody('507f1f77bcf86cd7994390aa', 'Rajma', { blocked: { reason: 'same_dish' } }),
      dishBody(C, 'Bhel'),
    ];
    for (const typed of ['c', 'ch', 'cha', 'chaat']) await fireEvent.changeText(screen.getByTestId('dish-search'), typed);
    const peanut = within(await screen.findByText('Peanut chaat').then(() => screen.getByTestId(`dish-${A}`)));
    expect(peanut.getByText('Not safe for your allergy (peanut)')).toBeTruthy();
    expect(within(screen.getByTestId(`dish-${B}`)).getByText('Does not fit your diet')).toBeTruthy();
    expect(screen.getByText('Another version of this dish is already in this week')).toBeTruthy();
    // One request for the word, not one for each letter.
    expect(lists.filter((l) => l.includes('q='))).toEqual([expect.stringContaining('q=chaat')]);

    expect([disabled(`dish-${A}`), disabled(`dish-${B}`), disabled(`dish-${C}`)]).toEqual([true, true, false]);
    await fireEvent.press(screen.getByTestId(`dish-${A}`));
    expect(screen.queryByTestId('dish-confirm')).toBeNull();
  });

  it('adds the dish to the meal, and Remove takes it out', async () => {
    onChange = (path) => jsonResponse(200, changedBody(path === 'dishes' ? withAdded() : planBody()));
    await open();
    await fireEvent.press(await screen.findByTestId('add-lunch'));
    await fireEvent.press(await screen.findByTestId(`dish-${A}`));
    await fireEvent.press(screen.getByTestId('dish-confirm'));

    expect(await within(await screen.findByTestId(`added-${A}`)).findByText('+ Cucumber salad')).toBeTruthy();
    expect(within(screen.getByTestId('day-totals')).getByText(/1,960/)).toBeTruthy();
    expect(screen.getByText('Cucumber salad added')).toBeTruthy();
    // The planned dish is still there
    expect(screen.getByText('Rajma 1')).toBeTruthy();

    await fireEvent.press(screen.getByTestId(`remove-${A}`));
    await waitFor(() => expect(screen.queryByTestId(`added-${A}`)).toBeNull());
    expect(sent).toEqual([
      { path: 'dishes', body: { date: DAY, slot: 'lunch', recipeId: A } },
      { path: 'dishes/remove', body: { date: DAY, slot: 'lunch', recipeId: A } },
    ]);
    expect(within(screen.getByTestId('day-totals')).getByText(/1,900/)).toBeTruthy();
  });

  it('juice: says when it cannot go here, and offers the whole fruit first', async () => {
    dishes = [dishBody(A, 'Santra Juice (Orange Juice)', { wholeFruit: { recipeId: C, name: 'Santra (Orange)' } }), dishBody(B, 'Seb Juice (Apple Juice)', { blocked: { reason: 'juice_limit' } })];
    onChange = () => jsonResponse(200, changedBody(withAdded()));
    await open();
    await fireEvent.press(await screen.findByTestId('add-lunch'));
    expect(within(await screen.findByTestId(`dish-${B}`)).getByText('At most one glass of fruit juice a day')).toBeTruthy();
    await fireEvent.press(screen.getByTestId(`dish-${A}`));
    expect(await screen.findByText('Try Santra (Orange) instead')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('use-whole-fruit'));
    await waitFor(() => expect(sent).toEqual([{ path: 'dishes', body: { date: DAY, slot: 'lunch', recipeId: C } }]));
  });

  it('a full meal says so in the sheet', async () => {
    onChange = () => error(409, 'MEAL_FULL');
    await open();
    await fireEvent.press(await screen.findByTestId('add-lunch'));
    await fireEvent.press(await screen.findByTestId(`dish-${A}`));
    await fireEvent.press(screen.getByTestId('dish-confirm'));
    expect(await screen.findByText('This meal is full')).toBeTruthy();
  });

  it('Android back goes from the dish to the list, and then closes', async () => {
    await open();
    await fireEvent.press(await screen.findByTestId('add-lunch'));
    await fireEvent.press(await screen.findByTestId(`dish-${A}`));
    await fireEvent.press(screen.getByTestId('dish-back'));
    expect(screen.getByTestId('dish-search')).toBeTruthy();
    expect(sent).toEqual([]);
  });
});

describe('The final list', () => {
  it('has all 7 days with every meal, the costs against the budget, and marks a day that misses its target', async () => {
    current = planWith((p) => {
      p.days[2]!.misses = [{ rule: 'protein', direction: 'low', amount: 12 }];
    });
    previewTotal = 1100;
    await openReview();
    expect(screen.getAllByTestId(/^review-2026-12-\d\d$/)).toHaveLength(7);
    expect(screen.getByText('Besan chilla 1')).toBeTruthy();
    expect(screen.getByText('Paneer bhurji 7')).toBeTruthy();
    expect(within(screen.getByTestId('review-2026-12-07')).getByText('1,900 kcal · 88 g protein')).toBeTruthy();
    expect(screen.getByTestId('review-plan-cost')).toHaveTextContent('About Rs 1,500');
    await waitFor(() => expect(screen.getByTestId('review-grocery-total')).toHaveTextContent('About Rs 1,100 of Rs 1,000'));
    expect(screen.getByTestId('review-budget')).toHaveTextContent(/About Rs 100 over your weekly budget/);
    expect(screen.getByTestId('review-missed')).toHaveTextContent('1 day misses a target');
    expect(within(screen.getByTestId('review-2026-12-09-miss')).getByText('This day is 12 g short on protein.')).toBeTruthy();
    expect(screen.queryByTestId('review-2026-12-08-miss')).toBeNull();
  });

  it('shows the range, and says when only the middle of it fits the budget', async () => {
    previewPrices = { lowInr: 630, highInr: 1170, oldestOn: null, pricedCount: 5, sampleCount: 5, oldCount: 0 };
    await openReview();
    await waitFor(() => expect(screen.getByTestId('review-grocery-total')).toHaveTextContent('Rs 630 to Rs 1,170 of Rs 1,000'));
    expect(screen.getByTestId('review-budget')).toHaveTextContent('Close to your budget, may go a little over');
  });

  it('a swap there changes the meal, the day and the grocery total together', async () => {
    onChange = () => jsonResponse(200, changedBody(renamed('Chole'), 750));
    await openReview();
    await waitFor(() => expect(screen.getByTestId('review-grocery-total')).toHaveTextContent('About Rs 900 of Rs 1,000'));
    await fireEvent.press(screen.getByTestId('review-2026-12-07-swap-lunch'));
    expect(await screen.findByText('Chole')).toBeTruthy();
    expect(within(screen.getByTestId('review-2026-12-07')).getByText('1,955 kcal · 88 g protein')).toBeTruthy();
    expect(screen.getByTestId('review-grocery-total')).toHaveTextContent('About Rs 750 of Rs 1,000');
    expect(screen.getByText('Undo')).toBeTruthy();
  });

  it('a tap on a dish opens the options, and an unsafe dish has a red warning', async () => {
    current = planWith((p) => {
      p.days[0]!.meals[1]!.allergyAlert = ['gluten'];
    });
    await openReview();
    expect(screen.getByText('Not safe for your allergy (gluten). Please do not eat this.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('review-2026-12-07-lunch'));
    expect(await screen.findByTestId(`dish-${A}`)).toBeTruthy();
  });

  it('nothing is approved by opening it, and an approved plan has nothing to approve', async () => {
    await openReview();
    expect(sent).toEqual([]);
    onChange = () => {
      current = planBody({ status: 'approved', approvedAt: '2026-12-07T06:00:00.000Z' });
      return jsonResponse(200, current);
    };
    await fireEvent.press(screen.getByTestId('plan-approve'));
    expect(await screen.findByText('Approved')).toBeTruthy();
    expect(sent).toEqual([{ path: 'approve', body: {} }]);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });
});

describe('A new plan next to an approved one starts tomorrow', () => {
  /** The old plan has today, the draft starts the day after. */
  function waitingPlan(unsafe = false): CurrentPlanResponse {
    const old = planBody({ status: 'approved', approvedAt: '2026-12-07T06:00:00.000Z' });
    old.days[0]!.date = indiaToday();
    old.days[0]!.meals[1]!.name = 'Old rajma';
    if (unsafe) old.days[0]!.meals[1]!.dietAlert = 'jain';
    const draft = planBody({ id: DRAFT_ID });
    draft.days.forEach((d, i) => (d.date = `2099-01-0${i + 1}`));
    return { ...old, pendingDraft: draft };
  }

  it("today's meals from the approved plan stay on screen, with nothing to swap", async () => {
    current = waitingPlan();
    await open();
    const today = within(await screen.findByTestId('plan-today'));
    expect(today.getByText('Old rajma')).toBeTruthy();
    expect(today.getByText('Stays the same. The new plan starts after today.')).toBeTruthy();
    expect(screen.queryByTestId('plan-today-swap-lunch')).toBeNull();
    expect(screen.getByTestId('swap-lunch')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('plan-today-lunch'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/recipe/[id]', params: { id: '507f1f77bcf86cd799439011', date: indiaToday(), slot: 'lunch' } });
  });

  it("a dish of today that no longer fits has the red warning", async () => {
    current = waitingPlan(true);
    await open();
    expect(within(await screen.findByTestId('plan-today')).getByText(/Does not fit your Jain diet/)).toBeTruthy();
  });

  it("after approval today's meals come from the plan before", async () => {
    const { pendingDraft, days } = waitingPlan();
    current = { ...pendingDraft!, status: 'approved', approvedAt: '2026-12-07T06:00:00.000Z', today: days[0]! };
    await open();
    expect(within(await screen.findByTestId('plan-today')).getByText('Old rajma')).toBeTruthy();
    expect(screen.getByText('From your earlier plan. Your new plan starts tomorrow.')).toBeTruthy();
  });

  it('a draft that already covers today keeps today locked', async () => {
    current = waitingPlan();
    current.pendingDraft!.days[0]!.date = indiaToday();
    await open();
    expect(await screen.findByText('This day stays as it is in your approved plan.')).toBeTruthy();
    expect(screen.queryByTestId('swap-lunch')).toBeNull();
    expect(screen.queryByTestId('add-lunch')).toBeNull();
    expect(screen.queryByTestId('plan-today')).toBeNull();
    await fireEvent.press(screen.getByTestId('plan-review'));
    await screen.findByTestId('review-summary');
    expect(screen.queryByTestId(`review-${indiaToday()}-swap-lunch`)).toBeNull();
    expect(screen.getByTestId('review-2099-01-03-swap-lunch')).toBeTruthy();
  });
});
