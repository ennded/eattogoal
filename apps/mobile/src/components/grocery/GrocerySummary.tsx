import { StyleSheet, Text, View } from 'react-native';
import { CircleCheck, Info } from 'lucide-react-native';
import type { GroceryListResponse } from '@eat2goal/shared';
import { formatRs } from '../../lib/budgetRules';
import { budgetLine, unpricedText } from '../../lib/groceryService';
import { colors, fontFamily, fontSize, radius, spacing, text } from '../../theme/tokens';

interface GrocerySummaryProps {
  list: GroceryListResponse;
  /** undefined: the profile did not load, so only the budget line is hidden. */
  budgetInr: number | null | undefined;
  days: number;
}

/** The total cost card (mockup 19): "Estimated Rs X", the budget line, and items without a price. */
export function GrocerySummary({ list, budgetInr, days }: GrocerySummaryProps) {
  const budget = budgetLine(list, budgetInr);
  const unpriced = unpricedText(list.unpricedCount);
  const people = list.householdSize === 1 ? '1 person' : `${list.householdSize} people`;
  const sure = !list.hasEstimates && list.unpricedCount === 0;

  return (
    <View style={styles.card} testID="grocery-summary">
      <Text style={text.small}>{`For ${days} days, ${people}`}</Text>
      <View style={styles.totalRow}>
        <Text style={styles.totalLabel}>{sure ? 'Total' : 'Estimated'}</Text>
        <Text style={styles.total} testID="grocery-total">
          {formatRs(Math.round(list.totalCostInr))}
        </Text>
      </View>
      {budget ? (
        <View style={styles.line} testID="budget-line">
          {budget.over ? <Info size={16} color={colors.accentText} strokeWidth={2} /> : <CircleCheck size={16} color={colors.proteinText} strokeWidth={2} />}
          <Text style={[styles.lineText, { color: budget.over ? colors.accentText : colors.proteinText }]}>{budget.text}</Text>
        </View>
      ) : null}
      {/* With a budget line the count of items without a price is already in it. */}
      {unpriced && !budget ? (
        <Text style={text.small} testID="unpriced-note">
          {unpriced}
        </Text>
      ) : null}
      {list.hasEstimates ? (
        <Text style={styles.note}>Prices marked Estimate are our guesses. The real total comes from your grocery app.</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, padding: spacing.md, gap: spacing.xs },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  totalLabel: { fontFamily: fontFamily.medium, fontSize: fontSize.label, color: colors.inkSoft },
  total: { fontFamily: fontFamily.extrabold, fontSize: 22, color: colors.ink },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  lineText: { flex: 1, fontFamily: fontFamily.bold, fontSize: fontSize.small },
  note: { fontFamily: fontFamily.regular, fontSize: fontSize.caption, color: colors.inkSoft },
});
