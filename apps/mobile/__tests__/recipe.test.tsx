import { Linking } from 'react-native';
import { fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import type { PlanResponse, RecipeDetailResponse } from '@eat2goal/shared';
import * as RootLayout from '../app/_layout';
import * as IndexRoute from '../app/index';
import * as AppLayout from '../app/(app)/_layout';
import * as HomeRoute from '../app/(app)/home';
import * as AboutYouLayout from '../app/(app)/about-you/_layout';
import * as DoctorRoute from '../app/(app)/about-you/doctor';
import * as TabsLayout from '../app/(app)/(tabs)/_layout';
import * as PlanRoute from '../app/(app)/(tabs)/plan';
import * as GroceryRoute from '../app/(app)/(tabs)/grocery';
import * as ProfileRoute from '../app/(app)/(tabs)/profile';
import * as RecipeRoute from '../app/(app)/recipe/[id]';
import * as PlanReviewRoute from '../app/(app)/plan-review';
import * as TargetsRoute from '../app/(app)/targets';
import { cookTimeText, ingredientAmount } from '../src/lib/recipeService';
import { useAuthStore } from '../src/stores/authStore';
import { errorBody, jsonResponse, profileBody, testUser } from '../test-utils/helpers';
import { changedBody } from '../test-utils/changeBody';
import { PLAN_ID, planBody, targetsBody } from '../test-utils/planBody';

// The real layouts and router run here. Only the startup check, fonts and splash are replaced.
jest.mock('../src/lib/authService', () => ({
  ...jest.requireActual('../src/lib/authService'),
  bootstrapSession: jest.fn(async () => undefined),
}));
jest.mock('@expo-google-fonts/plus-jakarta-sans', () => ({ useFonts: () => [true, null] }));
jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(async () => undefined),
  hideAsync: jest.fn(async () => undefined),
}));

const routes = {
  _layout: RootLayout,
  index: IndexRoute,
  '(app)/_layout': AppLayout,
  '(app)/home': HomeRoute,
  '(app)/about-you/_layout': AboutYouLayout,
  '(app)/about-you/doctor': DoctorRoute,
  '(app)/(tabs)/_layout': TabsLayout,
  '(app)/(tabs)/plan': PlanRoute,
  '(app)/(tabs)/grocery': GroceryRoute,
  '(app)/(tabs)/profile': ProfileRoute,
  '(app)/recipe/[id]': RecipeRoute,
  '(app)/targets': TargetsRoute,
  '(app)/plan-review': PlanReviewRoute,
};

const RAJMA = '64b7f1f77bcf86cd79943901';
const ONION = '64b7f1f77bcf86cd79943902';
const SALT = '64b7f1f77bcf86cd79943903';
const RICE = '64b7f1f77bcf86cd79943904';

/** The draft plan, with Monday's lunch (Rajma 1) at 1.5 servings of the RAJMA recipe. */
function lunchPlan(name = 'Rajma 1', recipeId = RAJMA): PlanResponse {
  const plan = planBody();
  plan.days[0]!.meals = plan.days[0]!.meals.map((m) =>
    m.slot === 'lunch' ? { ...m, name, recipeId, portion: 1.5, homeMeasure: '1½ katori rajma, 1 plate rice', kcal: 610, protein: 24, carbs: 92, fat: 12 } : m,
  );
  return plan;
}

const rajma: RecipeDetailResponse = {
  id: RAJMA,
  name: 'Rajma Chawal',
  cookMinutes: 40,
  steps: ['Soak the rajma overnight.', 'Pressure cook with onion and tomato.', 'Serve with rice.'],
  ingredients: [
    { foodId: RAJMA, name: 'Rajma', rawGrams: 53 },
    { foodId: RICE, name: 'Rice', rawGrams: 800 },
    { foodId: ONION, name: 'Onion', rawGrams: 20 },
    { foodId: SALT, name: 'Salt', rawGrams: 1.5 },
  ],
  allergens: ['milk'],
  mayContain: ['gluten', 'mustard'],
  nutrition: { kcal: 407, protein: 16, carbs: 61, fat: 8, fibre: 9 },
};

type Answer = () => unknown;
const ok = (body: unknown): Answer => () => jsonResponse(200, body);
const apiError = (status: number, code: string): Answer => () => jsonResponse(status, errorBody(code, `API text for ${code}`));
const offline: Answer = () => {
  throw new TypeError('Network request failed');
};

const originalFetch = globalThis.fetch;
function setApi(answers: { current?: Answer; recipe?: Answer; targets?: Answer; swap?: Answer } = {}) {
  const fetchMock = jest.fn(async (url: string, init: RequestInit = {}) => {
    const call = `${init.method ?? 'GET'} ${String(url).split('/api/v1')[1]}`;
    if (call === 'GET /plans/current') return (answers.current ?? ok(lunchPlan()))();
    if (call.startsWith('GET /recipes/')) return (answers.recipe ?? ok(rajma))();
    if (call === 'GET /profile/targets') return (answers.targets ?? ok(targetsBody))();
    if (call === `POST /plans/${PLAN_ID}/swap` && answers.swap) return answers.swap();
    if (call === 'GET /profile') return jsonResponse(200, profileBody());
    throw new Error(`Unexpected call: ${call}`);
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return { answers, calls: () => fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url).split('/api/v1')[1]}`) };
}

async function openLunchRecipe() {
  await renderRouter(routes, { initialUrl: '/plan' });
  await fireEvent.press(await screen.findByTestId('open-lunch'));
  await waitFor(() => expect(screen).toHavePathname(`/recipe/${RAJMA}`));
}

beforeEach(() => {
  // A different user each time: the root layout keeps one query cache for the whole file.
  useAuthStore.getState().setSession('access-1', { ...testUser, id: `user-${Math.random()}` });
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('Recipe: a home recipe with sides', () => {
  const pithla: RecipeDetailResponse = {
    ...rajma,
    name: 'Pithla (Besan curry)',
    cookMinutes: null,
    steps: [],
    parts: [
      { name: 'Pithla (Besan curry)', ingredients: [{ foodId: RAJMA, name: 'Besan', rawGrams: 25 }] },
      { name: 'Jowar bhakri', pieces: 2, ingredients: [{ foodId: RICE, name: 'Jowar Flour', rawGrams: 60 }] },
      { name: 'Dal', ownAmount: true, ingredients: [{ foodId: ONION, name: 'Toor Dal', rawGrams: 30 }, { foodId: SALT, name: 'Sunflower Oil', rawGrams: 3 }] },
    ],
    optionalItems: ['Coriander', 'Coconut'],
    source: { name: 'Mock kitchen', url: 'https://example.com/pithla' },
    plainOil: true,
  };
  function planWithSides() {
    const plan = lunchPlan('Pithla with 3 jowar bhakri and dal');
    plan.days[0]!.meals = plan.days[0]!.meals.map((m) => (m.slot === 'lunch' ? { ...m, sides: ['bhakri', 'dal'] } : m));
    return plan;
  }

  it('lists each part, the optional items and the source, and asks the API for the same sides', async () => {
    const api = setApi({ current: ok(planWithSides()), recipe: ok(pithla) });
    await openLunchRecipe();
    expect(await screen.findByText('Pithla with 3 jowar bhakri and dal')).toBeTruthy();
    expect(api.calls()).toContain(`GET /recipes/${RAJMA}?sides=bhakri%2Cdal`);

    const [dish, bhakri, dal] = [0, 1, 2].map((n) => within(screen.getByTestId(`part-${n}`)));
    expect(dish!.getByText('38 g raw')).toBeTruthy(); // 25 g x 1.5
    expect(bhakri!.getByText('3 Jowar bhakri')).toBeTruthy(); // 2 x 1.5
    expect(bhakri!.getByText('90 g raw')).toBeTruthy();
    expect(dal!.getByText('45 g raw')).toBeTruthy();
    expect(dal!.getByText('This amount is our own. It is not from a recipe source.')).toBeTruthy();
    expect(dish!.queryByText(/our own/)).toBeNull();
    expect(screen.getByTestId('recipe-optional')).toHaveTextContent('Optional: Coriander, Coconut. Not in the numbers or the grocery list.');
    expect(screen.getByTestId('recipe-plain-oil')).toBeTruthy();
    expect(screen.getByTestId('recipe-no-steps')).toHaveTextContent(/on the page of the source/);
    await fireEvent.press(screen.getByTestId('people-2'));
    expect(within(screen.getByTestId('part-1')).getByText('6 Jowar bhakri')).toBeTruthy();
  });

  it('opens the source in the browser, and says so when that fails', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    setApi({ current: ok(planWithSides()), recipe: ok(pithla) });
    await openLunchRecipe();
    await fireEvent.press(await screen.findByTestId('recipe-source'));
    expect(open).toHaveBeenCalledWith('https://example.com/pithla');
    open.mockRejectedValue(new Error('no browser'));
    await fireEvent.press(screen.getByTestId('recipe-source'));
    expect(await screen.findByText('We could not open the page. Please try again.')).toBeTruthy();
    open.mockRestore();
  });

  it('a recipe without these fields looks as before', async () => {
    setApi();
    await openLunchRecipe();
    expect(await screen.findByTestId('ingredient-3')).toBeTruthy();
    expect(screen.queryByTestId('part-1')).toBeNull();
    for (const id of ['recipe-optional', 'recipe-source', 'recipe-plain-oil']) expect(screen.queryByTestId(id)).toBeNull();
  });
});

describe('Recipe: opened from Plan', () => {
  it('tapping a meal opens its recipe with the portion, numbers, ingredients and numbered steps', async () => {
    const api = setApi();
    await openLunchRecipe();

    expect(await screen.findByText('Rajma 1')).toBeTruthy();
    expect(screen.getByText('Lunch, Monday')).toBeTruthy();
    expect(screen.getByTestId('recipe-time')).toHaveTextContent('40 min');
    expect(screen.getByTestId('recipe-portion')).toHaveTextContent('1½ katori rajma, 1 plate rice');
    // The same numbers as the Plan card, not the recipe's one serving.
    expect(screen.getByTestId('recipe-kcal')).toHaveTextContent('610kcal');
    expect(screen.getByTestId('recipe-protein')).toHaveTextContent('24 gprotein');
    expect(screen.getByTestId('recipe-carbs')).toHaveTextContent('92 gcarbs');
    expect(screen.getByTestId('recipe-fat')).toHaveTextContent('12 gfat');
    expect(screen.getByTestId('step-1')).toHaveTextContent('1Soak the rajma overnight.');
    expect(screen.getByTestId('step-3')).toHaveTextContent('3Serve with rice.');
    expect(api.calls()).toContain(`GET /recipes/${RAJMA}`);
  });

  it('ingredient amounts are raw grams for 1.5 servings, with the Grocery kg rule', async () => {
    setApi();
    await openLunchRecipe();
    expect(await screen.findByText('Raw weight, before cooking or peeling. Masala and salt are not listed.')).toBeTruthy();
    const amounts = [0, 1, 2, 3].map((n) => within(screen.getByTestId(`ingredient-${n}`)));
    expect(amounts[0]!.getByText('Rajma')).toBeTruthy();
    expect(amounts[0]!.getByText('80 g raw')).toBeTruthy(); // 53 g x 1.5 = 79.5
    expect(amounts[1]!.getByText('1.2 kg raw')).toBeTruthy(); // 800 g x 1.5 = 1,200 g
    expect(amounts[2]!.getByText('30 g raw')).toBeTruthy();
    expect(amounts[3]!.getByText('2.3 g raw')).toBeTruthy(); // a pinch is not "0 g"
  });

  it('2 people doubles only the ingredients: the numbers stay per person', async () => {
    setApi();
    await openLunchRecipe();
    expect(await screen.findByText('Ingredients for 1 person')).toBeTruthy();
    expect(screen.getByText('Per person')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('people-2'));
    expect(screen.getByText('Ingredients for 2 people')).toBeTruthy();
    expect(within(screen.getByTestId('ingredient-0')).getByText('159 g raw')).toBeTruthy(); // 53 g x 1.5 x 2
    expect(within(screen.getByTestId('ingredient-1')).getByText('2.4 kg raw')).toBeTruthy();
    expect(screen.getByTestId('recipe-kcal')).toHaveTextContent('610kcal');
    await fireEvent.press(screen.getByTestId('people-1'));
    expect(within(screen.getByTestId('ingredient-0')).getByText('80 g raw')).toBeTruthy();
  });

  it('shows the allergens, also those from masala, and nothing when there are none', async () => {
    const api = setApi();
    await openLunchRecipe();
    expect(await screen.findByText('Contains: Milk')).toBeTruthy();
    expect(screen.getByText('May contain, from masala: Gluten, Mustard')).toBeTruthy();
    api.answers.recipe = ok({ ...rajma, id: RICE, allergens: [], mayContain: [] });
    await renderRouter(routes, { initialUrl: `/recipe/${RICE}` });
    expect(await screen.findByText('Per person')).toBeTruthy();
    expect(screen.queryByTestId('recipe-allergens')).toBeNull();
  });

  it('an allergy: says what to leave out at the top and at the steps', async () => {
    setApi({ recipe: ok({ ...rajma, leaveOut: ['hing'], mayContain: [], steps: ['Heat oil, add cumin.'] }) });
    await openLunchRecipe();
    expect(await screen.findByText('Make this without hing')).toBeTruthy();
    expect(screen.getByText('We changed the steps for your allergy. Make this without hing.')).toBeTruthy();
    expect(screen.getByTestId('step-1')).toHaveTextContent('1Heat oil, add cumin.');
  });

  it('a dish that does not fit the diet says so', async () => {
    setApi({ recipe: ok({ ...rajma, dietAlert: 'jain' }) });
    await openLunchRecipe();
    expect(await screen.findByText('Does not fit your Jain diet. Swap it or make a new plan.')).toBeTruthy();
  });

  it('an unsafe dish has a clear warning, and a normal dish has no note', async () => {
    const api = setApi({ recipe: ok({ ...rajma, allergyAlert: ['gluten'] }) });
    await openLunchRecipe();
    expect(await screen.findByText(/Not safe for your allergy \(gluten\)/)).toBeTruthy();
    api.answers.recipe = ok({ ...rajma, id: RICE });
    await renderRouter(routes, { initialUrl: `/recipe/${RICE}` });
    expect(await screen.findByText('Per person')).toBeTruthy();
    expect(screen.queryByTestId('recipe-leave-out')).toBeNull();
    expect(screen.queryByTestId('steps-changed')).toBeNull();
  });

  it('Back returns to the plan', async () => {
    setApi();
    await openLunchRecipe();
    await fireEvent.press(await screen.findByTestId('back'));
    await waitFor(() => expect(screen).toHavePathname('/plan'));
    expect(await screen.findByText('Rajma 1')).toBeTruthy();
  });

  it('a recipe without steps says they are coming, and shows no cooking time', async () => {
    setApi({ recipe: ok({ ...rajma, steps: [], cookMinutes: null }) });
    await openLunchRecipe();
    expect(await screen.findByTestId('recipe-no-steps')).toHaveTextContent(/Steps for this dish are coming soon/);
    expect(screen.queryByTestId('step-1')).toBeNull();
    expect(screen.queryByTestId('recipe-time')).toBeNull();
  });

  it('Swap still works: the Swap button swaps the dish and does not open the recipe', async () => {
    const swapped = lunchPlan('Chole 1', RICE);
    const api = setApi({ swap: () => {
      api.answers.current = ok(swapped);
      return jsonResponse(200, changedBody(swapped));
    } });
    await renderRouter(routes, { initialUrl: '/plan' });
    await fireEvent.press(await screen.findByTestId('swap-lunch'));
    expect(await within(screen.getByTestId('meal-lunch')).findByText('Chole 1')).toBeTruthy();
    expect(screen).toHavePathname('/plan');
    expect(api.calls().some((c) => c.startsWith('GET /recipes/'))).toBe(false);

    await fireEvent.press(screen.getByTestId('open-lunch'));
    await waitFor(() => expect(screen).toHavePathname(`/recipe/${RICE}`));
  });

  it('the final list opens from the Plan tab, and goes back to it', async () => {
    setApi();
    await renderRouter(routes, { initialUrl: '/plan' });
    await fireEvent.press(await screen.findByTestId('plan-review'));
    await waitFor(() => expect(screen).toHavePathname('/plan-review'));
    expect(await screen.findByTestId('review-summary')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Back'));
    await waitFor(() => expect(screen).toHavePathname('/plan'));
  });

  it('a treat meal does not open a recipe', async () => {
    setApi();
    await renderRouter(routes, { initialUrl: '/plan' });
    await fireEvent.press(await screen.findByLabelText('Tuesday 8'));
    await fireEvent.press(screen.getByTestId('open-dinner'));
    expect(screen).toHavePathname('/plan');
  });
});

describe('Recipe: other states', () => {
  it('shows the skeleton while loading', async () => {
    let answer: (response: unknown) => void = () => undefined;
    setApi({ recipe: () => new Promise((resolve) => { answer = resolve; }) });
    await openLunchRecipe();
    expect(screen.getByTestId('recipe-loading')).toBeTruthy();
    answer(jsonResponse(200, rajma));
    expect(await screen.findByText('Rajma 1')).toBeTruthy();
  });

  it('recipe not found: says so and goes back to the plan', async () => {
    setApi({ recipe: apiError(404, 'NOT_FOUND') });
    await openLunchRecipe();
    expect(await screen.findByText('Recipe not found')).toBeTruthy();
    expect(screen.queryByTestId('recipe-retry')).toBeNull();
    await fireEvent.press(screen.getByTestId('recipe-back'));
    await waitFor(() => expect(screen).toHavePathname('/plan'));
  });

  it('offline: shows a message, and Try again loads the recipe', async () => {
    const api = setApi({ recipe: offline });
    await openLunchRecipe();
    // A lost connection is tried once more first, about a second later.
    expect(await screen.findByText("Can't reach Eat2Goal", {}, { timeout: 5000 })).toBeTruthy();
    api.answers.recipe = undefined;
    await fireEvent.press(screen.getByTestId('recipe-retry'));
    expect(await screen.findByText('Rajma 1')).toBeTruthy();
    expect(screen.getByTestId('step-1')).toBeTruthy();
  });

  it('out of scope: goes to the doctor message', async () => {
    setApi({ recipe: apiError(403, 'NOT_ELIGIBLE') });
    await openLunchRecipe();
    await waitFor(() => expect(screen).toHavePathname('/about-you/doctor'));
  });

  it('opened without its plan meal: one serving, with the recipe numbers', async () => {
    setApi();
    await renderRouter(routes, { initialUrl: `/recipe/${RAJMA}` });
    expect(await screen.findByText('Rajma Chawal')).toBeTruthy();
    expect(screen.getByTestId('recipe-portion')).toHaveTextContent('1 serving');
    expect(screen.getByTestId('recipe-kcal')).toHaveTextContent('407kcal');
    expect(within(screen.getByTestId('ingredient-0')).getByText('53 g raw')).toBeTruthy();
  });
});

describe('Daily targets', () => {
  it('opens from Profile and shows the saved calories, protein, carbs and fat with what each means', async () => {
    const api = setApi();
    await renderRouter(routes, { initialUrl: '/profile' });
    await fireEvent.press(await screen.findByTestId('open-targets'));
    await waitFor(() => expect(screen).toHavePathname('/targets'));

    expect(await screen.findByTestId('target-calories')).toHaveTextContent(/2,050 kcal/);
    expect(screen.getByTestId('target-protein')).toHaveTextContent(/90 g/);
    expect(screen.getByTestId('target-carbs')).toHaveTextContent(/294 g/);
    expect(screen.getByTestId('target-fat')).toHaveTextContent(/57 g/);
    expect(screen.getByText('The energy you get from food each day.')).toBeTruthy();
    expect(screen.getByText('Builds and repairs muscle, and keeps you full.')).toBeTruthy();
    expect(screen.getByText('Your main source of energy, from grains, dals and fruit.')).toBeTruthy();
    expect(screen.getByText('Helps your body use vitamins and make hormones.')).toBeTruthy();
    expect(api.calls().filter((c) => c === 'GET /profile/targets')).toHaveLength(1);
  });

  it('offline: Try again loads the targets', async () => {
    const api = setApi({ targets: offline });
    await renderRouter(routes, { initialUrl: '/targets' });
    // A lost connection is tried once more first, about a second later.
    expect(await screen.findByText("Can't reach Eat2Goal", {}, { timeout: 5000 })).toBeTruthy();
    api.answers.targets = undefined;
    await fireEvent.press(screen.getByTestId('targets-retry'));
    expect(await screen.findByTestId('target-calories')).toHaveTextContent(/2,050 kcal/);
  });

  it('targets not worked out yet: offers to finish About you', async () => {
    setApi({ targets: apiError(400, 'TARGETS_NOT_COMPUTED') });
    await renderRouter(routes, { initialUrl: '/targets' });
    expect(await screen.findByText('Your targets are not ready')).toBeTruthy();
    expect(screen.getByTestId('targets-finish')).toBeTruthy();
  });

  it('out of scope: goes to the doctor message', async () => {
    setApi({ targets: apiError(403, 'NOT_ELIGIBLE') });
    await renderRouter(routes, { initialUrl: '/targets' });
    await waitFor(() => expect(screen).toHavePathname('/about-you/doctor'));
  });
});

describe('recipe text', () => {
  it('formats amounts and cooking time', () => {
    expect(ingredientAmount(0.4)).toBe('0.4 g');
    expect(ingredientAmount(999.6)).toBe('1 kg');
    expect(ingredientAmount(1250)).toBe('1.25 kg');
    expect(cookTimeText(25)).toBe('25 min');
    expect(cookTimeText(60)).toBe('1 hr');
    expect(cookTimeText(90)).toBe('1 hr 30 min');
  });
});
