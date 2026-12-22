import { StyleSheet, Text, View } from 'react-native';
import type { MacroTargets, PlanDayResponse } from '@eat2goal/shared';
import { formatNumber } from '../../lib/format';
import { colors, fontFamily, fontSize, radius, spacing, text } from '../../theme/tokens';

interface MeterProps {
  label: string;
  value: number;
  target: number | undefined;
  unit: string;
  color: string;
}

function Meter({ label, value, target, unit, color }: MeterProps) {
  const percent = target ? Math.max(0, Math.min(100, (value / target) * 100)) : 0;
  return (
    <View style={styles.meter}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>
        {`${formatNumber(value)}${unit}`}
        {target ? <Text style={styles.target}>{` of ${formatNumber(target)}${unit}`}</Text> : null}
      </Text>
      {target ? (
        <View
          style={styles.track}
          accessibilityRole="progressbar"
          accessibilityLabel={label}
          accessibilityValue={{ min: 0, max: 100, now: Math.round(percent) }}
        >
          <View style={[styles.fill, { width: `${percent}%`, backgroundColor: color }]} />
        </View>
      ) : null}
    </View>
  );
}

/** Planned calories and protein of the day against the targets. Without targets, only the plan's numbers. */
export function DayTotals({ day, targets }: { day: PlanDayResponse; targets: MacroTargets | undefined }) {
  return (
    <View style={styles.card} testID="day-totals">
      <View style={styles.meters}>
        <Meter label="Calories" value={day.totals.kcal} target={targets?.calories} unit="" color={colors.primary} />
        <Meter label="Protein" value={day.totals.protein} target={targets?.protein} unit=" g" color={colors.protein} />
      </View>
      {day.treatKcal > 0 ? (
        <Text style={text.small}>{`Plus ${formatNumber(day.treatKcal)} kcal kept free for your treat meal`}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.cardLarge,
    paddingVertical: 14,
    paddingHorizontal: spacing.md,
    gap: spacing.xs,
  },
  meters: { flexDirection: 'row', gap: spacing.md },
  meter: { flex: 1, gap: 6 },
  label: { fontFamily: fontFamily.regular, fontSize: fontSize.caption, color: colors.inkSoft },
  value: { fontFamily: fontFamily.extrabold, fontSize: 16, color: colors.ink },
  target: { fontFamily: fontFamily.medium, fontSize: fontSize.small, color: colors.inkSoft },
  track: { height: 6, borderRadius: 6, backgroundColor: colors.track, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 6 },
});
