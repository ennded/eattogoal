import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { BackHandler } from 'react-native';
import type { CurrentPlanResponse, OwnDishNumbers, OwnDishResponse, PlanDish, RecipeDetailResponse } from '@eat2goal/shared';
import MyDishesScreen from '../app/(app)/own-dish/index';
import EditOwnDishScreen from '../app/(app)/own-dish/edit';
import PlanOwnDishScreen from '../app/(app)/own-dish/plan';
import RecipeScreen from '../app/(app)/recipe/[id]';
import PlanScreen from '../app/(app)/(tabs)/plan';
import { parseAmount, whatIsMissing, EMPTY_FORM } from '../src/lib/ownDishService';
import { useAuthStore } from '../src/stores/authStore';
import { changedBody, dishBody, previewBody } from '../test-utils/changeBody';
import { errorBody, jsonResponse, profileBody, testUser } from '../test-utils/helpers';
import { planBody, targetsBody } from '../test-utils/planBody';

// Own dishes. Fake API and made-up numbers only.

const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), navigate: jest.fn(), dismissTo: jest.fn(), canGoBack: () => true };
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
}));

const PALAK = '65a1f0c2e4b0a1b2c3d4e501';
const TOOR = '65a1f0c2e4b0a1b2c3d4e502';
const DISH = '65a1f0c2e4b0a1b2c3d4e503';
const NEW_ID = '65a1f0c2e4b0a1b2c3d4e504';
const BEFORE = { kcal: 1900, protein: 88, carbs: 250, fat: 60, costInr: 120 };
const FIT: OwnDishNumbers['fit'] = { blocked: false, leaveOut: [], allergies: [], diet: null, avoided: [] };
const numbersBody = (extra: Partial<OwnDishNumbers> = {}): OwnDishNumbers => ({
  nutrition: { kcal: 321, protein: 11, carbs: 44, fat: 9, fibre: 5 }, costPerServing: 23.4, unpriced: [], dietType: 'vegan', jainSafe: false, allergens: ['gluten'], mayContain: ['mustard'], fit: FIT, ...extra,
});
const palak = { foodId: PALAK, name: 'Palak (Spinach)', measures: [{ unit: 'cup' as const, grams: 30 }] };
const toor = { foodId: TOOR, name: 'Toor Dal', measures: [] };
const saved = (extra: Partial<OwnDishResponse> = {}): OwnDishResponse => ({
  id: DISH, name: 'Palak paratha', mealTypes: ['lunch', 'dinner'], servings: 2, items: [{ ...palak, amount: 2, unit: 'cup' }], missing: [],
  masala: { hing: 'no', mustard_seeds: 'no', sesame_seeds: 'no', mixes: 'unsure' }, numbers: numbersBody(), ...extra,
});
const BLOCKED: OwnDishNumbers['fit'] = { ...FIT, blocked: true, allergies: [{ allergen: 'mustard', foods: [], masala: [{ question: 'mixes', answer: 'unsure' }] }] };

type Call = { method: string; path: string; body: Record<string, unknown> };
let calls: Call[];
/** Answers by "METHOD /path", first match by start. A test replaces what it needs. */
let answers: Record<string, (call: Call) => unknown>;
const ok = (body: unknown) => () => jsonResponse(200, body);
const offline = () => {
  throw new TypeError('Network request failed');
};
const originalFetch = globalThis.fetch;

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  calls = [];
  useAuthStore.setState({ status: 'signedIn', accessToken: 'access-1', user: testUser });
  answers = {
    'GET /own-dishes/foods?search=palak': ok({ foods: [palak] }),
    'GET /own-dishes/foods?search=toor': ok({ foods: [toor] }),
    'GET /own-dishes/foods': ok({ foods: [] }),
    [`GET /own-dishes/${DISH}`]: ok(saved()),
    'POST /own-dishes/preview': ok(numbersBody()),
    'GET /plans/current': ok(planBody()),
    'GET /profile/targets': ok(targetsBody),
    'GET /profile': ok(profileBody()),
  };
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit = {}) => {
    const call = { method: init.method ?? 'GET', path: url.split('/api/v1')[1]!, body: init.body ? JSON.parse(String(init.body)) : {} };
    calls.push(call);
    const key = Object.keys(answers).sort((a, b) => b.length - a.length).find((k) => `${call.method} ${call.path}`.startsWith(k));
    if (!key) throw new Error(`Unexpected call: ${call.method} ${call.path}`);
    return answers[key]!(call);
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

const open = async (Shown: typeof PlanScreen) => {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: 0 }, queries: { retryDelay: 0, gcTime: 0 } } });
  await render(<QueryClientProvider client={client}><Shown /></QueryClientProvider>);
};
const press = async (testID: string) => fireEvent.press(await screen.findByTestId(testID));
const type = async (testID: string, typed: string) => fireEvent.changeText(await screen.findByTestId(testID), typed);
const sent = (method: string, path: string) => calls.filter((c) => c.method === method && c.path.startsWith(path));
const isDisabled = (testID: string) => screen.getByTestId(testID).props.accessibilityState?.disabled === true;
const addFood = async (search: string, id: string) => {
  await type('food-search', search);
  await press(`food-${id}`);
};
async function fillNew() {
  await type('own-name', 'Palak paratha');
  await press('own-slot-lunch');
  await addFood('palak', PALAK);
  await press('unit-0-cup');
  await type('amount-0', '2');
}

describe('the words and checks of the form', () => {
  it('reads amounts as people type them', () => {
    expect([parseAmount('1.5', 'cup'), parseAmount('1,5', 'cup'), parseAmount('.5', 'tsp'), parseAmount('100', 'g')]).toEqual([1.5, 1.5, 0.5, 100]);
    for (const wrong of ['', '0', 'abc', '1.2.3', '-1', '101']) expect(parseAmount(wrong, 'cup')).toBeNull();
  });
  it('a food that is typed but not picked is never skipped', () => {
    const form = { ...EMPTY_FORM, name: 'A', mealTypes: ['lunch' as const], rows: [{ key: 0, name: 'Toor Dal', food: toor, amount: '50', unit: 'g' as const }] };
    expect(whatIsMissing(form, 'ragi')).toContain('ragi');
    expect(whatIsMissing(form, '')).toBeNull();
  });
});

describe('the form', () => {
  it('shows the numbers of the server while typing, and saves what was typed', async () => {
    answers['POST /own-dishes'] = ok(saved());
    await open(EditOwnDishScreen);
    expect(await screen.findByTestId('own-no-numbers')).toBeTruthy();
    await fillNew();
    await press('servings-more');
    await press('masala-hing-no');
    expect(await screen.findByText('321')).toBeTruthy();
    expect(screen.getByTestId('own-cost')).toHaveTextContent('About Rs 23 for one serving');
    expect(screen.getByTestId('own-diet')).toHaveTextContent('Vegan, not Jain');
    expect(screen.getByTestId('own-allergens')).toHaveTextContent('Contains: Gluten');
    expect(screen.getByTestId('own-may-contain')).toHaveTextContent('May contain, from masala: Mustard');
    await waitFor(() => expect(sent('POST', '/own-dishes/preview').at(-1)!.body).toEqual({ items: [{ foodId: PALAK, amount: 2, unit: 'cup' }], servings: 2, masala: { hing: 'no' } }));
    await press('own-save');
    await waitFor(() => expect(mockRouter.dismissTo).toHaveBeenCalledWith({ pathname: '/own-dish', params: { saved: DISH } }));
    expect(calls.find((c) => c.method === 'POST' && c.path === '/own-dishes')!.body).toEqual({
      name: 'Palak paratha', mealTypes: ['lunch'], servings: 2, items: [{ foodId: PALAK, amount: 2, unit: 'cup' }], masala: { hing: 'no' }, saveKey: expect.stringMatching(/^[a-zA-Z0-9-]{16,64}$/),
    });
  });

  it('a food without a checked weight is in grams only, with a hint', async () => {
    await open(EditOwnDishScreen);
    await addFood('toor', TOOR);
    expect(await screen.findByText(/Weigh it once/)).toBeTruthy();
    expect(screen.queryByTestId('unit-0-cup')).toBeNull();
  });

  it('a food that is not on our list stays in red, and the dish cannot be saved until it is replaced', async () => {
    await open(EditOwnDishScreen);
    await fillNew();
    await type('food-search', 'dragonfruit');
    expect(await screen.findByTestId('food-unknown')).toHaveTextContent('"dragonfruit" is not on our list. Try another name for it.');
    await press('food-keep');
    expect(await screen.findByText(/This food is not on our list/)).toBeTruthy();
    expect(isDisabled('own-save')).toBe(true);
    await press('replace-1');
    await addFood('toor', TOOR);
    await waitFor(() => expect(isDisabled('own-save')).toBe(false));
    expect(screen.queryByText(/This food is not on our list/)).toBeNull();
    await press('own-save');
    expect(await screen.findByTestId('own-missing')).toHaveTextContent('Type how much Toor Dal you use.');
    expect(sent('POST', '/own-dishes').filter((c) => c.path === '/own-dishes')).toEqual([]);
  });

  it('without internet it keeps what was typed, and "Try again" cannot save twice', async () => {
    answers['POST /own-dishes/preview'] = offline;
    answers['POST /own-dishes'] = offline;
    await open(EditOwnDishScreen);
    await fillNew();
    expect(await screen.findByTestId('preview-retry')).toBeTruthy();
    await press('own-save');
    expect(await screen.findByText(/Nothing you typed is lost/)).toBeTruthy();
    expect(screen.getByTestId('own-name').props.value).toBe('Palak paratha');
    expect(screen.getByTestId('amount-0').props.value).toBe('2');
    answers['POST /own-dishes'] = ok(saved());
    answers['POST /own-dishes/preview'] = ok(numbersBody());
    await press('preview-retry');
    expect(await screen.findByText('321')).toBeTruthy();
    await press('own-save');
    await waitFor(() => expect(mockRouter.dismissTo).toHaveBeenCalled());
    const keys = calls.filter((c) => c.method === 'POST' && c.path === '/own-dishes').map((c) => c.body.saveKey);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it('too many requests says how long to wait', async () => {
    answers['POST /own-dishes/preview'] = () => jsonResponse(429, { error: { code: 'RATE_LIMITED', message: 'x', details: { retryAfterSeconds: 120 } } });
    await open(EditOwnDishScreen);
    await fillNew();
    expect(await screen.findByText(/Try again in 2 minutes/)).toBeTruthy();
  });

  it('leaving with unsaved changes asks first, also with Android back', async () => {
    const listeners: (() => unknown)[] = [];
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, listener) => {
      listeners.push(listener as () => unknown);
      return { remove: () => undefined };
    });
    await open(EditOwnDishScreen);
    await type('own-name', 'P');
    await press('back');
    await press('leave-stay');
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(screen.getByTestId('own-name').props.value).toBe('P');
    await act(async () => void listeners.at(-1)!());
    await press('leave-go');
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('leaving without changes does not ask', async () => {
    mockParams = { id: DISH };
    await open(EditOwnDishScreen);
    expect((await screen.findByTestId('own-name')).props.value).toBe('Palak paratha');
    await press('back');
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('edits with PUT, and a dish that is gone can be saved as a new one', async () => {
    mockParams = { id: DISH };
    answers[`PUT /own-dishes/${DISH}`] = () => jsonResponse(404, errorBody('NOT_FOUND', 'Dish not found'));
    answers['POST /own-dishes'] = ok(saved({ id: NEW_ID }));
    await open(EditOwnDishScreen);
    await type('own-name', 'Methi paratha');
    await press('own-save');
    expect(await screen.findByText('Save as a new dish')).toBeTruthy();
    await press('own-save');
    await waitFor(() => expect(mockRouter.dismissTo).toHaveBeenCalledWith({ pathname: '/own-dish', params: { saved: NEW_ID } }));
    expect(sent('PUT', `/own-dishes/${DISH}`)[0]!.body.name).toBe('Methi paratha');
  });

  it('"Change this dish" starts from the recipe with its sides', async () => {
    mockParams = { from: TOOR, sides: 'rice' };
    const { id: _id, numbers: _numbers, ...copy } = saved({ name: 'Dal with Rice', servings: 1 });
    answers[`GET /own-dishes/copy/${TOOR}?sides=rice`] = ok({ ...copy, optionalItems: ['coriander'] });
    await open(EditOwnDishScreen);
    expect((await screen.findByTestId('own-name')).props.value).toBe('Dal with Rice');
    expect(screen.getByText(/The recipe stays the same. Not copied, because it is optional: coriander/)).toBeTruthy();
  });

  it('a masala that blocks the dish is named, and can be answered in the same place', async () => {
    mockParams = { id: DISH };
    answers['POST /own-dishes/preview'] = (call) => jsonResponse(200, numbersBody((call.body.masala as { mixes?: string }).mixes === 'no' ? {} : { fit: BLOCKED }));
    await open(EditOwnDishScreen);
    expect(await screen.findByText(/Not safe for your mustard allergy. You are not sure about ready-made masala. It can have mustard./)).toBeTruthy();
    await press('fix-mixes-no');
    await waitFor(() => expect(screen.queryByTestId('own-blocked')).toBeNull());
  });
});

describe('My dishes', () => {
  const row = { id: DISH, name: 'Palak paratha', mealTypes: ['lunch'], nutrition: numbersBody().nutrition, costPerServing: 23, blocked: false };

  it('empty, error, and the list with open, edit and delete', async () => {
    let dishes = [row];
    answers['GET /own-dishes'] = offline;
    answers[`DELETE /own-dishes/${DISH}`] = offline;
    mockParams = { saved: DISH };
    await open(MyDishesScreen);
    expect(await screen.findByText("Can't reach Eat2Goal")).toBeTruthy();
    answers['GET /own-dishes'] = () => jsonResponse(200, { dishes, max: 50 });
    await press('own-retry');
    expect(await screen.findByText('Palak paratha is saved')).toBeTruthy();
    await press(`own-open-${DISH}`);
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/recipe/[id]', params: { id: DISH } });
    await press(`own-edit-${DISH}`);
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/own-dish/edit', params: { id: DISH } });
    await press('own-saved-plan');
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/own-dish/plan', params: { id: DISH } });
    await press(`own-delete-${DISH}`);
    await press('delete-confirm');
    expect(await screen.findByText(/Cannot reach the server/)).toBeTruthy();
    answers[`DELETE /own-dishes/${DISH}`] = () => jsonResponse(204, null);
    dishes = [];
    await press('delete-confirm');
    expect(await screen.findByText('No dishes yet')).toBeTruthy();
  });

  it('a full list says so', async () => {
    answers['GET /own-dishes'] = ok({ dishes: [row], max: 1 });
    await open(MyDishesScreen);
    expect(await screen.findByTestId('own-full')).toBeTruthy();
    expect(isDisabled('own-new')).toBe(true);
  });
});

describe('Add to my plan', () => {
  const inPlan = (portion: number): PlanDish =>
    dishBody(DISH, 'Palak paratha', {
      isOwn: true, homeMeasure: `${portion} x`, kcal: 321 * portion, after: { ...BEFORE, kcal: 1900 + 321 * portion },
      misses: portion === 2 ? [{ rule: 'calories', direction: 'high', amount: 492 }] : [],
    });
  const portionOf = (call: Call) => Number(/portion=([\d.]+)/.exec(call.path)![1]);
  const DISHES = `GET /plans/${planBody().id}/dishes`;
  const added = () => {
    const plan = planBody();
    plan.days[0]!.meals.push({ ...plan.days[0]!.meals[1]!, recipeId: DISH, name: 'Palak paratha', isAdded: true, isOwn: true, portion: 2 });
    return plan;
  };
  beforeEach(() => {
    mockParams = { id: DISH };
    answers[DISHES] = (call) => jsonResponse(200, { before: BEFORE, dishes: [inPlan(portionOf(call))] });
  });
  // The plan of planBody is a draft from 7 Dec 2026.
  beforeEach(() => jest.useFakeTimers({ now: new Date('2026-12-07T06:00:00Z'), doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'performance'] }));
  afterEach(() => jest.useRealTimers());

  it('the portion changes the numbers and the red warning. It can still be added, and undone', async () => {
    answers[`POST /plans/${planBody().id}/dishes`] = ok(changedBody(added()));
    answers[`POST /plans/${planBody().id}/undo`] = ok({ ...changedBody(planBody()), undoId: undefined });
    await open(PlanOwnDishScreen);
    await press('own-plan-next');
    expect(await screen.findByTestId('after-kcal')).toHaveTextContent('2,221 kcal');
    expect(screen.queryByTestId('goal-warning')).toBeNull();
    await press('portion-2');
    expect(await screen.findByTestId('goal-warning')).toHaveTextContent(/Monday is 492 kcal over your target/);
    expect(screen.getByTestId('after-kcal')).toHaveTextContent('2,542 kcal');
    await waitFor(() => expect(isDisabled('dish-confirm')).toBe(false));
    await press('dish-confirm');
    expect(await screen.findByText(/Palak paratha added/)).toBeTruthy();
    expect(sent('POST', `/plans/${planBody().id}/dishes`)[0]!.body).toEqual({ date: '2026-12-07', slot: 'lunch', recipeId: DISH, portion: 2 });
    await press('toast-action');
    await waitFor(() => expect(sent('POST', `/plans/${planBody().id}/undo`)).toHaveLength(1));
  });

  it('swaps a meal it suits, and is only added next to the others', async () => {
    answers[`POST /plans/${planBody().id}/swap`] = ok(changedBody(added()));
    await open(PlanOwnDishScreen);
    await press('own-plan-breakfast');
    await waitFor(() => expect(screen.queryByTestId('own-plan-swap')).toBeNull());
    await press('own-plan-dinner');
    await press('own-plan-swap');
    await press('own-plan-next');
    await screen.findByTestId('after-kcal');
    await press('dish-confirm');
    await waitFor(() => expect(sent('POST', `/plans/${planBody().id}/swap`)[0]!.body).toEqual({ date: '2026-12-07', slot: 'dinner', recipeId: DISH, portion: 1 }));
  });

  it('a blocked dish says which masala and allergy. Changing the answer there saves it and goes on', async () => {
    answers[`GET /own-dishes/${DISH}`] = ok(saved({ numbers: numbersBody({ fit: BLOCKED }) }));
    answers[`PUT /own-dishes/${DISH}`] = ok(saved({ id: NEW_ID }));
    await open(PlanOwnDishScreen);
    expect(await screen.findByText(/Not safe for your mustard allergy. You are not sure about ready-made masala/)).toBeTruthy();
    expect(isDisabled('own-plan-next')).toBe(true);
    await press('fix-mixes-no');
    await waitFor(() => expect(isDisabled('own-plan-next')).toBe(false));
    expect(sent('PUT', `/own-dishes/${DISH}`)[0]!.body).toMatchObject({ name: 'Palak paratha', servings: 2, masala: { mixes: 'no' }, items: [{ foodId: PALAK, amount: 2, unit: 'cup' }] });
    await press('own-plan-next');
    await waitFor(() => expect(sent('GET', `/plans/${planBody().id}/dishes`).at(-1)!.path).toContain(`recipeId=${NEW_ID}`));
  });

  it('without a plan it says what to do', async () => {
    answers['GET /plans/current'] = () => jsonResponse(404, errorBody('NO_PLAN', 'x'));
    await open(PlanOwnDishScreen);
    expect(await screen.findByText('No plan yet')).toBeTruthy();
    await press('own-plan-go');
    expect(mockRouter.navigate).toHaveBeenCalledWith('/plan');
  });

  it('in the dish list of the Plan tab, a blocked own dish opens the reason', async () => {
    mockParams = {};
    answers[DISHES] = ok({ before: BEFORE, dishes: [dishBody(DISH, 'Palak paratha', { isOwn: true, blocked: { reason: 'allergen', allergens: ['mustard'] } })] });
    answers['GET /plans/'] = ok(previewBody(planBody().id));
    await open(PlanScreen);
    await press('add-lunch');
    await press(`dish-${DISH}`);
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/own-dish/plan', params: { id: DISH, date: '2026-12-07', slot: 'lunch' } });
  });

  it('a new plan says which picked food did not fit, and why', async () => {
    const line = 'Oats did not fit this week: the groceries would go over your budget.';
    answers['GET /plans/current'] = ok({ ...planBody(), wantedNotes: [line] });
    answers['GET /plans/'] = ok(previewBody(planBody().id));
    await open(PlanScreen);
    expect(await screen.findByTestId('wanted-notes')).toHaveTextContent(new RegExp(line));
  });

  it('a new plan says which own dishes it leaves out, with a link to My dishes', async () => {
    const plan: CurrentPlanResponse = { ...planBody(), ownDishesLeftOut: ['Palak paratha'] };
    answers['GET /plans/current'] = ok(plan);
    answers['GET /plans/'] = ok(previewBody(planBody().id));
    await open(PlanScreen);
    expect(await screen.findByTestId('own-left-out')).toHaveTextContent(/Palak paratha/);
    await press('own-left-out-open');
    expect(mockRouter.push).toHaveBeenCalledWith('/own-dish');
  });
});

describe('the recipe screen', () => {
  const recipe: RecipeDetailResponse = { id: DISH, name: 'Palak paratha', cookMinutes: null, steps: [], ingredients: [{ foodId: PALAK, name: 'Palak (Spinach)', rawGrams: 30 }], allergens: [], mayContain: [], nutrition: numbersBody().nutrition };

  it('a recipe of ours has "Change this dish", with the sides of the meal', async () => {
    mockParams = { id: DISH, sides: 'rice' };
    answers['GET /recipes/'] = ok(recipe);
    await open(RecipeScreen);
    await press('recipe-change');
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/own-dish/edit', params: { from: DISH, sides: 'rice' } });
    expect(screen.queryByTestId('recipe-plan')).toBeNull();
  });

  it('an own dish can be planned, edited and deleted. An old version can only be copied', async () => {
    mockParams = { id: DISH };
    answers['GET /recipes/'] = ok({ ...recipe, own: { canEdit: true } });
    await open(RecipeScreen);
    await press('recipe-change');
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/own-dish/edit', params: { id: DISH } });
    await press('recipe-plan');
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/own-dish/plan', params: { id: DISH } });
    expect(screen.getByTestId('recipe-delete')).toBeTruthy();
    expect(screen.queryByText('How to make it')).toBeNull();
  });

  it('an old version is only there for the plan', async () => {
    mockParams = { id: DISH };
    answers['GET /recipes/'] = ok({ ...recipe, own: { canEdit: false } });
    await open(RecipeScreen);
    await press('recipe-change');
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/own-dish/edit', params: { from: DISH } });
    expect(screen.queryByTestId('recipe-delete')).toBeNull();
    expect(screen.getByTestId('recipe-own')).toHaveTextContent(/as it was when you put it in your plan/);
  });
});
