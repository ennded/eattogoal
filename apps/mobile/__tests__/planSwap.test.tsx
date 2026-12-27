import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import type { MealType, PlanResponse } from '@eat2goal/shared';
import PlanScreen from '../app/(app)/(tabs)/plan';
import { ApiError, NetworkError } from '../src/lib/api';
import { swapErrorKind } from '../src/lib/planService';
import { useAuthStore } from '../src/stores/authStore';
import { errorBody, jsonResponse, testUser } from '../test-utils/helpers';
import { PLAN_ID, planBody, targetsBody } from '../test-utils/planBody';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]), useRouter: () => ({ replace: mockReplace }) }));

// The plan shows Mon 7 Dec first (today is not in the made-up week).
const DAY = '2026-12-07';
const OTHER_ID = '65a1f0c2e4b0a1b2c3d4e5f6';

type Answer = () => unknown;
const apiError = (status: number, code: string): Answer => () => jsonResponse(status, errorBody(code, `API text for ${code}`));
const offline: Answer = () => {
  throw new TypeError('Network request failed');
};
const ok = (body: unknown): Answer => () => jsonResponse(200, body);

/** The made-up plan after the server swapped the first day's meal of `slot`. The day totals change too. */
function swappedPlan(slot: MealType, name = `New ${slot} dish`): PlanResponse {
  const plan = planBody();
  const day = plan.days[0]!;
  day.meals = day.meals.map((meal) =>
    meal.slot === slot && meal.kind !== 'side'
      ? { ...meal, name, homeMeasure: '1 plate', kcal: 455, protein: 31, recipeId: OTHER_ID }
      : meal,
  );
  day.totals = { ...day.totals, kcal: 1955, protein: 97 };
  return plan;
}

const originalFetch = globalThis.fetch;
/** Fake API. Each test sets the answers it needs, and may change them while it runs. */
function setApi(answers: { current: Answer; swap?: Answer; approve?: Answer }) {
  const bodies: unknown[] = [];
  const fetchMock = jest.fn(async (url: string, init: RequestInit) => {
    const call = `${init.method} ${url.replace('http://10.0.2.2:4000/api/v1', '')}`;
    if (call === 'GET /plans/current') return answers.current();
    if (call === 'GET /profile/targets') return jsonResponse(200, targetsBody);
    if (call === `POST /plans/${PLAN_ID}/swap` && answers.swap) {
      bodies.push(JSON.parse(String(init.body)));
      return answers.swap();
    }
    if (call === `POST /plans/${PLAN_ID}/approve` && answers.approve) return answers.approve();
    throw new Error(`Unexpected call: ${call}`);
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return {
    answers,
    bodies,
    calls: () => fetchMock.mock.calls.map(([url, init]) => `${init.method} ${url.split('/api/v1')[1]}`),
    swapCalls: () => fetchMock.mock.calls.filter(([url]) => url.endsWith('/swap')).length,
  };
}

async function renderPlan() {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false, gcTime: 0 }, queries: { retryDelay: 0, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <PlanScreen />
    </QueryClientProvider>,
  );
}

const isDisabled = (testID: string) => screen.getByTestId(testID).props.accessibilityState?.disabled === true;

beforeEach(() => {
  jest.clearAllMocks();
  useAuthStore.setState({ status: 'signedIn', accessToken: 'access-1', user: testUser });
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('Swap: success', () => {
  it.each(['breakfast', 'lunch', 'snack', 'dinner'] as const)(
    '%s: the sheet shows the meal, Swap updates the card and the day totals without a reload',
    async (slot) => {
      const api = setApi({ current: ok(planBody()), swap: ok(swappedPlan(slot)) });
      await renderPlan();
      await fireEvent.press(await screen.findByTestId(`swap-${slot}`));

      const sheet = within(screen.getByTestId('swap-sheet'));
      expect(sheet.getByText(`Swap ${slot}`)).toBeTruthy();
      expect(sheet.getByText(/^Now: /)).toBeTruthy();
      await fireEvent.press(screen.getByTestId('swap-confirm'));

      expect(await within(screen.getByTestId(`meal-${slot}`)).findByText(`New ${slot} dish`)).toBeTruthy();
      const totals = within(screen.getByTestId('day-totals'));
      expect(totals.getByText(/1,955/)).toBeTruthy();
      expect(totals.getByText(/97 g/)).toBeTruthy();
      expect(screen.queryByTestId('swap-sheet')).toBeNull();
      expect(screen.getByTestId('toast')).toBeTruthy();
      expect(screen.getByText(`Meal swapped to New ${slot} dish`)).toBeTruthy();
      expect(Haptics.notificationAsync).toHaveBeenCalledWith('success');

      expect(api.bodies).toEqual([{ date: DAY, slot }]);
      // Only one plan load: the totals came from the swap answer.
      expect(api.calls().filter((c) => c === 'GET /plans/current')).toHaveLength(1);
    },
  );

  it('a draft shows the note near Approve; a treat meal has no Swap button', async () => {
    setApi({ current: ok(planBody()) });
    await renderPlan();
    expect(await screen.findByText("You can't swap meals after you approve.")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Tuesday 8'));
    expect(screen.queryByTestId('swap-dinner')).toBeNull();
    expect(screen.getByTestId('swap-lunch')).toBeTruthy();
  });

  it('an approved plan has no Swap buttons and no note', async () => {
    setApi({ current: ok(planBody({ status: 'approved', approvedAt: '2026-12-07T06:00:00.000Z' })) });
    await renderPlan();
    expect(await screen.findByText('Approved')).toBeTruthy();
    expect(screen.queryByTestId(/^swap-/)).toBeNull();
  });
});

describe('Swap: busy', () => {
  it('a double tap sends one request; while it runs only that card loads and the other buttons wait', async () => {
    let answer: (response: unknown) => void = () => undefined;
    const api = setApi({
      current: ok(planBody()),
      swap: () => new Promise((resolve) => { answer = resolve; }),
    });
    await renderPlan();
    await fireEvent.press(await screen.findByTestId('swap-lunch'));

    // Two taps in the same frame, before React draws the disabled button: only the lock can stop the second.
    const tap = screen.getByTestId('swap-confirm').props.onClick as (event: object) => void;
    await act(async () => {
      tap({ nativeEvent: {} });
      tap({ nativeEvent: {} });
    });
    // A third tap on the now disabled button.
    await fireEvent.press(screen.getByTestId('swap-confirm'));
    expect(api.swapCalls()).toBe(1);
    // React Query tells the screen about the running swap a moment later, so wait for the redraw.
    await waitFor(() => expect(screen.getByTestId('swap-confirm').props.accessibilityState.busy).toBe(true));

    // Close the sheet while it runs: the lunch card shows the spinner, the rest is disabled.
    await fireEvent.press(screen.getByTestId('swap-x'));
    expect(screen.queryByTestId('swap-sheet')).toBeNull();
    expect(screen.getByTestId('swap-lunch-loading')).toBeTruthy();
    expect(screen.queryByTestId('swap-dinner-loading')).toBeNull();
    expect(isDisabled('swap-dinner')).toBe(true);
    expect(isDisabled('swap-breakfast')).toBe(true);
    expect(isDisabled('plan-approve')).toBe(true);
    await fireEvent.press(screen.getByTestId('swap-dinner'));
    expect(screen.queryByTestId('swap-sheet')).toBeNull();

    answer(jsonResponse(200, swappedPlan('lunch')));
    expect(await screen.findByText('New lunch dish')).toBeTruthy();
    expect(api.swapCalls()).toBe(1);
    expect(isDisabled('swap-dinner')).toBe(false);
    expect(isDisabled('plan-approve')).toBe(false);
  });
});

describe('Swap: allergy', () => {
  it('shows what to leave out in the sheet, in the message and on the new dish', async () => {
    const before = planBody();
    Object.assign(before.days[0]!.meals.find((m) => m.slot === 'lunch')!, { leaveOut: ['mustard_seeds'] });
    const after = swappedPlan('lunch');
    Object.assign(after.days[0]!.meals.find((m) => m.slot === 'lunch')!, { leaveOut: ['hing'] });
    setApi({ current: ok(before), swap: ok(after) });
    await renderPlan();
    await fireEvent.press(await screen.findByTestId('swap-lunch'));
    expect(within(screen.getByTestId('swap-sheet')).getByText('Make this without mustard seeds')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('swap-confirm'));
    expect(await within(screen.getByTestId('meal-lunch')).findByText('Make this without hing')).toBeTruthy();
    expect(screen.getByText('Meal swapped to New lunch dish. Make this without hing')).toBeTruthy();
  });
});

describe('Swap: errors', () => {
  it('409 NO_ALTERNATIVE: says so, offers Close only, and the plan stays the same', async () => {
    const api = setApi({ current: ok(planBody()), swap: apiError(409, 'NO_ALTERNATIVE') });
    await renderPlan();
    await fireEvent.press(await screen.findByTestId('swap-dinner'));
    await fireEvent.press(screen.getByTestId('swap-confirm'));

    const sheet = within(screen.getByTestId('swap-sheet'));
    expect(await sheet.findByText('No other meal fits')).toBeTruthy();
    expect(sheet.getByText(/Your plan stays the same/)).toBeTruthy();
    expect(screen.queryByTestId('swap-retry')).toBeNull();
    expect(screen.queryByTestId('swap-confirm')).toBeNull();

    await fireEvent.press(screen.getByTestId('swap-close'));
    expect(screen.queryByTestId('swap-sheet')).toBeNull();
    expect(within(screen.getByTestId('meal-dinner')).getByText('Paneer bhurji 1')).toBeTruthy();
    expect(within(screen.getByTestId('day-totals')).getByText(/1,900/)).toBeTruthy();
    expect(api.swapCalls()).toBe(1);
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();
  });

  it('offline: Try again reloads the plan first, then swaps', async () => {
    const api = setApi({ current: ok(planBody()), swap: offline });
    await renderPlan();
    await fireEvent.press(await screen.findByTestId('swap-breakfast'));
    await fireEvent.press(screen.getByTestId('swap-confirm'));

    expect(await within(screen.getByTestId('swap-sheet')).findByText("Can't reach Eat2Goal")).toBeTruthy();
    expect(within(screen.getByTestId('meal-breakfast')).getByText('Besan chilla 1')).toBeTruthy();

    api.answers.swap = ok(swappedPlan('breakfast'));
    await fireEvent.press(screen.getByTestId('swap-retry'));

    expect(await within(screen.getByTestId('meal-breakfast')).findByText('New breakfast dish')).toBeTruthy();
    expect(api.calls().slice(-3)).toEqual(['POST /plans/' + PLAN_ID + '/swap', 'GET /plans/current', 'POST /plans/' + PLAN_ID + '/swap']);
    expect(screen.getByText('Meal swapped to New breakfast dish')).toBeTruthy();
  });

  it('timeout or offline, but the first swap did reach the server: Try again shows the new meal and sends no second swap', async () => {
    const api = setApi({ current: ok(planBody()), swap: offline });
    await renderPlan();
    await fireEvent.press(await screen.findByTestId('swap-snack'));
    await fireEvent.press(screen.getByTestId('swap-confirm'));
    expect(await screen.findByTestId('swap-retry')).toBeTruthy();

    // The server saved the swap, only its answer was lost.
    api.answers.current = ok(swappedPlan('snack', 'Sprouts chaat'));
    await fireEvent.press(screen.getByTestId('swap-retry'));

    expect(await within(screen.getByTestId('meal-snack')).findByText('Sprouts chaat')).toBeTruthy();
    expect(within(screen.getByTestId('day-totals')).getByText(/1,955/)).toBeTruthy();
    expect(screen.getByText('This meal was already swapped to Sprouts chaat')).toBeTruthy();
    expect(screen.queryByTestId('swap-sheet')).toBeNull();
    expect(api.swapCalls()).toBe(1);
  });

  it('still offline on Try again: the message stays and nothing is swapped', async () => {
    const api = setApi({ current: ok(planBody()), swap: offline });
    await renderPlan();
    await fireEvent.press(await screen.findByTestId('swap-lunch'));
    await fireEvent.press(screen.getByTestId('swap-confirm'));
    expect(await screen.findByTestId('swap-retry')).toBeTruthy();

    api.answers.current = offline;
    await fireEvent.press(screen.getByTestId('swap-retry'));
    await waitFor(() => expect(screen.getByTestId('swap-retry').props.accessibilityState.busy).toBe(false));
    expect(within(screen.getByTestId('swap-sheet')).getByText("Can't reach Eat2Goal")).toBeTruthy();
    expect(api.swapCalls()).toBe(1);
  });

  it('409 PLAN_CHANGED: closes the sheet, explains it and loads the plan again', async () => {
    const changed = planBody();
    changed.days[0]!.meals[1]!.name = 'Chole 1';
    const api = setApi({ current: ok(planBody()), swap: apiError(409, 'PLAN_CHANGED') });
    await renderPlan();
    await fireEvent.press(await screen.findByTestId('swap-dinner'));

    api.answers.current = ok(changed);
    await fireEvent.press(screen.getByTestId('swap-confirm'));

    expect(await screen.findByText('Your plan was just changed')).toBeTruthy();
    expect(await screen.findByText('Chole 1')).toBeTruthy();
    expect(screen.queryByTestId('swap-sheet')).toBeNull();
    expect(api.calls().filter((c) => c === 'GET /plans/current')).toHaveLength(2);
    // The plan is still a draft, so Approve stays the main button.
    expect(screen.getByTestId('plan-approve')).toBeTruthy();
  });

  it('403 NOT_ELIGIBLE: opens the doctor message', async () => {
    setApi({ current: ok(planBody()), swap: apiError(403, 'NOT_ELIGIBLE') });
    await renderPlan();
    await fireEvent.press(await screen.findByTestId('swap-dinner'));
    await fireEvent.press(screen.getByTestId('swap-confirm'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/about-you/doctor'));
  });
});

describe('swapErrorKind', () => {
  it.each([
    [new NetworkError('offline'), 'retry'],
    [new ApiError(500, 'INTERNAL', 'x'), 'retry'],
    [new ApiError(409, 'NO_ALTERNATIVE', 'x'), 'final'],
    [new ApiError(400, 'TREAT_MEAL', 'x'), 'final'],
    [new ApiError(409, 'PLAN_CHANGED', 'x'), 'reload'],
    [new ApiError(409, 'PLAN_OUTDATED', 'x'), 'reload'],
    [new ApiError(409, 'PLAN_EXPIRED', 'x'), 'reload'],
    [new ApiError(409, 'PLAN_APPROVED', 'x'), 'reload'],
    [new ApiError(403, 'NOT_ELIGIBLE', 'x'), 'redirect'],
  ])('%s is %s', (err, kind) => {
    expect(swapErrorKind(err)).toBe(kind);
  });
});
