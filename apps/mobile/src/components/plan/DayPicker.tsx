import { StyleSheet, Text, View } from 'react-native';
import type { PlanDayResponse } from '@eat2goal/shared';
import { PressableScale } from '../PressableScale';
import { WEEKDAY_LONG, WEEKDAY_SHORT, dayOfMonth } from '../../lib/planDates';
import { colors, fontFamily, fontSize, sizes } from '../../theme/tokens';

interface DayPickerProps {
  days: PlanDayResponse[];
  selected: string;
  onSelect: (date: string) => void;
}

/** The 7 days of the plan (mockup 15). The cells touch each other, so each is 48 px wide on a 360 px phone. */
export function DayPicker({ days, selected, onSelect }: DayPickerProps) {
  return (
    <View style={styles.row}>
      {days.map((day) => {
        const on = day.date === selected;
        return (
          <PressableScale
            key={day.date}
            testID={`day-${day.date}`}
            accessibilityRole="button"
            accessibilityLabel={`${WEEKDAY_LONG[day.weekday]} ${dayOfMonth(day.date)}`}
            accessibilityState={{ selected: on }}
            onPress={() => onSelect(day.date)}
            style={styles.cell}
          >
            <View style={[styles.pill, on ? styles.on : styles.off]}>
              <Text style={[styles.weekday, on && styles.textOn]}>{WEEKDAY_SHORT[day.weekday]}</Text>
              <Text style={[styles.date, on && styles.textOn]}>{dayOfMonth(day.date)}</Text>
            </View>
          </PressableScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', marginHorizontal: -8 },
  cell: { flex: 1, height: sizes.dayCell, paddingHorizontal: 2.5 },
  pill: { flex: 1, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  on: { backgroundColor: colors.primary, borderColor: colors.primary },
  off: { backgroundColor: colors.card, borderColor: colors.line },
  weekday: { fontFamily: fontFamily.medium, fontSize: fontSize.caption, color: colors.inkSoft },
  date: { fontFamily: fontFamily.extrabold, fontSize: 16, color: colors.ink },
  textOn: { color: colors.white },
});
