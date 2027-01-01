import { StyleSheet, Text, View } from 'react-native';
import type { GroceryListResponse } from '@eat2goal/shared';
import { formatRs } from '../../lib/budgetRules';
import { rangeText } from '../../lib/priceText';
import { PriceNotes } from './PriceNotes';
import { listForText, unpricedText } from '../../lib/groceryService';
import { colors, fontFamily, fontSize, radius, spacing, text } from '../../theme/tokens';

export const ESTIMATE_NOTE = 'Prices marked Estimate are our guesses. The real total comes from your grocery app.';

interface GrocerySummaryProps {
  list: GroceryListResponse;
  days: number;
}

/** The total cost card (mockup 19) when no budget is known. With a budget the list shows the BudgetCard. */
export function GrocerySummary({ list, days }: GrocerySummaryProps) {
  const unpriced = unpricedText(list.unpricedCount);
  const sure = !list.hasEstimates && list.unpricedCount === 0;

  return (
    <View style={styles.card} testID="grocery-summary">
      <Text style={text.small}>{listForText(days, list)}</Text>
      <View style={styles.totalRow}>
        <Text style={styles.totalLabel}>{sure && !list.prices ? 'Total' : 'Estimated'}</Text>
        <Text style={styles.total} testID="grocery-total">
          {list.prices ? rangeText(list.prices) : formatRs(Math.round(list.totalCostInr))}
        </Text>
      </View>
      {unpriced ? (
        <Text style={text.small} testID="unpriced-note">
          {unpriced}
        </Text>
      ) : null}
      {list.prices ? <PriceNotes prices={list.prices} /> : list.hasEstimates ? <Text style={styles.note}>{ESTIMATE_NOTE}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, padding: spacing.md, gap: spacing.xs },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  totalLabel: { fontFamily: fontFamily.medium, fontSize: fontSize.label, color: colors.inkSoft },
  total: { fontFamily: fontFamily.extrabold, fontSize: 22, color: colors.ink },
  note: { fontFamily: fontFamily.regular, fontSize: fontSize.caption, color: colors.inkSoft },
});
