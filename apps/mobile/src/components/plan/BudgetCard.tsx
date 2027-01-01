import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { IndianRupee } from 'lucide-react-native';
import type { PriceCheck } from '@eat2goal/shared';
import { formatRs } from '../../lib/budgetRules';
import { budgetVerdict, rangeText } from '../../lib/priceText';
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
  /** Mark food at home, which takes it off the list. */
  onHome?: () => void;
  /** No week fits the budget: this is the lowest total we found. */
  lowestFound?: boolean;
  /** What the cost is. The Plan tab shows the food cost, the Grocery tab the total of the list. */
  label?: string;
  note?: string;
  /** Shows the cost as a range, and how it fits the budget. */
  prices?: PriceCheck;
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
  onHome,
  lowestFound = false,
  label = 'Estimated food cost',
  note = 'For the food you use. Shops sell full packs, so the bill can be higher.',
  prices,
  children,
}: BudgetCardProps) {
  const over = Math.round(costInr) - budgetInr;
  const isOver = over > 0;
  const verdict = prices ? budgetVerdict(costInr, prices, budgetInr) : null;
  const percent = Math.min(100, (costInr / budgetInr) * 100);
  return (
    <View style={styles.card} testID="budget-card">
      <View style={styles.row}>
        <IndianRupee size={22} color={isOver ? colors.accentText : colors.primary} strokeWidth={2} />
        <View style={styles.body}>
          <Text style={styles.label}>{label}</Text>
          <Text style={styles.value}>
            <Text testID="budget-cost">{prices ? rangeText(prices) : `About ${formatRs(Math.round(costInr))}`}</Text>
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
      {verdict ? (
        <Text style={[styles.over, verdict.state === 'within' && styles.within]} testID="budget-state">
          {verdict.text}
        </Text>
      ) : null}
      {isOver ? (
        <>
          {lowestFound ? (
            <Text style={text.body} testID="budget-no-fit">
              {`No plan fits your budget yet. Lowest total we found: ${formatRs(Math.round(costInr))}. We never lower your calories or protein to save money.`}
            </Text>
          ) : null}
          <Text style={styles.over} testID="budget-over">{`About ${formatRs(over)} over your weekly budget`}</Text>
          {onHome ? <Button title="Mark food at home" variant="secondary" onPress={onHome} disabled={disabled} testID="budget-home" /> : null}
          {onCheaper && !lowestFound ? (
            <Button title="Make a cheaper plan" variant="secondary" onPress={onCheaper} disabled={disabled} testID="budget-cheaper" />
          ) : null}
          <Button title={lowestFound ? 'Raise budget' : 'Change budget'} variant="secondary" onPress={onChange} disabled={disabled} testID="budget-change" />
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
  within: { color: colors.proteinText },
  link: { minHeight: sizes.touch, justifyContent: 'center', paddingHorizontal: spacing.xs },
  linkText: { fontFamily: fontFamily.bold, fontSize: fontSize.small, color: colors.primary },
});
