import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { Linking } from 'react-native';
import * as Haptics from 'expo-haptics';
import GroceryScreen from '../app/(app)/(tabs)/grocery';
import { useAuthStore } from '../src/stores/authStore';
import { DAL, GHEE, ONION, RICE, SALT, dalAtHome, dalLine, gheeLine, groceryBody, pantryBody, riceLine, saltLine } from '../test-utils/groceryBody';
import { errorBody, jsonResponse, profileBody, testUser } from '../test-utils/helpers';
import { PLAN_ID, planBody } from '../test-utils/planBody';

const mockReplace = jest.fn();
const mockNavigate = jest.fn();
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]), useRouter: () => ({ replace: mockReplace, navigate: mockNavigate, push: mockPush }) }));

type Answer = () => unknown;
const apiError = (status: number, code: string): Answer => () => jsonResponse(status, errorBody(code, `API text for ${code}`));
const offline: Answer = () => {
  throw new TypeError('Network request failed');
};
const approvedPlan = () => planBody({ status: 'approved', approvedAt: '2026-12-07T05:00:00.000Z' });

interface Answers {
  current?: Answer;
  list?: Answer;
  profile?: Answer;
  /** GET /instamart/status. Default: the feature is off. */
  instamart?: Answer;
  build?: Answer;
  /** Replaces the fake PUT /pantry. Return undefined to let the fake one answer. */
  put?: (items: { foodId: string; grams: number }[]) => unknown;
}

const originalFetch = globalThis.fetch;
/** Fake API with a pantry that PUT really replaces. The list is worked out from that pantry. */
function setApi(answers: Answers = {}) {
  const state = { pantry: [{ foodId: GHEE, grams: 500 }, { foodId: ONION, grams: 300 }] };
  const has = (foodId: string, grams: number) => state.pantry.some((i) => i.foodId === foodId && i.grams >= grams);
  const defaultList = () => jsonResponse(200, groceryBody([riceLine, gheeLine, saltLine, has(DAL, 700) ? dalAtHome : dalLine]));
  const puts: { foodId: string; grams: number }[][] = [];
  const fetchMock = jest.fn(async (url: string, init: RequestInit) => {
    const call = `${init.method} ${url.replace('http://10.0.2.2:4000/api/v1', '')}`;
    if (call === 'GET /plans/current') return (answers.current ?? (() => jsonResponse(200, approvedPlan())))();
    if (call === `GET /plans/${PLAN_ID}/grocery-list`) return (answers.list ?? defaultList)();
    if (call === 'GET /profile') return (answers.profile ?? (() => jsonResponse(200, profileBody())))();
    if (call === 'GET /instamart/status') return (answers.instamart ?? apiError(404, 'FEATURE_DISABLED'))();
    if (call === 'GET /pantry') return jsonResponse(200, pantryBody(state.pantry));
    if (call === 'PUT /pantry') {
      const { items } = JSON.parse(String(init.body)) as { items: { foodId: string; grams: number }[] };
      puts.push(items);
      const custom = answers.put?.(items);
      if (custom !== undefined) return custom;
      state.pantry = items;
      return jsonResponse(200, pantryBody(items));
    }
    if (call === 'POST /plans' && answers.build) return answers.build();
    throw new Error(`Unexpected call: ${call}`);
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return {
    answers,
    state,
    puts,
    calls: () => fetchMock.mock.calls.map(([url, init]) => `${init.method} ${url.split('/api/v1')[1]}`),
  };
}

function makeClient() {
  return new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: 0 }, queries: { retryDelay: 0, gcTime: 0 } } });
}

let lastClient: QueryClient | null = null;

async function renderGrocery(client = makeClient()) {
  lastClient = client;
  const view = await render(
    <QueryClientProvider client={client}>
      <GroceryScreen />
    </QueryClientProvider>,
  );
  return { ...view, client };
}

/** Waits until no load or save is running, so nothing updates the screen after the test ends. */
async function settle() {
  await waitFor(() => expect((lastClient?.isFetching() ?? 0) + (lastClient?.isMutating() ?? 0)).toBe(0));
}

async function openHave(foodId: string) {
  await fireEvent.press(await screen.findByTestId(`have-${foodId}`));
  return screen.getByTestId('pantry-sheet');
}

beforeEach(() => {
  jest.clearAllMocks();
  useAuthStore.setState({ status: 'signedIn', accessToken: 'access-1', user: testUser });
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  jest.restoreAllMocks();
});

describe('Grocery: the list', () => {
  it('shows the skeleton, then every item with amount, packs, cost and the total', async () => {
    setApi();
    await renderGrocery();
    expect(screen.getByTestId('grocery-loading')).toBeTruthy();

    const rice = within(await screen.findByTestId(`grocery-row-${RICE}`));
    expect(rice.getByText('Basmati rice')).toBeTruthy();
    expect(rice.getByText('Need 1.4 kg')).toBeTruthy();
    expect(rice.getByText('Buy 1 kg + 500 g')).toBeTruthy();
    expect(rice.getByText('Rs 180')).toBeTruthy();

    const dal = within(screen.getByTestId(`grocery-row-${DAL}`));
    expect(dal.getByText('Need 700 g')).toBeTruthy();
    expect(dal.getByText('Buy 2 × 500 g')).toBeTruthy();
    expect(dal.getByText('Rs 170')).toBeTruthy();

    expect(screen.getByTestId('grocery-total')).toHaveTextContent('Rs 350');
    expect(screen.getByText('For 7 days, 2 people')).toBeTruthy();
    expect(screen.getByText('3 items')).toBeTruthy();
  });

  it('marks only mock prices with the "Estimate" label', async () => {
    setApi();
    await renderGrocery();
    await screen.findByTestId(`grocery-row-${RICE}`);
    expect(within(screen.getByTestId(`grocery-row-${RICE}`)).getByTestId('estimate-label')).toBeTruthy();
    expect(within(screen.getByTestId(`grocery-row-${DAL}`)).queryByTestId('estimate-label')).toBeNull();
    expect(screen.getAllByTestId('estimate-label')).toHaveLength(1);
    expect(screen.getByText('Estimated')).toBeTruthy();
  });

  it('shows "No price yet" for an item without a price, and counts it', async () => {
    const api = setApi({ profile: apiError(500, 'INTERNAL') });
    await renderGrocery();
    await waitFor(() => expect(api.calls().filter((c) => c === 'GET /profile')).toHaveLength(2));
    const salt = within(await screen.findByTestId(`grocery-row-${SALT}`));
    expect(salt.getByText('No price yet')).toBeTruthy();
    expect(salt.getByText('Buy about 30 g')).toBeTruthy();
    expect(await screen.findByTestId('unpriced-note')).toHaveTextContent('1 item has no price yet, so the real total will be higher.');
  });

  it('puts items fully covered at home in "Already at home"', async () => {
    setApi();
    await renderGrocery();
    const home = within(await screen.findByTestId('grocery-at-home'));
    expect(home.getByText('Ghee')).toBeTruthy();
    expect(home.getByText('500 g at home, need 200 g')).toBeTruthy();
    expect(screen.queryByTestId(`grocery-row-${GHEE}`)).toBeNull();
  });

  it('nothing left to buy', async () => {
    setApi({ list: () => jsonResponse(200, groceryBody([gheeLine, dalAtHome])) });
    await renderGrocery();
    expect(await screen.findByText('Nothing left to buy')).toBeTruthy();
    expect(screen.getByTestId('grocery-total')).toHaveTextContent('Rs 0');
  });
});

describe('Grocery: budget line', () => {
  it('estimates or missing prices: "About Rs X of your Rs Y budget" with the unpriced count', async () => {
    setApi();
    await renderGrocery();
    expect(await screen.findByTestId('budget-line')).toHaveTextContent('About Rs 350 of your Rs 3,000 budget. 1 item has no price yet');
    expect(screen.queryByText(/Within/)).toBeNull();
    // With a budget line, the count is not said twice.
    expect(screen.queryByTestId('unpriced-note')).toBeNull();
  });

  it('every price real and known: "Within your budget"', async () => {
    setApi({ list: () => jsonResponse(200, groceryBody([dalLine, gheeLine])) });
    await renderGrocery();
    expect(await screen.findByTestId('budget-line')).toHaveTextContent('Within your Rs 3,000 budget');
    expect(screen.getByText('Total')).toBeTruthy();
  });

  it('over budget is said calmly, with how much', async () => {
    setApi({ profile: () => jsonResponse(200, profileBody({ weeklyBudgetInr: 300 })) });
    await renderGrocery();
    expect(await screen.findByTestId('budget-line')).toHaveTextContent(
      'About Rs 350, about Rs 50 more than your Rs 300 budget. 1 item has no price yet',
    );
  });

  it('profile fails: only the budget line is hidden', async () => {
    const api = setApi({ profile: offline });
    await renderGrocery();
    // The profile is tried twice, then only the budget line is left out.
    await waitFor(() => expect(api.calls().filter((c) => c === 'GET /profile')).toHaveLength(2));
    await screen.findByTestId('unpriced-note');
    expect(screen.queryByTestId('budget-line')).toBeNull();
    expect(screen.getByTestId(`grocery-row-${RICE}`)).toBeTruthy();
    expect(screen.getByTestId('grocery-total')).toHaveTextContent('Rs 350');
  });
});

describe('Grocery: I have this', () => {
  it('saves the amount, keeps the other pantry items, reloads the list and moves the item to "Already at home"', async () => {
    const api = setApi();
    await renderGrocery();
    await screen.findByTestId('budget-line');
    const sheet = within(await openHave(DAL));
    expect(sheet.getByText('You need 700 g for this plan.')).toBeTruthy();

    await fireEvent.changeText(sheet.getByTestId('pantry-amount'), '700');
    await fireEvent.press(sheet.getByTestId('pantry-save'));

    await waitFor(() => expect(screen.queryByTestId('pantry-sheet')).toBeNull());
    expect(api.puts).toEqual([[{ foodId: GHEE, grams: 500 }, { foodId: ONION, grams: 300 }, { foodId: DAL, grams: 700 }]]);
    expect(api.calls().filter((c) => c === 'GET /pantry')).toHaveLength(1);
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('success');

    // Packs and cost change: toor dal is no longer bought.
    expect(await screen.findByTestId(`home-row-${DAL}`)).toBeTruthy();
    expect(screen.queryByTestId(`grocery-row-${DAL}`)).toBeNull();
    expect(screen.getByTestId('grocery-total')).toHaveTextContent('Rs 180');
    expect(api.calls().filter((c) => c === `GET /plans/${PLAN_ID}/grocery-list`)).toHaveLength(2);
    expect(screen.getByTestId('toast')).toHaveTextContent('Saved: 700 g of Toor dal at home');
    await settle();
  });

  it('starts in kg for a food needed in kg, and saves raw grams', async () => {
    const api = setApi();
    await renderGrocery();
    const sheet = within(await openHave(RICE));
    expect(sheet.getByTestId('pantry-unit-kg').props.accessibilityState).toEqual({ selected: true });
    await fireEvent.changeText(sheet.getByTestId('pantry-amount'), '1.5');
    await fireEvent.press(sheet.getByTestId('pantry-save'));
    await waitFor(() => expect(api.puts).toHaveLength(1));
    await screen.findByTestId('toast');
    await settle();
    expect(api.puts[0]).toContainEqual({ foodId: RICE, grams: 1500 });
  });

  it('only accepts a plain positive number, or 0 to remove the item', async () => {
    const api = setApi();
    await renderGrocery();
    const sheet = within(await openHave(GHEE));
    // Ghee is already at home: the field starts with that amount.
    expect(sheet.getByTestId('pantry-amount').props.value).toBe('500');

    for (const bad of ['abc', '-5', '1,5', '', '2.']) {
      await fireEvent.changeText(sheet.getByTestId('pantry-amount'), bad);
      await fireEvent.press(sheet.getByTestId('pantry-save'));
      expect(sheet.getByRole('alert')).toBeTruthy();
    }
    await fireEvent.changeText(sheet.getByTestId('pantry-amount'), '200000');
    await fireEvent.press(sheet.getByTestId('pantry-save'));
    expect(sheet.getByText('Enter 100 kg or less.')).toBeTruthy();
    expect(api.puts).toHaveLength(0);

    await fireEvent.changeText(sheet.getByTestId('pantry-amount'), '0');
    await fireEvent.press(sheet.getByTestId('pantry-save'));
    await waitFor(() => expect(api.puts).toEqual([[{ foodId: ONION, grams: 300 }]]));
    expect(await screen.findByTestId('toast')).toHaveTextContent('Ghee taken off your list at home');
    await settle();
  });

  it('"I have all of it" saves the full amount needed', async () => {
    const api = setApi();
    await renderGrocery();
    const sheet = within(await openHave(DAL));
    await fireEvent.press(sheet.getByTestId('pantry-all'));
    await waitFor(() => expect(api.puts[0]).toContainEqual({ foodId: DAL, grams: 700 }));
    await screen.findByTestId('toast');
    await settle();
  });

  it('a fast double tap on Save sends one save', async () => {
    const api = setApi();
    await renderGrocery();
    const sheet = within(await openHave(DAL));
    await fireEvent.changeText(sheet.getByTestId('pantry-amount'), '700');
    // Two saves in the same frame (keyboard "done" twice), before React can show the spinner.
    const field = sheet.getByTestId('pantry-amount');
    await act(async () => {
      field.props.onSubmitEditing();
      field.props.onSubmitEditing();
    });
    await waitFor(() => expect(screen.queryByTestId('pantry-sheet')).toBeNull());
    expect(api.puts).toHaveLength(1);
    await settle();
  });

  it('Android back closes the sheet but keeps the typed amount for that food only, until it is saved', async () => {
    setApi();
    await renderGrocery();
    let sheet = within(await openHave(DAL));
    await fireEvent.changeText(sheet.getByTestId('pantry-amount'), '650');
    await fireEvent(screen.getByTestId('pantry-sheet'), 'requestClose'); // Android back, handled by the Modal
    expect(screen.queryByTestId('pantry-sheet')).toBeNull();

    sheet = within(await openHave(RICE));
    expect(sheet.getByTestId('pantry-amount').props.value).toBe('');
    await fireEvent(screen.getByTestId('pantry-sheet'), 'requestClose');

    sheet = within(await openHave(DAL));
    expect(sheet.getByTestId('pantry-amount').props.value).toBe('650');
    await fireEvent.changeText(sheet.getByTestId('pantry-amount'), '700');
    await fireEvent.press(sheet.getByTestId('pantry-save'));
    await waitFor(() => expect(screen.queryByTestId('pantry-sheet')).toBeNull());
    await settle();

    sheet = within(await openHave(DAL)); // now the saved amount, not the old typed one
    expect(sheet.getByTestId('pantry-amount').props.value).toBe('700');
  });

  it('a failed save keeps the sheet open with the typed amount, and Try again saves it', async () => {
    let fail = true;
    const api = setApi({ put: () => (fail ? offline() : undefined) });
    await renderGrocery();
    const sheet = within(await openHave(DAL));
    await fireEvent.changeText(sheet.getByTestId('pantry-amount'), '650');
    await fireEvent.press(sheet.getByTestId('pantry-save'));

    expect(await sheet.findByTestId('pantry-error')).toHaveTextContent(/Can't reach Eat2Goal/);
    expect(sheet.getByTestId('pantry-amount').props.value).toBe('650');
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();

    fail = false;
    await fireEvent.press(sheet.getByTestId('pantry-retry'));
    await waitFor(() => expect(screen.queryByTestId('pantry-sheet')).toBeNull());
    expect(api.puts.at(-1)).toContainEqual({ foodId: DAL, grams: 650 });
    await settle();
  });

  it('UNKNOWN_FOOD: tries once more with a fresh pantry, then says the food cannot be saved and lets the user close', async () => {
    const api = setApi({ put: () => apiError(400, 'UNKNOWN_FOOD')() });
    await renderGrocery();
    const sheet = within(await openHave(DAL));
    await fireEvent.changeText(sheet.getByTestId('pantry-amount'), '700');
    await fireEvent.press(sheet.getByTestId('pantry-save'));

    expect(await sheet.findByText("This food can't be saved at home")).toBeTruthy();
    expect(api.puts).toHaveLength(2);
    expect(api.calls().filter((c) => c === 'GET /pantry')).toHaveLength(2);
    expect(sheet.queryByTestId('pantry-retry')).toBeNull();
    await fireEvent.press(sheet.getByTestId('pantry-close'));
    expect(screen.queryByTestId('pantry-sheet')).toBeNull();
    // The rest of the list still works.
    expect(screen.getByTestId(`find-${DAL}`)).toBeTruthy();
  });
});

describe('Grocery: states', () => {
  it('no plan', async () => {
    setApi({ current: apiError(404, 'NO_PLAN') });
    await renderGrocery();
    expect(await screen.findByText('No plan yet')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('grocery-go-plan'));
    expect(mockNavigate).toHaveBeenCalledWith('/plan');
  });

  it('draft plan: "Approve your plan first" with a button to Plan, and no grocery call', async () => {
    const api = setApi({ current: () => jsonResponse(200, planBody()) });
    await renderGrocery();
    expect(await screen.findByText('Approve your plan first')).toBeTruthy();
    await fireEvent.press(screen.getByText('Go to Plan'));
    expect(mockNavigate).toHaveBeenCalledWith('/plan');
    expect(api.calls()).not.toContain(`GET /plans/${PLAN_ID}/grocery-list`);
  });

  it('the list loads as soon as the plan is approved', async () => {
    setApi({ current: () => jsonResponse(200, planBody()) });
    const { client } = await renderGrocery();
    await screen.findByText('Approve your plan first');
    // What the Plan tab does after Approve: it puts the approved plan in the shared cache.
    await act(async () => {
      client.setQueryData(['plan', testUser.id], approvedPlan());
    });
    expect(await screen.findByTestId(`grocery-row-${RICE}`)).toBeTruthy();
  });

  it('409 PLAN_NOT_APPROVED from the list also asks to approve', async () => {
    setApi({ list: apiError(409, 'PLAN_NOT_APPROVED') });
    await renderGrocery();
    expect(await screen.findByText('Approve your plan first')).toBeTruthy();
    expect(screen.getByTestId('grocery-go-plan')).toBeTruthy();
  });

  it('409 old plan: "Build a new plan" builds one and opens Plan', async () => {
    const api = setApi({ list: apiError(409, 'GROCERY_LIST_UNAVAILABLE'), build: () => jsonResponse(201, planBody({ id: '507f191e810c19729de860eb' })) });
    const { client } = await renderGrocery();
    expect(await screen.findByText('This plan is too old for a grocery list')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('grocery-build'));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/plan'));
    expect(api.calls()).toContain('POST /plans');
    expect(client.getQueryData<{ id: string }>(['plan', testUser.id])?.id).toBe('507f191e810c19729de860eb');
  });

  it('out of scope: goes to the doctor message', async () => {
    setApi({ current: apiError(403, 'NOT_ELIGIBLE') });
    await renderGrocery();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/about-you/doctor'));
  });

  it('offline: shows a message, and Try again loads the list', async () => {
    const api = setApi({ list: offline });
    await renderGrocery();
    expect(await screen.findByText("Can't reach Eat2Goal")).toBeTruthy();
    api.answers.list = undefined;
    await fireEvent.press(screen.getByTestId('grocery-retry'));
    expect(await screen.findByTestId(`grocery-row-${RICE}`)).toBeTruthy();
  });

  it('404 plan not found: Reload loads the plan and the list again, even when the plan is the same', async () => {
    const api = setApi({ list: apiError(404, 'NOT_FOUND') });
    await renderGrocery();
    expect(await screen.findByText('We could not find this plan')).toBeTruthy();
    api.answers.list = undefined;
    await fireEvent.press(screen.getByTestId('grocery-reload'));
    expect(await screen.findByTestId(`grocery-row-${RICE}`)).toBeTruthy();
    expect(api.calls().filter((c) => c === 'GET /plans/current')).toHaveLength(2);
    await settle();
  });
});

describe('Grocery: find in shop', () => {
  it('opens the shop search for the item name only', async () => {
    setApi();
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await renderGrocery();
    await fireEvent.press(await screen.findByTestId(`find-${RICE}`));
    const sheet = within(screen.getByTestId('shop-sheet'));
    await fireEvent.press(sheet.getByTestId('shop-blinkit'));
    expect(open).toHaveBeenCalledWith('https://blinkit.com/s/?q=Basmati%20rice');
    await waitFor(() => expect(screen.queryByTestId('shop-sheet')).toBeNull());
  });

  it('an item no shop item sells is searched by its food name', async () => {
    setApi();
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await renderGrocery();
    await fireEvent.press(await screen.findByTestId(`find-${SALT}`));
    await fireEvent.press(screen.getByTestId('shop-bigbasket'));
    expect(open).toHaveBeenCalledWith('https://www.bigbasket.com/ps/?q=Rock%20salt');
  });

  it('shows a message when the link cannot open, and keeps the sheet open', async () => {
    setApi();
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('No app'));
    await renderGrocery();
    await fireEvent.press(await screen.findByTestId(`find-${DAL}`));
    await fireEvent.press(screen.getByTestId('shop-zepto'));
    expect(await screen.findByTestId('shop-error')).toHaveTextContent(/^We couldn't open Zepto\./);
    expect(screen.getByTestId('shop-sheet')).toBeTruthy();
  });
});

describe('Grocery: fill the Swiggy cart', () => {
  it('is hidden while the feature is off', async () => {
    const api = setApi();
    await renderGrocery();
    await screen.findByTestId(`grocery-row-${RICE}`);
    await waitFor(() => expect(api.calls()).toContain('GET /instamart/status'));
    await settle();
    expect(screen.queryByTestId('grocery-instamart')).toBeNull();
  });

  it('is hidden when the status does not load', async () => {
    setApi({ instamart: offline });
    await renderGrocery();
    await screen.findByTestId(`grocery-row-${RICE}`);
    await settle();
    expect(screen.queryByTestId('grocery-instamart')).toBeNull();
  });

  it('opens the cart flow when the feature is on', async () => {
    setApi({ instamart: () => jsonResponse(200, { connected: false, connectedAt: null }) });
    await renderGrocery();
    await fireEvent.press(await screen.findByTestId('grocery-instamart'));
    expect(mockPush).toHaveBeenCalledWith('/instamart');
    await settle();
  });
});
