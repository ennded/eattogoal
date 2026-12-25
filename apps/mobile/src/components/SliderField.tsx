import { useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Minus, Plus } from 'lucide-react-native';
import Slider from '@react-native-community/slider';
import { colors, fontFamily, radius } from '../theme/tokens';

interface SliderFieldProps {
  title: string;
  /** Accessible name, for example "Height (cm)". */
  ariaLabel: string;
  unit: string;
  /** undefined until the user has chosen a value: the card shows "—" and nothing is submitted. */
  value: number | undefined;
  min: number;
  max: number;
  minLabel: string;
  maxLabel: string;
  onChange: (value: number) => void;
  /** Slider step (default 1). */
  step?: number;
  /** Shows the value as text, for example "Rs 3,000". The unit is then not shown. */
  formatValue?: (value: number) => string;
  /** Adds round − and + buttons for exact values. Each tap moves the value by one slider step. */
  fineButtons?: boolean;
  /** Where the value starts when the user taps − or + before touching the slider. Default: the middle. */
  startAt?: number;
  /** Shown at the right of the title row, for example a unit switch (cm / ft). */
  titleRight?: ReactNode;
  /** Shown under the slider (helper line, note card). */
  children?: ReactNode;
}

const THUMB = 28;
const TRACK = 6;

/** White card with a title, the big value ("—" until touched) and a green slider (mockups 08 and 11). */
export function SliderField({
  title,
  ariaLabel,
  unit,
  value,
  min,
  max,
  minLabel,
  maxLabel,
  onChange,
  step = 1,
  formatValue,
  fineButtons = false,
  startAt,
  titleRight,
  children,
}: SliderFieldProps) {
  const hasValue = typeof value === 'number' && Number.isFinite(value);
  const middle = Math.round((min + max) / 2 / step) * step;
  /** A whole step inside the limits. */
  const toStep = (n: number) => Math.min(max, Math.max(min, Math.round(n / step) * step));
  const touched = useRef(false);
  const [width, setWidth] = useState(0);
  const nudge = (direction: -1 | 1) => {
    touched.current = true;
    const from = hasValue ? value : (startAt ?? middle) - direction * step;
    onChange(Math.min(max, Math.max(min, from + direction * step)));
  };

  // The slider is drawn by us (track, green fill, white thumb with a green border). The real slider sits on top,
  // invisible, and handles the touch, so dragging, tapping and TalkBack work as usual.
  const shown = hasValue ? value : middle;
  const fraction = max > min ? Math.min(1, Math.max(0, (shown - min) / (max - min))) : 0;
  const travel = Math.max(0, width - THUMB);
  const thumbLeft = fraction * travel;

  return (
    <View style={styles.card}>
      <View style={styles.titleRow}>
        <View style={styles.titleLeft}>
          <Text style={styles.title}>{title}</Text>
          {titleRight}
        </View>
        <Text style={[styles.value, { color: hasValue ? colors.ink : colors.muted }]} testID={`${ariaLabel}-value`}>
          {hasValue ? (formatValue ? formatValue(value) : value) : '—'}
          {unit && !formatValue ? <Text style={styles.unit}> {unit}</Text> : null}
        </Text>
      </View>
      <View style={styles.sliderRow}>
        {fineButtons ? (
          <NudgeButton kind="minus" label={ariaLabel} onPress={() => nudge(-1)} disabled={hasValue && value <= min} />
        ) : null}
        <View style={styles.sliderBox} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
          <View style={styles.track} pointerEvents="none">
            <View style={[styles.fill, { width: hasValue ? thumbLeft + THUMB / 2 : 0 }]} />
          </View>
          <View
            pointerEvents="none"
            testID={`${ariaLabel}-thumb`}
            style={[styles.thumb, { left: thumbLeft, borderColor: hasValue ? colors.primary : colors.muted }]}
          />
          <Slider
            // The slider forwards extra props to its native view, but its types do not list accessibilityLabel.
            {...({ accessibilityLabel: ariaLabel } as object)}
            testID={ariaLabel}
            style={styles.native}
            minimumValue={min}
            maximumValue={max}
            step={step}
            // Before the first touch the thumb rests in the middle but nothing is chosen yet.
            value={shown}
            minimumTrackTintColor="transparent"
            maximumTrackTintColor="transparent"
            thumbTintColor="transparent"
            onSlidingStart={() => {
              touched.current = true;
            }}
            onValueChange={(next) => {
              const rounded = toStep(next);
              // Ignore the thumb settling at its resting place; accept real moves (drag, tap, TalkBack steps).
              if (!touched.current && !hasValue && rounded === middle) return;
              touched.current = true;
              if (rounded !== value) onChange(rounded);
            }}
            // The number where the finger let go is the answer, even if a move event was dropped.
            onSlidingComplete={(next) => {
              if (toStep(next) !== value) onChange(toStep(next));
            }}
          />
        </View>
        {fineButtons ? (
          <NudgeButton kind="plus" label={ariaLabel} onPress={() => nudge(1)} disabled={hasValue && value >= max} />
        ) : null}
      </View>
      <View style={styles.labels}>
        <Text style={styles.label}>{minLabel}</Text>
        <Text style={styles.label}>{maxLabel}</Text>
      </View>
      {children}
    </View>
  );
}

function NudgeButton({ kind, label, onPress, disabled }: { kind: 'minus' | 'plus'; label: string; onPress: () => void; disabled: boolean }) {
  const Icon = kind === 'minus' ? Minus : Plus;
  return (
    <Pressable
      testID={`${label}-${kind}`}
      accessibilityRole="button"
      accessibilityLabel={`${kind === 'minus' ? 'Decrease' : 'Increase'} ${label}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.nudge, disabled && { opacity: 0.4 }]}
    >
      <Icon size={20} color={colors.ink} strokeWidth={2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  titleLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },
  sliderRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sliderBox: { flex: 1, height: 44, justifyContent: 'center' },
  track: {
    position: 'absolute',
    left: THUMB / 2,
    right: THUMB / 2,
    top: (44 - TRACK) / 2,
    height: TRACK,
    borderRadius: TRACK,
    backgroundColor: '#D5DED7',
    // The fill is wider than the visible track by half a thumb on the left, so it starts under the thumb centre.
    overflow: 'visible',
  },
  fill: { position: 'absolute', left: -THUMB / 2, height: TRACK, borderRadius: TRACK, backgroundColor: '#17734B' },
  thumb: {
    position: 'absolute',
    top: (44 - THUMB) / 2,
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    backgroundColor: colors.white,
    borderWidth: 2,
  },
  native: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, opacity: 1 },
  nudge: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.cardLarge,
    padding: 16,
    gap: 12,
  },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  title: { fontFamily: fontFamily.bold, fontSize: 15, color: colors.ink },
  value: { fontFamily: fontFamily.extrabold, fontSize: 28 },
  unit: { fontFamily: fontFamily.semibold, fontSize: 15, color: colors.inkSoft },
  labels: { flexDirection: 'row', justifyContent: 'space-between' },
  label: { fontFamily: fontFamily.regular, fontSize: 12, color: colors.inkSoft },
});
