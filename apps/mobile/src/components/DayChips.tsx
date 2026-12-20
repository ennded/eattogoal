import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { colors, fontFamily, radius } from '../theme/tokens';

const DAYS = [1, 2, 3, 4, 5, 6, 7];

interface DayChipsProps {
  value: number | undefined;
  onChange: (days: number) => void;
}

/** Workout days a week: seven 44 px chips (1 to 7) and a "No workouts" chip for 0 (mockup 09). */
export function DayChips({ value, onChange }: DayChipsProps) {
  function pick(days: number) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    onChange(days);
  }
  return (
    <View style={styles.wrapper} accessibilityLabel="Workout days a week">
      <View style={styles.row}>
        {DAYS.map((n) => (
          <Pressable
            key={n}
            testID={`days-${n}`}
            accessibilityRole="button"
            accessibilityLabel={`${n} ${n === 1 ? 'day' : 'days'}`}
            accessibilityState={{ selected: value === n }}
            onPress={() => pick(n)}
            style={[styles.chip, value === n ? styles.on : styles.off]}
          >
            <Text style={[styles.chipText, value === n ? styles.chipTextOn : styles.chipTextOff]}>{n}</Text>
          </Pressable>
        ))}
      </View>
      <Pressable
        testID="days-0"
        accessibilityRole="button"
        accessibilityLabel="No workouts"
        accessibilityState={{ selected: value === 0 }}
        onPress={() => pick(0)}
        style={[styles.none, value === 0 ? styles.on : styles.off]}
      >
        <Text style={[styles.noneText, { color: value === 0 ? colors.white : colors.ink }]}>No workouts</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: 8, alignItems: 'flex-start' },
  row: { flexDirection: 'row', gap: 6, alignSelf: 'stretch' },
  chip: { flex: 1, height: 44, borderRadius: radius.input, alignItems: 'center', justifyContent: 'center' },
  none: { height: 44, minWidth: 44, borderRadius: radius.pill, paddingHorizontal: 14, justifyContent: 'center' },
  on: { backgroundColor: colors.primary },
  off: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
  chipText: { fontSize: 15 },
  chipTextOn: { fontFamily: fontFamily.extrabold, color: colors.white },
  chipTextOff: { fontFamily: fontFamily.semibold, color: colors.ink },
  noneText: { fontFamily: fontFamily.semibold, fontSize: 14 },
});
