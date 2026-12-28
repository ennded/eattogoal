import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import { indiaToday, weekLabel } from '../src/lib/planDates';
import { useAuthStore } from '../src/stores/authStore';
import { errorBody, jsonResponse, testUser } from '../test-utils/helpers';
import { PLAN_ID, planBody, targetsBody } from '../test-utils/planBody';
import { PlanFlow, planFlowRouter } from '../test-utils/PlanFlow';
import { NO_ESTIMATE } from '../test-utils/estimateBody';
import { changedBody, previewBody } from '../test-utils/changeBody';

const mockReplace = jest.fn();
const mockNavigate = jest.fn();
const mockPush = jest.fn((to: unknown) => planFlowRouter.push(to));
const mockBack = jest.fn(() => planFlowRouter.back());
jest.mock('expo-router', () => ({ useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]), useRouter: () => ({ replace: mockReplace, navigate: mockNavigate, push: mockPush, back: mockBack, canGoBack: () => true }) }));

type Answer = () => unknown;
const noPlan: Answer = () => jsonResponse(404, errorBody('NO_PLAN', 'You have no plan yet'));
const apiError = (status: number, code: string): Answer => () => jsonResponse(status, errorBody(code, `API text for ${code}`));
const offline: Answer = () => {
  throw new TypeError('Network request failed');
};

const originalFetch = globalThis.fetch;
/** Fake API. Each test sets the answers it needs, and may change them while it runs. */
function setApi(answers: { current: Answer; build?: Answer; approve?: Answer; targets?: Answer; swap?: Answer }) {
  const fetchMock = jest.fn(async (url: string, init: RequestInit) => {
    const call = `${init.method} ${url.replace('http://10.0.2.2:4000/api/v1', '')}`;
    if (call === 'GET /plans/current') return answers.current();
    if (call === 'GET /profile/targets') return (answers.targets ?? (() => jsonResponse(200, targetsBody)))();
    if (call === 'GET /pantry/estimate') return jsonResponse(200, NO_ESTIMATE);
    if (call === 'GET /pantry/staples') return jsonResponse(200, { items: [] });
    if (call === `GET /plans/${PLAN_ID}/grocery-preview`) return jsonResponse(200, previewBody(PLAN_ID));
    if (call === `POST /plans/${PLAN_ID}/swap` && answers.swap) return answers.swap();
    if (call === 'POST /plans' && answers.build) return answers.build();
    if (call === `POST /plans/${PLAN_ID}/approve` && answers.approve) return answers.approve();
    throw new Error(`Unexpected call: ${call}`);
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return { answers, calls: () => fetchMock.mock.calls.map(([url, init]) => `${init.method} ${url.split('/api/v1')[1]}`) };
}

/** Before the first plan the app asks what is at home. "Skip" goes on. */
async function pressBuild() {
  await fireEvent.press(await screen.findByText('Build my week'));
  await fireEvent.press(await screen.findByTestId('home-skip'));
}

/** Approving is on the final list: Plan tab, "Review and approve", "Approve plan". */
async function pressApprove() {
  await fireEvent.press(await screen.findByText('Review and approve'));
  await fireEvent.press(await screen.findByText('Approve plan'));
}

async function renderPlan() {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false, gcTime: 0 }, queries: { retryDelay: 0, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <PlanFlow />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  useAuthStore.setState({ status: 'signedIn', accessToken: 'access-1', user: testUser });
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('Plan: loading and no plan', () => {
  it('shows the skeleton while loading', async () => {
    let answer: (response: unknown) => void = () => undefined;
    setApi({ current: () => new Promise((resolve) => { answer = resolve; }) });
    await renderPlan();
    expect(screen.getByTestId('plan-loading')).toBeTruthy();

    answer(noPlan());
    expect(await screen.findByText('No plan yet')).toBeTruthy();
    expect(screen.queryByTestId('plan-loading')).toBeNull();
  });

  it('no plan: "Build my week" calls POST /plans and shows the draft', async () => {
    const api = setApi({ current: noPlan, build: () => jsonResponse(201, planBody()) });
    await renderPlan();

    expect(await screen.findByText('No plan yet')).toBeTruthy();
    await pressBuild();

    expect(await screen.findByText('Review and approve')).toBeTruthy();
    expect(screen.getByText('Besan chilla 1')).toBeTruthy();
    expect(api.calls()).toContain('POST /plans');
  });
});

describe('Plan: draft', () => {
  it('shows 7 days, the 4 meals with portions, and the totals against the targets', async () => {
    setApi({ current: () => jsonResponse(200, planBody()) });
    await renderPlan();

    expect(await screen.findByText('7 to 13 Dec')).toBeTruthy();
    expect(screen.getByText('Draft')).toBeTruthy();
    expect(screen.getAllByTestId(/^day-2026/)).toHaveLength(7);

    const dinner = within(screen.getByTestId('meal-dinner'));
    expect(dinner.getByText('Paneer bhurji 1')).toBeTruthy();
    expect(dinner.getByText('3 rotis')).toBeTruthy();
    expect(dinner.getByText(/680 kcal/)).toBeTruthy();
    expect(dinner.getByText('27 g protein')).toBeTruthy();
    // The protein side sits in the snack card, not in a fifth card.
    expect(screen.getAllByTestId(/^meal-/)).toHaveLength(4);
    expect(within(screen.getByTestId('meal-snack')).getByText('+ 1 katori curd: 90 kcal, 5 g protein')).toBeTruthy();

    const totals = within(screen.getByTestId('day-totals'));
    expect(await totals.findByText(/of 2,050/)).toBeTruthy();
    expect(totals.getByText(/1,900/)).toBeTruthy();
    expect(totals.getByText(/of 90 g/)).toBeTruthy();
  });

  it('an allergy: says what to leave out, warns about an unsafe dish, and says nothing on the others', async () => {
    const plan = planBody();
    const set = (slot: string, extra: object) => Object.assign(plan.days[0]!.meals.find((m) => m.slot === slot && m.kind === 'recipe')!, extra);
    set('breakfast', { leaveOut: ['hing'] });
    set('lunch', { leaveOut: ['hing', 'mustard_seeds'] });
    set('dinner', { allergyAlert: ['gluten'] });
    setApi({ current: () => jsonResponse(200, plan) });
    await renderPlan();
    expect(await within(await screen.findByTestId('meal-breakfast')).findByText('Make this without hing')).toBeTruthy();
    expect(within(screen.getByTestId('meal-lunch')).getByText('Make this without hing and mustard seeds')).toBeTruthy();
    expect(within(screen.getByTestId('meal-dinner')).getByText('Not safe for your allergy (gluten). Please do not eat this. Build a new plan.')).toBeTruthy();
    expect(screen.queryByTestId('allergy-snack')).toBeNull();
    expect(screen.getByLabelText(/Make this without hing\. See how to cook it/)).toBeTruthy();
  });

  /** Day 1 with a diet note on these slots. */
  const dietPlan = (slots: string[], overrides: Parameters<typeof planBody>[0] = {}, dietAlert = 'jain') => {
    const plan = planBody(overrides);
    for (const slot of slots) Object.assign(plan.days[0]!.meals.find((m) => m.slot === slot && m.kind === 'recipe')!, { dietAlert });
    return plan;
  };

  it.each([['jain', 'Jain'], ['veg', 'vegetarian'], ['vegan', 'vegan']])('%s: one dish that does not fit has a note and a swap button', async (diet, words) => {
    const api = setApi({ current: () => jsonResponse(200, dietPlan(['dinner'], {}, diet)), swap: () => jsonResponse(200, changedBody(planBody())) });
    await renderPlan();
    const dinner = within(await screen.findByTestId('meal-dinner'));
    expect(dinner.getByText(`Does not fit your ${words} diet. Swap it or make a new plan.`)).toBeTruthy();
    expect(screen.getByLabelText(new RegExp(`Does not fit your ${words} diet\\. See how to cook it`))).toBeTruthy();
    for (const slot of ['breakfast', 'lunch', 'snack']) {
      expect(screen.queryByTestId(`allergy-${slot}`)).toBeNull();
      expect(screen.queryByTestId(`fix-${slot}`)).toBeNull();
    }
    await fireEvent.press(dinner.getByText('Swap this dish'));
    // One tap: the swap is sent at once, and the note is gone with the dish.
    await waitFor(() => expect(screen.queryByText(/Does not fit your/)).toBeNull());
    expect(api.calls()).toContain(`POST /plans/${PLAN_ID}/swap`);
  });

  it('two dishes that do not fit: a swap would be refused, so the button makes a new plan', async () => {
    const api = setApi({ current: () => jsonResponse(200, dietPlan(['lunch', 'dinner'])), build: () => jsonResponse(201, planBody()) });
    await renderPlan();
    await fireEvent.press(await screen.findByTestId('fix-lunch'));
    expect(screen.getByText('Make a new plan for your diet?')).toBeTruthy();
    expect(api.calls()).not.toContain('POST /plans');
    expect(api.calls()).not.toContain(`POST /plans/${PLAN_ID}/swap`);
    await fireEvent.press(screen.getByTestId('remake-confirm'));
    await waitFor(() => expect(screen.queryByTestId('fix-lunch')).toBeNull());
    expect(api.calls()).toContain('POST /plans');
  });

  it('an approved plan cannot be swapped, so the button makes a new plan', async () => {
    setApi({ current: () => jsonResponse(200, dietPlan(['dinner'], { status: 'approved', approvedAt: '2026-12-07T06:00:00.000Z' })) });
    await renderPlan();
    expect(within(await screen.findByTestId('meal-dinner')).getByText('Make a new plan')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('fix-dinner'));
    expect(screen.getByText(/Your approved plan and grocery list stay active/)).toBeTruthy();
  });

  it('a side that does not fit has a Remove button, and an allergy warning comes before the diet note', async () => {
    const plan = dietPlan(['dinner']);
    Object.assign(plan.days[0]!.meals.find((m) => m.kind === 'side')!, { dietAlert: 'vegan' });
    Object.assign(plan.days[0]!.meals.find((m) => m.slot === 'dinner')!, { allergyAlert: ['gluten'] });
    setApi({ current: () => jsonResponse(200, plan) });
    await renderPlan();
    const snack = within(await screen.findByTestId('meal-snack'));
    expect(snack.getByText(/Does not fit your vegan diet/)).toBeTruthy();
    expect(snack.getByText('Remove')).toBeTruthy();
    expect(snack.queryByText('Make a new plan')).toBeNull();
    const dinner = within(screen.getByTestId('meal-dinner'));
    expect(dinner.getByText(/Not safe for your allergy/)).toBeTruthy();
    expect(dinner.queryByText(/Does not fit your/)).toBeNull();
  });

  it('changes the day, and shows a treat meal without made-up protein', async () => {
    setApi({ current: () => jsonResponse(200, planBody()) });
    await renderPlan();
    await fireEvent.press(await screen.findByLabelText('Tuesday 8'));

    expect(screen.getByText('Besan chilla 2')).toBeTruthy();
    expect(screen.queryByText('Besan chilla 1')).toBeNull();
    const dinner = within(screen.getByTestId('meal-dinner'));
    expect(dinner.getByText('Treat meal')).toBeTruthy();
    expect(dinner.queryByText(/protein/)).toBeNull();
    expect(screen.getByText('Plus 550 kcal kept free for your treat meal')).toBeTruthy();
  });

  it('opens on today when today is in the plan', async () => {
    const plan = planBody();
    plan.days[3]!.date = indiaToday();
    setApi({ current: () => jsonResponse(200, plan) });
    await renderPlan();
    expect(await screen.findByText('Besan chilla 4')).toBeTruthy();
  });

  it('Approve plan calls the API, gives a success haptic and shows Approved', async () => {
    const approved = planBody({ status: 'approved', approvedAt: '2026-12-07T06:00:00.000Z' });
    const api = setApi({ current: () => jsonResponse(200, planBody()), approve: () => {
      api.answers.current = () => jsonResponse(200, approved);
      return jsonResponse(200, approved);
    } });
    await renderPlan();
    await pressApprove();

    expect(await screen.findByText('Approved')).toBeTruthy();
    expect(screen.queryByText('Approve plan')).toBeNull();
    expect(api.calls()).toContain(`POST /plans/${PLAN_ID}/approve`);
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('success');
  });

  it('Approve plan tells the Grocery tab to load its list again', async () => {
    const approved = planBody({ status: 'approved', approvedAt: '2026-12-07T06:00:00.000Z' });
    const api = setApi({ current: () => jsonResponse(200, planBody()), approve: () => {
      api.answers.current = () => jsonResponse(200, approved);
      return jsonResponse(200, approved);
    } });
    const invalidate = jest.spyOn(QueryClient.prototype, 'invalidateQueries');
    await renderPlan();
    await pressApprove();
    await screen.findByText('Approved');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['grocery'] });
    invalidate.mockRestore();
  });

  it('still shows the plan when the targets cannot be loaded', async () => {
    setApi({ current: () => jsonResponse(200, planBody()), targets: apiError(400, 'TARGETS_NOT_COMPUTED') });
    await renderPlan();
    expect(await screen.findByTestId('targets-error')).toBeTruthy();
    expect(screen.getByText('Besan chilla 1')).toBeTruthy();
  });
});

describe('Plan: approved', () => {
  it('"See grocery list" is the next step and opens the Grocery tab', async () => {
    setApi({ current: () => jsonResponse(200, planBody({ status: 'approved', approvedAt: '2026-12-07T06:00:00.000Z' })) });
    await renderPlan();

    await fireEvent.press(await screen.findByText('See grocery list'));
    expect(mockNavigate).toHaveBeenCalledWith('/grocery');
  });

  it('a draft has no grocery button', async () => {
    setApi({ current: () => jsonResponse(200, planBody()) });
    await renderPlan();

    expect(await screen.findByText('Review and approve')).toBeTruthy();
    expect(screen.queryByTestId('plan-grocery')).toBeNull();
  });

  it('shows the badge and no Approve button', async () => {
    setApi({ current: () => jsonResponse(200, planBody({ status: 'approved', approvedAt: '2026-12-07T06:00:00.000Z' })) });
    await renderPlan();
    expect(await screen.findByText('Approved')).toBeTruthy();
    expect(screen.queryByText('Approve plan')).toBeNull();
    expect(screen.queryByText('Review and approve')).toBeNull();
    expect(screen.queryByText('Draft')).toBeNull();
  });
});

describe('Plan: other screens', () => {
  it('out of scope on load: opens the doctor message and shows no plan', async () => {
    setApi({ current: apiError(403, 'NOT_ELIGIBLE') });
    await renderPlan();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/about-you/doctor'));
    expect(screen.queryByText('Build my week')).toBeNull();
  });

  it.each([
    [403, 'NOT_ELIGIBLE', '/about-you/doctor'],
    [400, 'HEALTH_CHECK_REQUIRED', '/home'],
    [400, 'ABOUT_YOU_INCOMPLETE', '/home'],
  ])('build answers %s %s: opens %s', async (status, code, target) => {
    setApi({ current: noPlan, build: apiError(status, code) });
    await renderPlan();
    await pressBuild();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(target));
  });
});

describe('Plan: 409 errors', () => {
  it('PLAN_OUTDATED on approve: explains it, and "Build a new plan" replaces the draft', async () => {
    const fresh = planBody({ weekStart: '2026-12-08' });
    fresh.days[0]!.meals[0]!.name = 'Fresh poha';
    setApi({ current: () => jsonResponse(200, planBody()), approve: apiError(409, 'PLAN_OUTDATED'), build: () => jsonResponse(201, fresh) });
    await renderPlan();
    await pressApprove();

    expect(await screen.findByText('Your plan is out of date')).toBeTruthy();
    expect(screen.queryByText('Approve plan')).toBeNull();
    await fireEvent.press(screen.getByText('Build a new plan'));

    expect(await screen.findByText('Fresh poha')).toBeTruthy();
    expect(screen.queryByTestId('plan-notice')).toBeNull();
    expect(screen.getByText('Approve plan')).toBeTruthy();
  });

  it('PLAN_EXPIRED on approve offers a new plan', async () => {
    setApi({ current: () => jsonResponse(200, planBody()), approve: apiError(409, 'PLAN_EXPIRED') });
    await renderPlan();
    await pressApprove();
    expect(await screen.findByText('This plan is over')).toBeTruthy();
    expect(screen.getByText('Build a new plan')).toBeTruthy();
  });

  it('PLAN_CHANGED on approve: Reload loads the plan again and clears the message', async () => {
    setApi({ current: () => jsonResponse(200, planBody()), approve: apiError(409, 'PLAN_CHANGED') });
    await renderPlan();
    await pressApprove();
    expect(await screen.findByText('Your plan was just changed')).toBeTruthy();

    await fireEvent.press(screen.getByText('Reload'));
    expect(await screen.findByText('Approve plan')).toBeTruthy();
    expect(screen.queryByTestId('plan-notice')).toBeNull();
  });

  it('PLAN_ALREADY_APPROVED on build: Reload shows the approved plan', async () => {
    const api = setApi({ current: noPlan, build: apiError(409, 'PLAN_ALREADY_APPROVED') });
    await renderPlan();
    await pressBuild();
    expect(await screen.findByText('You already have an approved plan')).toBeTruthy();

    api.answers.current = () => jsonResponse(200, planBody({ status: 'approved' }));
    await fireEvent.press(screen.getByText('Reload'));
    expect(await screen.findByText('Approved')).toBeTruthy();
  });

  it('NO_SAFE_PLAN on build: a kind message, and no broken plan', async () => {
    setApi({ current: noPlan, build: apiError(409, 'NO_SAFE_PLAN') });
    await renderPlan();
    await pressBuild();
    expect(await screen.findByText('We need a little more to plan safely')).toBeTruthy();
    expect(screen.getByText(/we never relax an allergy rule/)).toBeTruthy();
    expect(screen.queryByTestId('meal-lunch')).toBeNull();
  });

  it('NO_RECIPES on build says why, and can be tried again', async () => {
    setApi({ current: noPlan, build: apiError(409, 'NO_RECIPES') });
    await renderPlan();
    await pressBuild();
    expect(await screen.findByText('No meals fit your choices yet')).toBeTruthy();
    expect(screen.getByText('Try again')).toBeTruthy();
  });
});

describe('Plan: offline and server faults', () => {
  it('offline on load: Try again loads the plan', async () => {
    const api = setApi({ current: offline });
    await renderPlan();
    expect(await screen.findByText("Can't reach Eat2Goal")).toBeTruthy();

    api.answers.current = () => jsonResponse(200, planBody());
    await fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByText('Besan chilla 1')).toBeTruthy();
  });

  it('offline on approve: the plan stays and Approve can be tapped again', async () => {
    setApi({ current: () => jsonResponse(200, planBody()), approve: offline });
    await renderPlan();
    await pressApprove();
    expect(await screen.findByText("Can't reach Eat2Goal")).toBeTruthy();
    expect(screen.getByText('Besan chilla 1')).toBeTruthy();
    expect(screen.getByText('Approve plan')).toBeTruthy();
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();
  });

  it('a server fault on build shows our own text, not the server message', async () => {
    setApi({ current: noPlan, build: apiError(500, 'INTERNAL') });
    await renderPlan();
    await pressBuild();
    expect(await screen.findByText("We couldn't build your plan")).toBeTruthy();
    expect(screen.queryByText(/API text/)).toBeNull();
  });
});

describe('plan dates', () => {
  it('uses the day in India', () => {
    expect(indiaToday(Date.parse('2026-12-07T18:29:00.000Z'))).toBe('2026-12-07');
    expect(indiaToday(Date.parse('2026-12-07T18:31:00.000Z'))).toBe('2026-12-08');
  });
  it('names both months when the week crosses a month', () => {
    const { days } = planBody();
    days[0]!.date = '2026-12-28';
    days[6]!.date = '2027-01-03';
    expect(weekLabel(days)).toBe('28 Dec to 3 Jan');
  });
});
