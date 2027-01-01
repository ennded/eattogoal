import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react-native';
import PlanScreen from '../app/(app)/(tabs)/plan';
import { RemakeSheet } from '../src/components/plan/RemakeSheet';
import { BUILD_TIMEOUT_MS } from '../src/lib/planService';
import { useAuthStore } from '../src/stores/authStore';
import { previewBody } from '../test-utils/changeBody';
import { NO_ESTIMATE } from '../test-utils/estimateBody';
import { errorBody, jsonResponse, testUser } from '../test-utils/helpers';
import { PLAN_ID, planBody, targetsBody } from '../test-utils/planBody';

jest.mock('expo-router', () => ({ useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]), useRouter: () => ({ replace: jest.fn(), navigate: jest.fn(), push: jest.fn(), back: jest.fn() }) }));

type Answer = () => unknown;
const NEW_ID = '507f191e810c19729de860eb';
const noPlan: Answer = () => jsonResponse(404, errorBody('NO_PLAN', 'You have no plan yet'));
const ready: Answer = () => jsonResponse(201, planBody());
const offline: Answer = () => {
  throw new TypeError('Network request failed');
};

const originalFetch = globalThis.fetch;
let server: { current: Answer; build: Answer };
let calls: string[];
const builds = () => calls.filter((call) => call === 'POST /plans').length;

beforeEach(() => {
  calls = [];
  useAuthStore.setState({ status: 'signedIn', accessToken: 'access-1', user: testUser });
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit) => {
    const call = `${init.method} ${url.split('/api/v1')[1]}`;
    calls.push(call);
    if (call === 'GET /plans/current') return server.current();
    if (call === 'POST /plans') return server.build();
    if (call === 'GET /profile/targets') return jsonResponse(200, targetsBody);
    if (call === 'GET /pantry/estimate') return jsonResponse(200, NO_ESTIMATE);
    if (call === 'GET /pantry/staples') return jsonResponse(200, { items: [] });
    if (call.endsWith('/grocery-preview')) return jsonResponse(200, previewBody(PLAN_ID));
    throw new Error(`Unexpected call: ${call}`);
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

const open = (Screen: () => React.JSX.Element | null) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: 0 }, queries: { retryDelay: 0, gcTime: 0 } } })}><Screen /></QueryClientProvider>);

async function startFirstPlan() {
  await open(PlanScreen);
  await fireEvent.press(await screen.findByText('Build my week'));
  await fireEvent.press(await screen.findByTestId('home-skip'));
}

describe('"Making your week"', () => {
  it('waits up to 90 seconds', () => {
    expect(BUILD_TIMEOUT_MS).toBe(90_000);
  });

  it('shows while the first plan is made, without a button for a second tap', async () => {
    let answer: (response: unknown) => void = () => undefined;
    server = { current: noPlan, build: () => new Promise((resolve) => { answer = resolve; }) };
    await startFirstPlan();
    expect(await screen.findByText('Making your week')).toBeTruthy();
    expect(screen.queryByTestId('plan-build')).toBeNull();

    answer(ready());
    expect(await screen.findByText('Review and approve')).toBeTruthy();
    expect(screen.queryByTestId('making-week')).toBeNull();
    expect(builds()).toBe(1);
  });

  it('shows in the sheet for a new plan too', async () => {
    let answer: (response: unknown) => void = () => undefined;
    server = { current: noPlan, build: () => new Promise((resolve) => { answer = resolve; }) };
    const onDone = jest.fn();
    const onClose = jest.fn();
    await open(() => <RemakeSheet current={planBody()} forHome onDone={onDone} onClose={onClose} />);
    await fireEvent.press(await screen.findByTestId('remake-confirm'));
    expect(await screen.findByText('Making your week')).toBeTruthy();
    expect(screen.queryByTestId('remake-confirm')).toBeNull();
    await fireEvent.press(screen.getByTestId('remake-sheet-x'));
    expect(onClose).not.toHaveBeenCalled();
    answer(jsonResponse(201, planBody({ id: NEW_ID })));
    await screen.findByTestId('remake-confirm');
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});

describe('errors', () => {
  it.each([
    [503, 'PLANNER_BUSY', 'Many people are making a plan'],
    [503, 'PLANNER_FAILED', "We couldn't make your week"],
    [503, 'PLANNER_TIMEOUT', 'This took too long'],
    [409, 'PLAN_RUNNING', 'We are still making your other plan'],
    [409, 'ANSWERS_CHANGED', 'Something changed while we made your week'],
  ])('%s %s: says what happened, and "Try again" makes the plan', async (status, code, title) => {
    server = { current: noPlan, build: () => jsonResponse(status, errorBody(code, 'API text')) };
    await startFirstPlan();
    expect(await screen.findByText(title)).toBeTruthy();
    server.build = ready;
    await fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByText('Review and approve')).toBeTruthy();
    expect(builds()).toBe(2);
  });

  it('the answer was lost but the plan was saved: "Try again" shows it and makes no second one', async () => {
    server = { current: noPlan, build: offline };
    await startFirstPlan();
    expect(await screen.findByText("Can't reach Eat2Goal")).toBeTruthy();
    server.current = () => jsonResponse(200, planBody());
    await fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByText('Review and approve')).toBeTruthy();
    expect(builds()).toBe(1);
  });

  it('the answer was lost and nothing was saved: "Try again" makes the plan', async () => {
    server = { current: noPlan, build: offline };
    await startFirstPlan();
    expect(await screen.findByText("Can't reach Eat2Goal")).toBeTruthy();
    server.build = ready;
    await fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByText('Review and approve')).toBeTruthy();
    expect(builds()).toBe(2);
  });

  it('in the sheet: a lost answer does not take the old draft for the new plan', async () => {
    server = { current: () => jsonResponse(200, planBody()), build: offline };
    const onDone = jest.fn();
    await open(() => <RemakeSheet current={planBody()} forHome onDone={onDone} onClose={jest.fn()} />);
    await fireEvent.press(await screen.findByTestId('remake-confirm'));
    expect(await screen.findByText("Can't reach Eat2Goal")).toBeTruthy();
    server.build = () => jsonResponse(201, planBody({ id: NEW_ID }));
    await fireEvent.press(screen.getByText('Try again'));
    await screen.findByText('Make new plan');
    expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ id: NEW_ID }));
    expect(builds()).toBe(2);
  });
});
