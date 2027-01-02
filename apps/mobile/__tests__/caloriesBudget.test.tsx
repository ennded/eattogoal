import { NO_ESTIMATE } from '../test-utils/estimateBody';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { CurrentPlanResponse, PlanDayMiss, PlanResponse, TargetsResponse } from '@eat2goal/shared';
import TargetsScreen from '../app/(app)/targets';
import { numbersChanged, otherWarnings, planAdvice } from '../src/lib/planAdvice';
import { indiaToday } from '../src/lib/planDates';
import { useAuthStore } from '../src/stores/authStore';
import { groceryBody } from '../test-utils/groceryBody';
import { errorBody, jsonResponse, profileBody, testUser } from '../test-utils/helpers';
import { changedBody, previewBody } from '../test-utils/changeBody';
import { PLAN_ID, planBody, targetsBody } from '../test-utils/planBody';
import { PlanFlow as PlanScreen, planFlowRouter } from '../test-utils/PlanFlow';

// Changing calories and budget, and making a new plan. Fake API and made-up numbers only.

const mockReplace = jest.fn();
const mockNavigate = jest.fn();
const mockPush = jest.fn((to: unknown) => planFlowRouter.push(to));
const mockBack = jest.fn(() => planFlowRouter.back());
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
  useRouter: () => ({ replace: mockReplace, navigate: mockNavigate, push: mockPush, canGoBack: () => true, back: mockBack }),
}));

const DRAFT_ID = '65a1f0c2e4b0a1b2c3d4e5f6';
const BUILT_WITH = { calories: 2050, protein: 90, fat: 57, carbs: 294, weeklyBudgetInr: 3000 };
const RANGE = { base: 2050, min: 1850, max: 2250, floor: 1500 };

/** The server's side: what is saved stays saved, also when the app is opened again. */
interface Server {
  plan: CurrentPlanResponse | null;
  targets: TargetsResponse;
  budget: number;
  /** Answers POST /plans. */
  build?: (body: Record<string, unknown>) => unknown;
  budgetError?: string;
  /** The grocery total of the waiting draft. The old list costs Rs 350. */
  draftTotal: number;
  /** The grocery total of the first draft. */
  planTotal: number;
}
let server: Server;
let requests: { call: string; body: Record<string, unknown> | undefined }[];
const originalFetch = globalThis.fetch;

const draft = (overrides: Partial<PlanResponse> = {}): PlanResponse => {
  const plan = planBody({ id: DRAFT_ID, builtWith: BUILT_WITH, ...overrides });
  plan.days[0]!.meals[0]!.name = 'New poha';
  // A waiting draft starts after today: the days up to today stay as they are in the approved plan.
  plan.days.forEach((day, i) => (day.date = `2099-01-0${i + 1}`));
  return plan;
};
const approvedPlan = (overrides: Partial<CurrentPlanResponse> = {}): CurrentPlanResponse => ({
  ...planBody({ status: 'approved', approvedAt: '2026-12-07T06:00:00.000Z', builtWith: BUILT_WITH }),
  ...overrides,
});

beforeEach(() => {
  jest.clearAllMocks();
  useAuthStore.setState({ status: 'signedIn', accessToken: 'access-1', user: testUser });
  server = { plan: planBody({ builtWith: BUILT_WITH }), targets: { ...targetsBody, calorieRange: RANGE }, budget: 3000, draftTotal: 290, planTotal: 1500 };
  requests = [];
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit) => {
    const call = `${init.method} ${url.split('/api/v1')[1]}`;
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    requests.push({ call, body });
    switch (call) {
      case 'GET /plans/current':
        return server.plan ? jsonResponse(200, server.plan) : jsonResponse(404, errorBody('NO_PLAN', 'No plan'));
      case 'GET /profile/targets':
        return jsonResponse(200, server.targets);
      case 'GET /profile':
        return jsonResponse(200, profileBody({ weeklyBudgetInr: server.budget, householdSize: 1 }));
      case 'PUT /profile/calories': {
        const { calorieChangeReset, ...rest } = server.targets;
        void calorieChangeReset;
        server.targets = { ...rest, targets: { ...rest.targets, calories: body!.calories as number } };
        return jsonResponse(200, server.targets);
      }
      case 'PUT /profile/budget':
        if (server.budgetError) return jsonResponse(400, errorBody('BUDGET_TOO_LOW', server.budgetError));
        server.budget = body!.weeklyBudgetInr as number;
        return jsonResponse(200, profileBody({ weeklyBudgetInr: server.budget, householdSize: 1 }));
      case `GET /plans/${PLAN_ID}/grocery-list`:
        return jsonResponse(200, groceryBody());
      case `GET /plans/${PLAN_ID}/grocery-preview`:
        return jsonResponse(200, previewBody(PLAN_ID, server.planTotal));
      case `GET /plans/${DRAFT_ID}/grocery-preview`:
        return jsonResponse(200, { planId: DRAFT_ID, firstDay: '2026-12-07', householdSize: 2, totalCostInr: server.draftTotal, hasEstimates: true, unpricedCount: 0 });
      case `POST /plans/${DRAFT_ID}/swap`: {
        const swapped = draft();
        swapped.days[0]!.meals[0]!.name = 'Upma';
        server.plan = { ...server.plan!, pendingDraft: swapped };
        server.draftTotal = 400;
        return jsonResponse(200, changedBody(swapped, 400));
      }
      case 'POST /plans': {
        const made = (server.build?.(body!) ?? jsonResponse(201, draft())) as ReturnType<typeof jsonResponse>;
        // As on the real server: the new draft is saved next to the approved plan, so a reload finds it.
        if (made.ok && body!.replaceApproved) server.plan = { ...server.plan!, pendingDraft: (await made.json()) as PlanResponse };
        return made;
      }
      case `POST /plans/${DRAFT_ID}/approve`:
        server.plan = draft({ status: 'approved', approvedAt: '2026-12-09T06:00:00.000Z' });
        return jsonResponse(200, server.plan);
      case `DELETE /plans/${DRAFT_ID}`:
        server.plan = { ...server.plan!, pendingDraft: undefined };
        return { ok: true, status: 204, json: async () => null };
      case 'GET /pantry/estimate':
        return jsonResponse(200, NO_ESTIMATE);
      default:
        throw new Error(`Unexpected call: ${call}`);
    }
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

/** Opens a screen with an empty cache, as after closing the app. */
async function open(Screen: () => React.JSX.Element | null) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: 0 }, queries: { retryDelay: 0, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <Screen />
    </QueryClientProvider>,
  );
}
const disabled = (testID: string) => screen.getByTestId(testID).props.accessibilityState?.disabled === true;
const sent = (call: string) => requests.filter((r) => r.call === call).map((r) => r.body);

describe('Calories', () => {
  it('can be changed and saved, and are still there after opening the app again', async () => {
    const first = await open(TargetsScreen);
    expect(await screen.findByTestId('Calories-value')).toHaveTextContent('2,050 kcal');
    expect(disabled('calories-save')).toBe(true);
    await fireEvent.press(screen.getByTestId('Calories-plus'));
    await fireEvent.press(screen.getByTestId('Calories-plus'));
    await fireEvent.press(screen.getByTestId('calories-save'));
    await waitFor(() => expect(sent('PUT /profile/calories')).toEqual([{ calories: 2070 }]));
    // It asks first, and makes nothing by itself
    expect(await screen.findByText('Make a new plan with these numbers?')).toBeTruthy();
    expect(sent('POST /plans')).toEqual([]);
    await fireEvent.press(screen.getByTestId('remake-cancel'));
    await first.unmount();

    await open(TargetsScreen);
    expect(await screen.findByTestId('Calories-value')).toHaveTextContent('2,070 kcal');
  });

  it('stops at 10% up and 10% down', async () => {
    server.targets.targets = { ...targetsBody.targets, calories: 2250 };
    const first = await open(TargetsScreen);
    await screen.findByTestId('Calories-value');
    expect([disabled('Calories-plus'), disabled('Calories-minus')]).toEqual([true, false]);
    await first.unmount();

    server.targets.targets = { ...targetsBody.targets, calories: 1850 };
    await open(TargetsScreen);
    await screen.findByTestId('Calories-value');
    expect([disabled('Calories-plus'), disabled('Calories-minus')]).toEqual([false, true]);
    expect(screen.getByTestId('calories-help')).toHaveTextContent('We calculated 2,050 kcal. You can change it by up to 10%.');
  });

  it('at the floor, "lower" is off and says why', async () => {
    server.targets = { ...targetsBody, targets: { ...targetsBody.targets, calories: 1200 }, calorieRange: { base: 1200, min: 1200, max: 1320, floor: 1200 } };
    await open(TargetsScreen);
    await screen.findByTestId('Calories-value');
    expect(disabled('Calories-minus')).toBe(true);
    expect(screen.getByTestId('calories-help')).toHaveTextContent("You can't go lower: 1,200 kcal a day is the lowest amount we plan for you.");
  });

  it('protein stays the same while the slider moves', async () => {
    await open(TargetsScreen);
    await fireEvent.press(await screen.findByTestId('Calories-plus'));
    expect(screen.getByTestId('target-protein')).toHaveTextContent(/90 g/);
  });

  it('tells the user when their change was reset, until they say OK', async () => {
    server.targets.calorieChangeReset = true;
    await open(TargetsScreen);
    expect(await screen.findByText('We reset your calories')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('calories-reset-ok'));
    await waitFor(() => expect(screen.queryByTestId('calories-reset')).toBeNull());
    expect(sent('PUT /profile/calories')).toEqual([{ calories: 2050 }]);
    expect(screen.queryByTestId('remake-sheet')).toBeNull();
  });
});

describe('Budget', () => {
  it('shows the grocery total (full packs) against the budget, not the cost of the grams', async () => {
    server.plan = planBody({ builtWith: BUILT_WITH, summary: { ...planBody().summary, estimatedGroceryCostInr: 700 } });
    await open(PlanScreen);
    expect(await screen.findByTestId('budget-card')).toHaveTextContent(/About Rs 1,500 of Rs 3,000/);
    expect(screen.queryByTestId('budget-over')).toBeNull();
  });

  it('over budget: says by how much, with both choices', async () => {
    server.budget = 1200;
    await open(PlanScreen);
    expect(await screen.findByTestId('budget-over')).toHaveTextContent('About Rs 300 over your weekly budget');
    expect(screen.getByText('Change budget')).toBeTruthy();
    expect(screen.getByText('Make a cheaper plan')).toBeTruthy();
  });

  it('can be changed from the plan, asks before a new plan, and is still there after opening the app again', async () => {
    const first = await open(PlanScreen);
    await fireEvent.press(await screen.findByTestId('budget-change'));
    await fireEvent.press(screen.getByTestId('Weekly budget-minus'));
    await fireEvent.press(screen.getByTestId('budget-save'));
    expect(await screen.findByText('Make a new plan with these numbers?')).toBeTruthy();
    expect(sent('PUT /profile/budget')).toEqual([{ weeklyBudgetInr: 2900, householdSize: 1, treatMealsPerWeek: 1 }]);
    await fireEvent.press(screen.getByTestId('remake-cancel'));
    expect(sent('POST /plans')).toEqual([]);
    expect(screen.getByText('Besan chilla 1')).toBeTruthy();
    await first.unmount();

    await open(PlanScreen);
    expect(await screen.findByTestId('budget-card')).toHaveTextContent(/of Rs 2,900/);
    expect(await screen.findByTestId('plan-changed')).toBeTruthy();
  });

  it('shows why the API refused a budget, and keeps the old one', async () => {
    server.budgetError = 'Choose at least Rs 2,000 a week for 4 people.';
    await open(PlanScreen);
    await fireEvent.press(await screen.findByTestId('budget-change'));
    await fireEvent.press(screen.getByTestId('Weekly budget-minus'));
    await fireEvent.press(screen.getByTestId('budget-save'));
    expect(await screen.findByTestId('budget-error')).toHaveTextContent('Choose at least Rs 2,000 a week for 4 people.');
    expect(server.budget).toBe(3000);
  });

  it('an old budget below the minimum opens as it is, and moves to at least the minimum', async () => {
    server.budget = 300;
    await open(PlanScreen);
    await fireEvent.press(await screen.findByTestId('budget-change'));
    expect(screen.getByTestId('Weekly budget-value')).toHaveTextContent('Rs 300');
    expect(disabled('budget-save')).toBe(true);
    await fireEvent.press(screen.getByTestId('Weekly budget-plus'));
    expect(screen.getByTestId('Weekly budget-value')).toHaveTextContent('Rs 500');
  });

  it('"Make a cheaper plan" asks first, then asks the API for one', async () => {
    server.budget = 1200;
    server.build = () => jsonResponse(201, draft());
    await open(PlanScreen);
    await fireEvent.press(await screen.findByTestId('budget-cheaper'));
    expect(sent('POST /plans')).toEqual([]);
    await fireEvent.press(screen.getByTestId('remake-confirm'));
    expect(await screen.findByText('Cheaper plan ready. Check it, then approve.')).toBeTruthy();
    expect(await screen.findByTestId('budget-cost')).toHaveTextContent('About Rs 290');
    expect(sent('POST /plans')).toEqual([{ cheaper: true }]);
  });

  it('no cheaper plan: says so and keeps the plan', async () => {
    server.budget = 1200;
    server.build = () => jsonResponse(409, errorBody('NO_CHEAPER_PLAN', 'none'));
    await open(PlanScreen);
    await fireEvent.press(await screen.findByTestId('budget-cheaper'));
    await fireEvent.press(screen.getByTestId('remake-confirm'));
    expect(await screen.findByText('No cheaper plan right now')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('remake-cancel'));
    expect(screen.getByText('Besan chilla 1')).toBeTruthy();
    expect(screen.getByText('Review and approve')).toBeTruthy();
  });
});

describe('An approved plan stays until the user confirms', () => {
  beforeEach(() => {
    server.plan = approvedPlan();
    server.budget = 2500;
  });

  it('a new plan waits as a draft; approving it switches', async () => {
    await open(PlanScreen);
    await fireEvent.press(await screen.findByTestId('plan-remake'));
    expect(screen.getByText('Your approved plan and grocery list stay active until you approve the new one.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('remake-confirm'));

    expect(await screen.findByText('Your approved plan is still active')).toBeTruthy();
    expect(sent('POST /plans')).toEqual([{ replaceApproved: true }]);
    expect(screen.getByText('New poha')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('plan-review'));
    await fireEvent.press(await screen.findByTestId('plan-approve'));
    expect(await screen.findByText('Approved')).toBeTruthy();
    expect(screen.queryByTestId('plan-waiting')).toBeNull();
  });

  it('shows the old and new grocery total before approval, and again after a swap', async () => {
    server.plan = approvedPlan({ pendingDraft: draft() });
    await open(PlanScreen);
    expect(await screen.findByText('Old grocery list: about Rs 350 (estimated)')).toBeTruthy();
    expect(screen.getByText('The new total is about Rs 60 lower.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('swap-breakfast'));
    expect(await screen.findByText('The new total is not lower. It is about Rs 50 higher.')).toBeTruthy();
    expect(screen.getByText('Review and approve')).toBeTruthy();
  });

  it('a lower food cost never promises lower groceries', async () => {
    server.budget = 300;
    server.draftTotal = 350;
    server.build = () => jsonResponse(201, draft({ summary: { ...planBody().summary, estimatedGroceryCostInr: 1100 } }));
    await open(PlanScreen);
    await fireEvent.press(await screen.findByTestId('budget-cheaper'));
    await fireEvent.press(screen.getByTestId('remake-confirm'));
    expect(await screen.findByText('The new total is not lower. It is about the same.')).toBeTruthy();
    expect(screen.queryByText(/cheaper$/)).toBeNull();
  });

  it('"Not now" makes nothing and leaves a note', async () => {
    await open(PlanScreen);
    await fireEvent.press(await screen.findByTestId('plan-remake'));
    await fireEvent.press(screen.getByTestId('remake-cancel'));
    expect(sent('POST /plans')).toEqual([]);
    expect(screen.getByText('Approved')).toBeTruthy();
    expect(screen.getByTestId('plan-changed')).toBeTruthy();
  });

  it('"Keep my old plan" shows the approved plan again', async () => {
    server.plan = approvedPlan({ pendingDraft: draft() });
    await open(PlanScreen);
    expect(await screen.findByText('New poha')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('plan-keep-old'));
    expect(await screen.findByText('Besan chilla 1')).toBeTruthy();
    expect(screen.getByText('Approved')).toBeTruthy();
    expect(requests.map((r) => r.call)).toContain(`DELETE /plans/${DRAFT_ID}`);
  });

  it.each([['placed', /You already ordered groceries/], ['open', /You may have a grocery order/]] as const)('warns about groceries: %s', async (groceryOrder, message) => {
    server.plan = approvedPlan({ groceryOrder });
    await open(PlanScreen);
    await fireEvent.press(await screen.findByTestId('plan-remake'));
    expect(screen.getByText(message)).toBeTruthy();
    expect(disabled('remake-confirm')).toBe(false);
  });

  it('no order, no warning', async () => {
    await open(PlanScreen);
    await fireEvent.press(await screen.findByTestId('plan-remake'));
    expect(screen.queryByText('Check your groceries')).toBeNull();
  });
});

describe('Old plans', () => {
  it('without saved numbers show no "numbers changed" note', async () => {
    server.plan = planBody();
    server.budget = 700;
    await open(PlanScreen);
    expect(await screen.findByTestId('budget-card')).toBeTruthy();
    await screen.findByText(/of 2,050/);
    expect(screen.queryByTestId('plan-changed')).toBeNull();
  });

  it('numbersChanged looks at calories, protein and budget', () => {
    const plan = planBody({ builtWith: BUILT_WITH });
    const same = targetsBody.targets;
    expect(numbersChanged(plan, same, 3000)).toBe(false);
    expect(numbersChanged(plan, { ...same, calories: 2100 }, 3000)).toBe(true);
    // A small change, as after a weigh-in, is no reason to ask for a new plan.
    expect(numbersChanged(plan, { ...same, calories: 2099 }, 3000)).toBe(false);
    expect(numbersChanged(plan, { ...same, calories: 2001 }, 3000)).toBe(false);
    expect(numbersChanged(plan, { ...same, calories: 2000 }, 3000)).toBe(true);
    expect(numbersChanged(plan, { ...same, protein: 95 }, 3000)).toBe(false);
    expect(numbersChanged(plan, { ...same, protein: 100 }, 3000)).toBe(true);
    expect(numbersChanged(plan, same, 2900)).toBe(true);
    expect(numbersChanged(plan, undefined, undefined)).toBe(false);
    expect(numbersChanged(planBody(), { ...same, calories: 2100 }, 2900)).toBe(false);
  });
});

describe('Days that miss a target', () => {
  const TODAY = '2026-12-07';
  const missing = (misses: PlanDayMiss[], overrides: Partial<PlanResponse> = {}) => {
    const plan = planBody({ builtWith: BUILT_WITH, ...overrides });
    plan.days[2]!.misses = misses;
    return plan;
  };
  const protein: PlanDayMiss = { rule: 'protein', direction: 'low', amount: 12 };
  const at = (calories: number): TargetsResponse => ({ ...targetsBody, targets: { ...targetsBody.targets, calories }, calorieRange: RANGE });

  it('names the day and suggests more calories while there is room', () => {
    expect(planAdvice(missing([protein]), at(2050), false, TODAY)).toEqual({
      days: ['Wednesday is 12 g short on protein.'],
      suggestion: 'Try about 100 more calories a day. It leaves more room for protein.',
      changeCalories: true,
    });
  });

  it('never suggests more than the 10% limit leaves', () => {
    expect(planAdvice(missing([protein]), at(2210), false, TODAY)!.suggestion).toMatch(/about 40 more calories/);
  });

  it('no room left: a swap on a draft, else no better option', () => {
    expect(planAdvice(missing([protein]), at(2250), false, TODAY)).toMatchObject({ suggestion: 'Try swapping a meal on that day.', changeCalories: false });
    expect(planAdvice(missing([protein], { status: 'approved' }), at(2250), false, TODAY)!.suggestion).toBe('There is no better option right now.');
  });

  it('says nothing when every day is fine, the day is over, or the plan is old', () => {
    expect(planAdvice(missing([]), at(2050), false, TODAY)).toBeNull();
    expect(planAdvice(missing([protein]), at(2050), false, '2026-12-10')).toBeNull();
    expect(planAdvice(planBody(), at(2050), false, TODAY)).toBeNull();
  });

  it('other misses are in simple words too', () => {
    const plan = missing([{ rule: 'calories', direction: 'low', amount: 250 }, { rule: 'fat' }]);
    expect(planAdvice(plan, at(2050), false, TODAY)!.days).toEqual(['Wednesday is 250 kcal under your target, and is outside the healthy range for fat.']);
  });

  it('does not say the same thing twice in the notes', () => {
    const warnings = ['This week may cost about Rs 900, over your budget of Rs 700', '1 day does not fully meet your targets', 'Only 1 treat meals fit'];
    expect(otherWarnings(planBody({ builtWith: BUILT_WITH, warnings }))).toEqual(['Only 1 treat meals fit']);
    expect(otherWarnings(planBody({ warnings }))).toEqual(warnings);
  });

  it('the plan screen shows it, and "Change calories" opens the targets', async () => {
    const plan = missing([protein]);
    plan.days[2]!.date = indiaToday();
    server.plan = plan;
    await open(PlanScreen);
    expect(await screen.findByText('Wednesday is 12 g short on protein.')).toBeTruthy();
    await fireEvent.press(await screen.findByTestId('advice-calories'));
    expect(mockPush).toHaveBeenCalledWith('/targets');
  });
});

it('the plan id of the approved plan is never the one that is approved again', async () => {
  server.plan = approvedPlan({ pendingDraft: draft() });
  await open(PlanScreen);
  await fireEvent.press(await screen.findByTestId('plan-review'));
  await fireEvent.press(await screen.findByTestId('plan-approve'));
  await waitFor(() => expect(requests.map((r) => r.call)).toContain(`POST /plans/${DRAFT_ID}/approve`));
  expect(requests.map((r) => r.call)).not.toContain(`POST /plans/${PLAN_ID}/approve`);
});
