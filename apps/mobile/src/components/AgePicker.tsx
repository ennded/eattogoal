import { memo, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type AccessibilityActionEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { colors, fontFamily, radius, text } from '../theme/tokens';

export const MIN_AGE = 18;
export const MAX_AGE = 120;
const FALLBACK_AGE = 27;
const AGES = Array.from({ length: MAX_AGE - MIN_AGE + 1 }, (_, i) => MIN_AGE + i);

const ROW = 44;
/** Card height of mockup 07: the number, one full neighbour on each side, and most of the next one. */
const HEIGHT = 196;
/** After a slow drag Android sends no "scroll ended" event. Then this long without a new scroll means it stopped. */
const SETTLE_MS = 120;

interface AgePickerProps {
  value: number | undefined;
  onChange: (age: number | undefined) => void;
}

const clampAge = (n: number) => Math.min(Math.max(Math.round(n), MIN_AGE), MAX_AGE);

/** One number of the wheel. Bigger and darker near the middle. */
const Row = memo(function Row({ age, distance, chosen, height, onPress }: { age: number; distance: number; chosen: boolean; height: number; onPress: (age: number) => void }) {
  const look = distance === 0 ? (chosen ? styles.center : styles.centerEmpty) : distance === 1 ? styles.near : styles.far;
  return (
    <Pressable onPress={() => onPress(age)} style={[styles.row, { height }]} testID={`age-row-${age}`}>
      <Text style={look}>{age}</Text>
    </Pressable>
  );
});

/**
 * Age card (mockup 07): a wheel that always stops exactly on a number. Tap a number to go to it, or tap the middle one
 * to type. The number in the middle is the answer as soon as the user has moved the wheel.
 * TalkBack reads it as one control: swipe up or down changes the age, double tap types it.
 */
export function AgePicker({ value, onChange }: AgePickerProps) {
  // The rows grow with the phone's text size, so big numbers never touch each other.
  const { fontScale } = useWindowDimensions();
  const scale = Math.max(1, fontScale);
  const row = Math.round(ROW * scale);
  const height = Math.round(HEIGHT * Math.min(scale, 1.5));

  const hasValue = typeof value === 'number' && Number.isFinite(value);
  const outOfRange = hasValue && (value < MIN_AGE || value > MAX_AGE);
  const middle = clampAge(hasValue ? value : FALLBACK_AGE);

  const wheel = useRef<ComponentRef<typeof ScrollView>>(null);
  const offset = useRef((middle - MIN_AGE) * row);
  // True from the user's touch until the wheel stands still. Only then may scrolling change the answer.
  const byHand = useRef(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [typing, setTyping] = useState(false);
  // A typed age that is not allowed stays visible with its error; the wheel cannot show it.
  const showInput = typing || outOfRange;

  const ageAt = (y: number) => clampAge(MIN_AGE + y / row);

  // Typed, tapped, changed with TalkBack, or a new text size: move the wheel to the answer.
  useEffect(() => {
    if (byHand.current) return;
    const y = (middle - MIN_AGE) * row;
    if (Math.abs(offset.current - y) < 1) return;
    offset.current = y;
    wheel.current?.scrollTo({ y, animated: true });
  }, [middle, row]);
  useEffect(() => () => clearTimeout(settleTimer.current), []);

  function choose(age: number) {
    if (age === value) return;
    void Haptics.selectionAsync().catch(() => undefined);
    onChange(age);
  }

  function settle() {
    clearTimeout(settleTimer.current);
    if (!byHand.current) return;
    byHand.current = false;
    const age = ageAt(offset.current);
    const y = (age - MIN_AGE) * row;
    if (Math.abs(offset.current - y) >= 1) wheel.current?.scrollTo({ y, animated: true });
    offset.current = y;
    choose(age);
  }
  function settleSoon() {
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(settle, SETTLE_MS);
  }

  function onScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    if (!byHand.current) return;
    offset.current = event.nativeEvent.contentOffset.y;
    choose(ageAt(offset.current));
  }

  function onRowPress(age: number) {
    if (age === middle) setTyping(true);
    else choose(age);
  }

  function onAccessibilityAction(event: AccessibilityActionEvent) {
    const { actionName } = event.nativeEvent;
    if (actionName === 'activate') setTyping(true);
    // From "not set", the first step picks the number that is shown.
    else if (!hasValue) choose(middle);
    else choose(clampAge(value + (actionName === 'increment' ? 1 : -1)));
  }

  return (
    <View style={styles.wrap}>
      <View style={[styles.card, { height }]}>
        <View style={[styles.band, { height: row + 4, marginTop: -(row + 4) / 2 }]} />
        <View
          testID="age-wheel"
          accessible={!showInput}
          accessibilityRole="adjustable"
          accessibilityLabel="Age"
          accessibilityHint="Swipe up or down to change it. Double tap to type it."
          accessibilityValue={hasValue ? { min: MIN_AGE, max: MAX_AGE, now: middle, text: `${middle} years` } : { text: 'Not set' }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, { name: 'activate' }]}
          onAccessibilityAction={onAccessibilityAction}
          style={styles.wheel}
        >
          <ScrollView
            ref={wheel}
            testID="age-scroll"
            // The page around it scrolls too: a drag that starts here belongs to the wheel.
            nestedScrollEnabled
            showsVerticalScrollIndicator={false}
            overScrollMode="never"
            snapToInterval={row}
            decelerationRate="fast"
            scrollEventThrottle={16}
            keyboardShouldPersistTaps="handled"
            contentOffset={{ x: 0, y: (middle - MIN_AGE) * row }}
            contentContainerStyle={{ paddingVertical: (height - 2 - row) / 2 }}
            onScrollBeginDrag={() => {
              clearTimeout(settleTimer.current);
              byHand.current = true;
              setTyping(false);
            }}
            onScroll={onScroll}
            onScrollEndDrag={settleSoon}
            onMomentumScrollBegin={() => clearTimeout(settleTimer.current)}
            onMomentumScrollEnd={settle}
          >
            {AGES.map((age) => (
              <Row key={age} age={age} distance={Math.min(Math.abs(age - middle), 2)} chosen={hasValue} height={row} onPress={onRowPress} />
            ))}
          </ScrollView>
        </View>
        {showInput ? (
          <View style={[styles.inputRow, { height: row, marginTop: -row / 2 }]}>
            <TextInput
              accessibilityLabel="Age"
              testID="age-input"
              value={hasValue ? String(value) : ''}
              onChangeText={(input) => {
                const digits = input.replace(/\D/g, '').slice(0, 3);
                onChange(digits === '' ? undefined : Number(digits));
              }}
              onBlur={() => setTyping(false)}
              autoFocus={typing}
              selectTextOnFocus
              placeholder={String(FALLBACK_AGE)}
              placeholderTextColor={colors.muted}
              keyboardType="number-pad"
              inputMode="numeric"
              maxLength={3}
              selectionColor={colors.primary}
              style={styles.input}
            />
          </View>
        ) : null}
        <Text style={[styles.years, { height: row, lineHeight: row, marginTop: -row / 2 }]} importantForAccessibility="no" accessibilityElementsHidden>
          years
        </Text>
      </View>
      <Text style={[text.small, styles.hint]}>Scroll to your age, or tap the number to type it.</Text>
    </View>
  );
}

const number = { fontFamily: fontFamily.extrabold, fontSize: 32, color: colors.ink } as const;

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.cardLarge,
    overflow: 'hidden',
  },
  band: {
    position: 'absolute',
    left: 16,
    right: 16,
    top: '50%',
    backgroundColor: colors.primaryTint,
    borderRadius: radius.input,
  },
  wheel: { flex: 1 },
  row: { alignItems: 'center', justifyContent: 'center' },
  center: number,
  centerEmpty: { ...number, color: colors.muted },
  near: { fontFamily: fontFamily.regular, fontSize: 20, color: colors.inkSoft },
  far: { fontFamily: fontFamily.regular, fontSize: 16, color: colors.muted },
  // Covers the wheel's middle number while typing.
  inputRow: { position: 'absolute', top: '50%', left: '28%', right: '28%', backgroundColor: colors.primaryTint, justifyContent: 'center' },
  input: { ...number, padding: 0, textAlign: 'center' },
  years: {
    position: 'absolute',
    top: '50%',
    left: '66%',
    pointerEvents: 'none',
    fontFamily: fontFamily.semibold,
    fontSize: 15,
    color: colors.inkSoft,
  },
  hint: { textAlign: 'center' },
});
