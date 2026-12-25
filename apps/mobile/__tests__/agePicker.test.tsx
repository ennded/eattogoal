import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions } from 'react-native';
import { useState } from 'react';
import { AgePicker } from '../src/components/AgePicker';

const ROW = 44;
const onChange = jest.fn();
function Picker({ start }: { start?: number }) {
  const [age, setAge] = useState<number | undefined>(start);
  return (
    <AgePicker
      value={age}
      onChange={(next) => {
        onChange(next);
        setAge(next);
      }}
    />
  );
}
const wheel = () => screen.getByTestId('age-wheel');
const at = (age: number, off = 0) => ({ nativeEvent: { contentOffset: { x: 0, y: (age - 18) * ROW + off } } });
const last = () => onChange.mock.calls.at(-1)?.[0] as number | undefined;

const textSize = (fontScale: number) =>
  Dimensions.set({ window: { width: 393, height: 851, scale: 2.75, fontScale } });

beforeEach(() => {
  jest.clearAllMocks();
  textSize(1); // Jest's own phone uses double text size
});
afterEach(() => {
  jest.useRealTimers();
});

describe('age wheel', () => {
  it('snaps to whole rows, and the number it stops on is the value', async () => {
    await render(<Picker />);
    const scroll = screen.getByTestId('age-scroll');
    expect(scroll.props.snapToInterval).toBe(ROW);
    expect(scroll.props.nestedScrollEnabled).toBe(true);
    await fireEvent(scroll, 'scrollBeginDrag');
    await fireEvent.scroll(scroll, at(33));
    await fireEvent.scroll(scroll, at(34, 6)); // a little past 34
    await fireEvent(scroll, 'momentumScrollEnd');
    expect(last()).toBe(34);
    expect(wheel().props.accessibilityValue).toMatchObject({ now: 34, text: '34 years' });
  });

  it('a slow drag without momentum also stops on a number', async () => {
    jest.useFakeTimers();
    await render(<Picker start={30} />);
    const scroll = screen.getByTestId('age-scroll');
    await fireEvent(scroll, 'scrollBeginDrag');
    await fireEvent.scroll(scroll, at(31, -10));
    await fireEvent(scroll, 'scrollEndDrag');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(200);
    });
    expect(last()).toBe(31);
  });

  it('choosing nothing is not an answer, and moving by code never changes the value', async () => {
    await render(<Picker />);
    expect(wheel().props.accessibilityValue).toEqual({ text: 'Not set' });
    await fireEvent.scroll(screen.getByTestId('age-scroll'), at(50));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('stays inside 18 to 120', async () => {
    await render(<Picker start={19} />);
    const scroll = screen.getByTestId('age-scroll');
    await fireEvent(scroll, 'scrollBeginDrag');
    await fireEvent.scroll(scroll, at(10));
    expect(last()).toBe(18);
    await fireEvent.scroll(scroll, at(130));
    expect(last()).toBe(120);
  });

  it('TalkBack: one adjustable control that goes up, down and opens typing', async () => {
    await render(<Picker />);
    expect(wheel().props.accessibilityRole).toBe('adjustable');
    const act1 = (actionName: string) => fireEvent(wheel(), 'accessibilityAction', { nativeEvent: { actionName } });
    await act1('increment'); // from "not set" to the number that is shown
    expect(last()).toBe(27);
    await act1('increment');
    expect(last()).toBe(28);
    await act1('decrement');
    expect(last()).toBe(27);
    await act1('activate');
    expect(screen.getByTestId('age-input')).toBeTruthy();
  });

  it('large text: taller rows, and it still snaps to them', async () => {
    textSize(2);
    await render(<Picker start={18} />);
    const scroll = screen.getByTestId('age-scroll');
    expect(scroll.props.snapToInterval).toBe(88);
    await fireEvent(scroll, 'scrollBeginDrag');
    await fireEvent.scroll(scroll, { nativeEvent: { contentOffset: { x: 0, y: 88 * 4 } } });
    await fireEvent(scroll, 'momentumScrollEnd');
    expect(last()).toBe(22);
  });
});
