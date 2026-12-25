import { act, render, screen } from '@testing-library/react-native';
import * as Reanimated from 'react-native-reanimated';
import { FADE_MS, MOTION_MS, OpeningAnimation, STILL_MS } from '../src/components/OpeningAnimation';

const pass = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
const onDone = jest.fn();
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
});
afterEach(() => {
  jest.useRealTimers();
  jest.mocked(Reanimated.useReducedMotion).mockReturnValue(false);
});

describe('opening animation', () => {
  it('ends in under 2 seconds when the app is ready', async () => {
    expect(MOTION_MS + FADE_MS).toBeLessThan(2000);
    await render(<OpeningAnimation ready onDone={onDone} />);
    expect(screen.getByText('Eat2Goal')).toBeTruthy();
    await pass(MOTION_MS);
    expect(onDone).not.toHaveBeenCalled();
    await pass(FADE_MS);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('an app that is still loading keeps the picture, then opens at once', async () => {
    const view = await render(<OpeningAnimation ready={false} onDone={onDone} />);
    await pass(5000);
    expect(onDone).not.toHaveBeenCalled();
    await view.rerender(<OpeningAnimation ready onDone={onDone} />);
    await pass(FADE_MS);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('reduce motion: a short still picture', async () => {
    jest.mocked(Reanimated.useReducedMotion).mockReturnValue(true);
    await render(<OpeningAnimation ready onDone={onDone} />);
    await pass(STILL_MS);
    await pass(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
