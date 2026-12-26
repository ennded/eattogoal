import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { IndianRupee } from 'lucide-react-native';
import { formatRs } from '../../lib/budgetRules';
import { colors, fontFamily, fontSize, radius, sizes, spacing, text } from '../../theme/tokens';
import { Button } from '../Button';
import { PressableScale } from '../PressableScale';

interface BudgetCardProps {
  costInr: number;
  budgetInr: number;
  disabled: boolean;
  onChange: () => void;
  /** Left out while a new draft already waits. */
  onCheaper?: () => void;
  /** What the cost is. The Plan tab shows the food cost, the Grocery tab the total of the list. */
  label?: string;
  note?: string;
  /** Extra lines under the note. */
  children?: ReactNode;
}

/** A cost of the week against the budget. Over budget: by how much, and the two things that help. */
export function BudgetCard({
  costInr,
  budgetInr,
  disabled,
  onChange,
  onCheaper,
  label = 'Estimated food cost',
  note = 'For the food you use. Shops sell full packs, so the bill can be higher.',
  children,
}: BudgetCardProps) {
  const over = Math.round(costInr) - budgetInr;
  const isOver = over > 0;
  const percent = Math.min(100, (costInr / budgetInr) * 100);
  return (
    <View style={styles.card} testID="budget-card">
      <View style={styles.row}>
        <IndianRupee size={22} color={isOver ? colors.accentText : colors.primary} strokeWidth={2} />
        <View style={styles.body}>
          <Text style={styles.label}>{label}</Text>
          <Text style={styles.value}>
            <Text testID="budget-cost">{`About ${formatRs(Math.round(costInr))}`}</Text>
            <Text style={styles.of}>{` of ${formatRs(budgetInr)}`}</Text>
          </Text>
        </View>
        {isOver ? null : (
          <PressableScale onPress={onChange} disabled={disabled} accessibilityRole="button" style={styles.link} testID="budget-change">
            <Text style={styles.linkText}>Change budget</Text>
          </PressableScale>
        )}
      </View>
      <View
        style={styles.track}
        accessibilityRole="progressbar"
        accessibilityLabel={`${label} against your budget`}
        accessibilityValue={{ min: 0, max: 100, now: Math.round(percent) }}
      >
        <View style={[styles.fill, { width: `${percent}%`, backgroundColor: isOver ? colors.accent : colors.primary }]} />
      </View>
      {isOver ? (
        <>
          <Text style={styles.over} testID="budget-over">{`About ${formatRs(over)} over your weekly budget`}</Text>
          {onCheaper ? (
            <Button title="Make a cheaper plan" variant="secondary" onPress={onCheaper} disabled={disabled} testID="budget-cheaper" />
          ) : null}
          <Button title="Change budget" variant="secondary" onPress={onChange} disabled={disabled} testID="budget-change" />
        </>
      ) : null}
      <Text style={text.small} testID="budget-note">
        {note}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.cardLarge,
    padding: spacing.md,
    gap: 10,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  body: { flex: 1, gap: 2 },
  label: { fontFamily: fontFamily.regular, fontSize: fontSize.caption, color: colors.inkSoft },
  value: { fontFamily: fontFamily.extrabold, fontSize: 16, color: colors.ink },
  of: { fontFamily: fontFamily.medium, fontSize: fontSize.small, color: colors.inkSoft },
  track: { height: 6, borderRadius: 6, backgroundColor: colors.track, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 6 },
  over: { fontFamily: fontFamily.bold, fontSize: fontSize.label, color: colors.accentText },
  link: { minHeight: sizes.touch, justifyContent: 'center', paddingHorizontal: spacing.xs },
  linkText: { fontFamily: fontFamily.bold, fontSize: fontSize.small, color: colors.primary },
});
