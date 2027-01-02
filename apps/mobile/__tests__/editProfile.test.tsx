import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { CurrentPlanResponse } from '@eat2goal/shared';
import EditAboutScreen from '../app/(app)/edit/about';
import EditActivityScreen from '../app/(app)/edit/activity';
import EditFoodScreen from '../app/(app)/edit/food';
import EditGoalScreen from '../app/(app)/edit/goal';
import EditHealthScreen from '../app/(app)/edit/health';
import EditPeopleScreen from '../app/(app)/edit/people';
import LowWeightScreen from '../app/(app)/low-weight';
import PlanScreen from '../app/(app)/(tabs)/plan';
import ProfileScreen from '../app/(app)/(tabs)/profile';
import WeightScreen from '../app/(app)/weight';
import { chartPoints } from '../src/components/profile/WeightChart';
import { ApiError } from '../src/lib/api';
import { describePlanError, redirectForPlanError } from '../src/lib/planService';
import { syncPendingGoals } from '../src/lib/goalsService';
import { useAuthStore } from '../src/stores/authStore';
import { useGoalStore } from '../src/stores/goalStore';
import { errorBody, jsonResponse, profileBody, testUser } from '../test-utils/helpers';
import { planBody, targetsBody } from '../test-utils/planBody';

// Edit profile and the weight log. Fake API, a mock user and made-up numbers only.

const mockReplace = jest.fn();
const mockNavigate = jest.fn();
const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
  useRouter: () => ({ replace: mockReplace, navigate: mockNavigate, push: mockPush, canGoBack: () => true, back: mockBack }),
}));

const CURD = { id: '65a1f0c2e4b0a1b2c3d4e501', name: 'Curd' };
const BHINDI = { id: '65a1f0c2e4b0a1b2c3d4e502', name: 'Bhindi' };
const BUILT_WITH = { calories: 2050, protein: 90, fat: 57, carbs: 294, weeklyBudgetInr: 3000 };

type Answer = (body: Record<string, unknown>) => unknown;
let profile: Record<string, unknown>;
let plan: CurrentPlanResponse | null | 'down';
let weights: { date: string; weightKg: number }[];
/** Answers for one call, instead of saving it. */
let answers: Record<string, Answer>;
let change: { before: number; after: number } | null;
let requests: { call: string; body: Record<string, unknown> }[];
const originalFetch = globalThis.fetch;

beforeEach(() => {
  jest.clearAllMocks();
  useAuthStore.setState({ status: 'signedIn', accessToken: 'access-1', user: testUser });
  profile = profileBody({ mainGoal: 'eat_healthy', addOns: ['home_style'], dislikes: ['old note'], avoidFoodIds: [], weightLossPaused: false });
  plan = planBody({ builtWith: BUILT_WITH });
  weights = [{ date: '2026-12-01', weightKg: 70 }];
  answers = {};
  change = null;
  requests = [];
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit) => {
    const call = `${init.method} ${url.split('/api/v1')[1]}`;
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    requests.push({ call, body });
    if (answers[call]) return answers[call]!(body);
    if (call.startsWith('PUT /profile/')) {
      Object.assign(profile, body);
      return jsonResponse(200, { ...profile, calorieChange: change });
    }
    switch (call) {
      case 'GET /profile':
        return jsonResponse(200, profile);
      case 'GET /profile/targets':
        return jsonResponse(200, targetsBody);
      case 'GET /profile/weights':
        return jsonResponse(200, { weights });
      case 'POST /profile/weights':
        weights = [...weights, { date: '2026-12-07', weightKg: body.weightKg as number }];
        Object.assign(profile, body);
        return jsonResponse(200, { ...profile, weights, calorieChange: change });
      case 'GET /plans/current':
        if (plan === 'down') throw new Error('offline');
        return plan ? jsonResponse(200, plan) : jsonResponse(404, errorBody('NO_PLAN', 'No plan'));
      case 'GET /foods?search=bhin':
        return jsonResponse(200, { foods: [BHINDI] });
      case `GET /foods?ids=${CURD.id}`:
        return jsonResponse(200, { foods: [CURD] });
      default:
        return jsonResponse(404, errorBody('FEATURE_DISABLED', 'Off'));
    }
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  client.clear();
});

let client = new QueryClient();
async function open(Screen: () => React.JSX.Element) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  await render(
    <QueryClientProvider client={client}>
      <Screen />
    </QueryClientProvider>,
  );
}
const press = async (id: string) => fireEvent.press(await screen.findByTestId(id));
const type = async (id: string, words: string) => fireEvent.changeText(await screen.findByTestId(id), words);
const sent = (call: string) => requests.filter((r) => r.call === call).map((r) => r.body);

describe('Each edit', () => {
  it('name only: saved, and back without a sheet or a new plan', async () => {
    await open(EditAboutScreen);
    await type('name-input', ' Asha ');
    await press('edit-save');
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(sent('PUT /profile/body')).toEqual([{ name: 'Asha', sex: 'male', age: 27, heightCm: 172, weightKg: 70 }]);
    expect(screen.queryByTestId('saved-sheet')).toBeNull();
  });

  it('weight in About me: shows old and new calories and offers a new plan', async () => {
    change = { before: 2050, after: 2150 };
    await open(EditAboutScreen);
    await type('weight-input', '74,5');
    await press('edit-save');
    expect(await screen.findByTestId('calorie-change')).toBeTruthy();
    expect(screen.getByText('2,050')).toBeTruthy();
    expect(screen.getByText('2,150 kcal')).toBeTruthy();
    expect(sent('PUT /profile/body')[0]).toMatchObject({ weightKg: 74.5 });
    await press('saved-new-plan');
    expect(await screen.findByTestId('remake-sheet')).toBeTruthy();
  });

  it('a new gender opens the health check again', async () => {
    answers['PUT /profile/body'] = (body) => jsonResponse(200, { ...profile, ...body, healthEligible: undefined });
    await open(EditAboutScreen);
    await press('sex-female');
    await press('edit-save');
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/edit/health'));
  });

  it('a wrong weight is not sent', async () => {
    await open(EditAboutScreen);
    await type('weight-input', '7');
    await press('edit-save');
    expect(await screen.findByText(/Enter a weight from 20 to 300 kg/)).toBeTruthy();
    expect(sent('PUT /profile/body')).toEqual([]);
  });

  it('activity', async () => {
    await open(EditActivityScreen);
    await press('days-5');
    await press('edit-save');
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(sent('PUT /profile/activity')).toEqual([{ activityLevel: 'active', workoutDaysPerWeek: 5 }]);
  });

  it('goal: always offers a new plan', async () => {
    await open(EditGoalScreen);
    await press('goal-build_muscle');
    await press('edit-save');
    expect(await screen.findByTestId('saved-new-plan')).toBeTruthy();
    expect(sent('PUT /profile/goals')).toEqual([{ mainGoal: 'build_muscle', addOns: ['home_style'] }]);
  });

  it('a goal the server refuses keeps the pick and says why', async () => {
    answers['PUT /profile/goals'] = () => jsonResponse(409, errorBody('GOAL_NOT_SAFE', 'Your weight is on the low side.'));
    await open(EditGoalScreen);
    await press('goal-lose');
    await press('edit-save');
    expect(await screen.findByText('Not saved. Your weight is on the low side. What you entered is still here.')).toBeTruthy();
    expect(screen.getByTestId('goal-lose').props.accessibilityState).toMatchObject({ selected: true });
  });

  it('people, budget and treats', async () => {
    await open(EditPeopleScreen);
    await press('people-plus');
    await press('treat-0');
    await press('edit-save');
    expect(await screen.findByTestId('saved-new-plan')).toBeTruthy();
    expect(sent('PUT /profile/budget')).toEqual([{ householdSize: 3, weeklyBudgetInr: 3000, treatMealsPerWeek: 0 }]);
  });

  it('without a plan there is no offer', async () => {
    plan = null;
    await open(EditPeopleScreen);
    await press('people-plus');
    await press('edit-save');
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
  });
});

describe('Food, allergies and foods to avoid', () => {
  it('sends the saved region and notes back, and finds foods by search', async () => {
    profile.avoidFoodIds = [CURD.id];
    await open(EditFoodScreen);
    await screen.findByTestId(`avoid-${CURD.id}`);
    await type('avoid-search', 'bhin');
    await press(`add-avoid-${BHINDI.id}`);
    await press(`avoid-${CURD.id}`);
    await press('edit-save');
    await screen.findByTestId('saved-new-plan');
    expect(sent('PUT /profile/food-habits')).toEqual([
      { dietType: 'veg', foodStyle: 'home', allergens: [], region: 'pan_indian', dislikes: ['old note'], avoidFoodIds: [BHINDI.id] },
    ]);
  });

  it('a list that did not load is left alone', async () => {
    profile.avoidFoodIds = [CURD.id];
    answers[`GET /foods?ids=${CURD.id}`] = () => jsonResponse(500, errorBody('SERVER_ERROR', 'No'));
    await open(EditFoodScreen);
    // It is asked twice, with a wait, before the note.
    await screen.findByTestId('avoid-retry', {}, { timeout: 5000 });
    await press('diet-vegan');
    await press('edit-save');
    await screen.findByTestId('saved-sheet');
    expect(sent('PUT /profile/food-habits')[0]).not.toHaveProperty('avoidFoodIds');
  });

  describe('Foods I want', () => {
    const OATS = { id: '65a1f0c2e4b0a1b2c3d4e503', name: 'Oats' };
    /** The server: oats are not for a gluten allergy, and we have no walnut dish. */
    const wanted: Answer = (body) => {
      const foods = [OATS, { ...BHINDI, blocked: 'no_dish' }].map((f) => ({ blocked: f.id === OATS.id && (body.allergens as string[]).includes('gluten') ? 'allergen' : null, ...f }));
      return jsonResponse(200, { foods: body.ids ? foods.filter((f) => (body.ids as string[]).includes(f.id)) : foods });
    };
    beforeEach(() => void (answers['POST /foods/wanted'] = wanted));

    it('adds a food, and shows why another one cannot be picked', async () => {
      await open(EditFoodScreen);
      await type('want-search', 'oat');
      await screen.findByTestId(`add-want-${BHINDI.id}`);
      expect(screen.getByText('We have no dish with this for you yet')).toBeTruthy();
      await press(`add-want-${BHINDI.id}`);
      expect(screen.queryByTestId(`want-${BHINDI.id}`)).toBeNull();
      await press(`add-want-${OATS.id}`);
      await screen.findByTestId(`want-${OATS.id}`);
      await press('edit-save');
      await screen.findByTestId('saved-new-plan');
      expect(sent('PUT /profile/food-habits')[0]).toMatchObject({ wantFoodIds: [OATS.id] });
    });

    it('a new allergy takes a picked food off the list when the user saves, and says so first', async () => {
      profile.wantFoodIds = [OATS.id];
      await open(EditFoodScreen);
      await screen.findByTestId(`want-${OATS.id}`);
      await press('allergen-gluten');
      expect((await screen.findByTestId(`want-blocked-${OATS.id}`)).props.children).toBe('Oats: not safe for your allergies. Saving takes it off this list.');
      await press('edit-save');
      await screen.findByTestId('saved-sheet');
      expect(sent('PUT /profile/food-habits')[0]).toMatchObject({ allergens: ['gluten'], wantFoodIds: [] });
    });

    it('a list that did not load is left alone', async () => {
      profile.wantFoodIds = [OATS.id];
      answers['POST /foods/wanted'] = () => jsonResponse(500, errorBody('SERVER_ERROR', 'No'));
      await open(EditFoodScreen);
      await screen.findByTestId('want-retry', {}, { timeout: 5000 });
      await press('diet-vegan');
      await press('edit-save');
      await screen.findByTestId('saved-sheet');
      expect(sent('PUT /profile/food-habits')[0]).not.toHaveProperty('wantFoodIds');
    });
  });

  it('a new allergy names the unsafe dishes at once', async () => {
    const marked = planBody({ status: 'approved', builtWith: BUILT_WITH });
    marked.days.forEach((day, i) => (day.date = `2099-01-0${i + 1}`));
    marked.days[2]!.meals[1]!.allergyAlert = ['milk'];
    plan = marked;
    await open(EditFoodScreen);
    await press('allergen-milk');
    await press('edit-save');
    expect(await screen.findByText('Your plan has dishes that are not safe for you')).toBeTruthy();
    expect(screen.getByText('3 Jan: Rajma 3 (allergy)')).toBeTruthy();
  });

  it('saved, but the plan could not be checked: says so and tries again', async () => {
    plan = 'down';
    await open(EditFoodScreen);
    await press('allergen-milk');
    await press('edit-save');
    expect(await screen.findByText('We could not check your plan')).toBeTruthy();
    expect(screen.queryByTestId('save-error')).toBeNull();
    plan = planBody({ builtWith: BUILT_WITH });
    await press('saved-check');
    expect(await screen.findByTestId('saved-new-plan')).toBeTruthy();
    expect(screen.queryByText('We could not check your plan')).toBeNull();
  });
});

describe('Rule 1: a low weight with the goal "Lose weight"', () => {
  const low = () => Object.assign(profile, { mainGoal: 'lose', weightLossPaused: true });

  it('explains it, offers no weight-loss plan, and only the user changes the goal', async () => {
    low();
    change = { before: 1700, after: 1600 };
    await open(WeightScreen);
    await type('weight-input', '69');
    await press('weight-save');
    expect(await screen.findByTestId('low-weight-card')).toBeTruthy();
    expect(screen.queryByTestId('saved-new-plan')).toBeNull();
    expect(sent('PUT /profile/goals')).toEqual([]);

    change = { before: 1600, after: 2100 };
    profile.weightLossPaused = false;
    await press('low-weight-healthy');
    expect(await screen.findByText('2,100 kcal')).toBeTruthy();
    expect(screen.getByText('1,700')).toBeTruthy();
    expect(sent('PUT /profile/goals')).toEqual([{ mainGoal: 'eat_healthy', addOns: ['home_style'] }]);
    expect(screen.getByTestId('saved-new-plan')).toBeTruthy();
  });

  it('opens the doctor message', async () => {
    low();
    await open(PlanScreen);
    await press('low-weight-doctor');
    expect(mockPush).toHaveBeenCalledWith('/low-weight');
    await open(LowWeightScreen);
    expect(screen.getByText(/talk to a doctor or a registered dietitian/)).toBeTruthy();
    await press('low-weight-goal');
    expect(mockReplace).toHaveBeenCalledWith('/edit/goal');
  });

  it('without a plan: the refused build shows the same card', async () => {
    plan = null;
    answers['POST /plans'] = () => jsonResponse(409, errorBody('WEIGHT_LOSS_PAUSED', 'Paused'));
    await open(PlanScreen);
    await press('plan-build');
    await press('home-skip');
    expect(await screen.findByTestId('low-weight-card')).toBeTruthy();
  });

  it('a waiting goal that is not safe never blocks the start of the app', async () => {
    answers['PUT /profile/goals'] = () => jsonResponse(409, errorBody('GOAL_NOT_SAFE', 'Low'));
    useGoalStore.setState({ mainGoal: 'lose', addOns: [] });
    await expect(syncPendingGoals()).resolves.toBe(false);
    expect(useGoalStore.getState().mainGoal).toBeNull();
  });
});

describe('Rule 2: "Yes" in the health check', () => {
  it('takes the plan off the phone and opens the doctor screen', async () => {
    answers['POST /profile/health-check'] = () => jsonResponse(200, { eligible: false, doctorMessage: true });
    await open(EditHealthScreen);
    client.setQueryData(['plan', 'u1'], planBody());
    client.setQueryData(['grocery', 'u1', 'x'], { any: true });
    client.setQueryData(['recipe', 'u1', 'x'], { any: true });
    await screen.findByTestId('condition-eating_disorder');
    await press('health-yes');
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/about-you/doctor'));
    expect(client.getQueryData(['plan', 'u1'])).toBeUndefined();
    expect(client.getQueryData(['grocery', 'u1', 'x'])).toBeUndefined();
    expect(client.getQueryData(['recipe', 'u1', 'x'])).toBeUndefined();
  });

  it('"No" goes back to Profile', async () => {
    answers['POST /profile/health-check'] = () => jsonResponse(200, { eligible: true, doctorMessage: false });
    await open(EditHealthScreen);
    await screen.findByTestId('condition-eating_disorder');
    await press('health-no');
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(mockPush).not.toHaveBeenCalled();
  });
});

describe('Rule 3: small changes do not nag', () => {
  it.each([
    [49, false],
    [50, true],
    [-50, true],
  ])('%i kcal away from the plan: offer is %s, and the new calories are always shown', async (by, offered) => {
    change = { before: 2050, after: 2050 + by };
    await open(WeightScreen);
    await type('weight-input', '70.6');
    await press('weight-save');
    expect(await screen.findByTestId('calorie-change')).toBeTruthy();
    expect(screen.queryByTestId('saved-new-plan') !== null).toBe(offered);
  });

  it('many small changes add up: the plan is what counts', async () => {
    change = { before: 2090, after: 2110 };
    await open(WeightScreen);
    await type('weight-input', '70.6');
    await press('weight-save');
    expect(await screen.findByTestId('saved-new-plan')).toBeTruthy();
  });
});

describe('Rule 4: a failed save', () => {
  it.each([
    ['offline', () => Promise.reject(new Error('offline'))],
    ['server error', () => jsonResponse(500, errorBody('SERVER_ERROR', 'Boom'))],
  ])('%s: keeps what was typed, says not saved, and works again', async (_name, fail) => {
    answers['PUT /profile/body'] = fail;
    await open(EditAboutScreen);
    await type('name-input', 'Asha');
    await type('weight-input', '71.5');
    await press('edit-save');
    expect(await screen.findByText(/^Not saved\..*What you entered is still here\.$/)).toBeTruthy();
    expect(screen.getByTestId('name-input').props.value).toBe('Asha');
    expect(screen.getByTestId('weight-input').props.value).toBe('71.5');
    expect(mockBack).not.toHaveBeenCalled();

    delete answers['PUT /profile/body'];
    await press('edit-save');
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(profile).toMatchObject({ name: 'Asha', weightKg: 71.5 });
  });

  it('the weight log keeps the number too', async () => {
    answers['POST /profile/weights'] = () => jsonResponse(500, errorBody('SERVER_ERROR', 'Boom'));
    await open(WeightScreen);
    await type('weight-input', '70.4');
    await press('weight-save');
    expect(await screen.findByTestId('save-error')).toBeTruthy();
    expect(screen.getByTestId('weight-input').props.value).toBe('70.4');
  });
});

describe('Weight log', () => {
  it('saves, clears the field and shows the line and the list', async () => {
    await open(WeightScreen);
    expect(await screen.findByText(/once a week/)).toBeTruthy();
    await type('weight-input', '69.5');
    await press('weight-save');
    expect(await screen.findByTestId('weight-saved')).toBeTruthy();
    expect(screen.getByTestId('weight-input').props.value).toBe('');
    expect(screen.getByTestId('weight-chart').props.accessibilityLabel).toBe('Your weight: 70 kg on 1 Dec, 69.5 kg on 7 Dec');
    expect(sent('POST /profile/weights')).toEqual([{ weightKg: 69.5 }]);
  });

  it('asks once about a change of more than 2 kg', async () => {
    await open(WeightScreen);
    await screen.findByTestId('weight-list');
    await type('weight-input', '80');
    await press('weight-save');
    expect(await screen.findByText('Your last weight was 70 kg. Now you typed 80 kg.')).toBeTruthy();
    await press('weight-change');
    expect(sent('POST /profile/weights')).toEqual([]);
    await press('weight-save');
    await press('weight-yes');
    await waitFor(() => expect(sent('POST /profile/weights')).toEqual([{ weightKg: 80 }]));
  });

  it('chart: days keep their distance and small changes stay small', () => {
    const at = (day: string, weightKg: number) => ({ date: `2026-12-${day}`, weightKg });
    const points = chartPoints([at('01', 70), at('02', 70.5), at('11', 70)], 320);
    expect(points.map((p) => Math.round(p.x))).toEqual([10, 40, 310]);
    expect(points[0]!.y - points[1]!.y).toBeCloseTo(12.5);
  });
});

describe('saved answers that cannot be opened', () => {
  const unreadable = () => jsonResponse(500, errorBody('PROFILE_UNREADABLE', "We can't open your saved answers right now. Nothing was changed. Please try again."));

  it('the Profile tab says so with Try again, and never looks like an empty profile', async () => {
    answers['GET /profile'] = unreadable;
    await open(ProfileScreen);
    expect(await screen.findByTestId('profile-error', {}, { timeout: 5000 })).toHaveTextContent(/could not load your answers\. Nothing was changed/);
    expect(screen.queryByText('Add your weight')).toBeNull();
    delete answers['GET /profile'];
    await press('profile-retry');
    expect(await screen.findByText('Last: 70 kg')).toBeTruthy();
    expect(screen.queryByTestId('profile-error')).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('the allergies screen shows Try again, not a form without allergies', async () => {
    answers['GET /profile'] = unreadable;
    await open(EditFoodScreen);
    expect(await screen.findByText("We couldn't load your answers", {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.queryByTestId('edit-save')).toBeNull();
    delete answers['GET /profile'];
    await press('edit-retry');
    expect(await screen.findByTestId('edit-save')).toBeTruthy();
  });

  it('a plan that cannot be made or loaded says it clearly, and the user stays there', () => {
    const err = new ApiError(500, 'PROFILE_UNREADABLE', 'x');
    for (const action of ['load', 'build', 'approve', 'swap'] as const) {
      expect(redirectForPlanError(err, action)).toBeNull();
      expect(describePlanError(err, action)).toMatchObject({ title: "We can't open your answers", message: expect.stringMatching(/Nothing was changed\. Please try again/), fix: 'retry' });
    }
  });
});

describe('Profile tab', () => {
  it('has a row for every answer, and a new region offers a new plan', async () => {
    profile.name = 'Asha';
    await open(ProfileScreen);
    expect(await screen.findByTestId('profile-name')).toHaveTextContent('Asha');
    for (const [id, href] of [['weight', '/weight'], ['about', '/edit/about'], ['goal', '/edit/goal'], ['activity', '/edit/activity'], ['food', '/edit/food'], ['people', '/edit/people'], ['health', '/edit/health']]) {
      await press(`open-${id}`);
      expect(mockPush).toHaveBeenLastCalledWith(href);
    }
    await fireEvent.press(await screen.findByText('South Indian'));
    await press('region-new-plan');
    expect(await screen.findByTestId('remake-sheet')).toBeTruthy();
  });
});

