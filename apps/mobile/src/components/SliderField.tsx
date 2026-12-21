import { useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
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
}

/** White card with a title, the big value ("—" until touched) and a green slider (mockups 08 and 11). */
export function SliderField({ title, ariaLabel, unit, value, min, max, minLabel, maxLabel, onChange }: SliderFieldProps) {
  const hasValue = typeof value === 'number' && Number.isFinite(value);
  const middle = Math.round((min + max) / 2);
  const touched = useRef(false);

  return (
    <View style={styles.card}>
      <View style={styles.titleRow}>
        <Text style={styles.title}>{title}</Text>
        <Text style={[styles.value, { color: hasValue ? colors.ink : colors.muted }]} testID={`${ariaLabel}-value`}>
          {hasValue ? value : '—'}
          <Text style={styles.unit}> {unit}</Text>
        </Text>
      </View>
      <Slider
        // The slider forwards extra props to its native view, but its types do not list accessibilityLabel.
        {...({ accessibilityLabel: ariaLabel } as object)}
        testID={ariaLabel}
        minimumValue={min}
        maximumValue={max}
        step={1}
        // Before the first touch the thumb rests in the middle but nothing is chosen yet.
        value={hasValue ? value : middle}
        minimumTrackTintColor={hasValue ? colors.primary : colors.line}
        maximumTrackTintColor={colors.line}
        thumbTintColor={hasValue ? colors.primary : colors.inkSoft}
        onSlidingStart={() => {
          touched.current = true;
        }}
        onValueChange={(next) => {
          const rounded = Math.round(next);
          // Ignore the thumb settling at its resting place; accept real moves (drag, tap, TalkBack steps).
          if (!touched.current && !hasValue && rounded === middle) return;
          touched.current = true;
          onChange(rounded);
        }}
      />
      <View style={styles.labels}>
        <Text style={styles.label}>{minLabel}</Text>
        <Text style={styles.label}>{maxLabel}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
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
