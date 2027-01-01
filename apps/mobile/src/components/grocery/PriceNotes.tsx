import { StyleSheet, Text, View } from 'react-native';
import type { PriceCheck } from '@eat2goal/shared';
import { oldestPriceText, samplePriceText } from '../../lib/priceText';
import { colors, fontFamily, fontSize, spacing, text } from '../../theme/tokens';

/** How far the prices behind the total can be trusted. */
export function PriceNotes({ prices }: { prices: PriceCheck }) {
  if (prices.pricedCount === 0) return null;
  const sample = samplePriceText(prices);
  const oldest = oldestPriceText(prices);
  return (
    <View style={styles.notes} testID="price-notes">
      {sample ? (
        <Text style={styles.sample} testID="sample-prices">
          {sample}
        </Text>
      ) : null}
      <Text style={text.small}>{`${oldest ? `${oldest}. ` : ''}Your shop may differ.`}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  notes: { gap: spacing.xxs },
  sample: { fontFamily: fontFamily.semibold, fontSize: fontSize.small, color: colors.accentText },
});
