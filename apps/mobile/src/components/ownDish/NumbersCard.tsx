import { StyleSheet, Text, View } from 'react-native';
import type { OwnDishNumbers } from '@eat2goal/shared';
import { formatRs } from '../../lib/budgetRules';
import { allergenText } from '../../lib/foodChoices';
import { formatNumber } from '../../lib/format';
import { dietLabel } from '../../lib/ownDishService';
import { colors, fontFamily, fontSize, radius, spacing, text } from '../../theme/tokens';

/** One serving, as the server worked it out. `stale`: the user changed something, and the new numbers are on their way. */
export function NumbersCard({ numbers, stale }: { numbers: OwnDishNumbers; stale: boolean }) {
  const { nutrition: n, costPerServing, unpriced, allergens, mayContain } = numbers;
  const macros = [
    { id: 'kcal', value: formatNumber(n.kcal), label: 'kcal' },
    { id: 'protein', value: `${formatNumber(n.protein)} g`, label: 'protein' },
    { id: 'carbs', value: `${formatNumber(n.carbs)} g`, label: 'carbs' },
    { id: 'fat', value: `${formatNumber(n.fat)} g`, label: 'fat' },
  ];
  return (
    <View style={[styles.card, stale && styles.stale]} testID="own-numbers">
      <View style={styles.macros} accessible accessibilityLabel={`One serving: ${macros.map((m) => `${m.value} ${m.label}`).join(', ')}`}>
        {macros.map(({ id, value, label }) => (
          <View key={id} style={styles.macro}>
            <Text style={styles.value} testID={`own-${id}`}>
              {value}
            </Text>
            <Text style={styles.label}>{label}</Text>
          </View>
        ))}
      </View>
      <Text style={styles.line} testID="own-cost">{`About ${formatRs(Math.round(costPerServing))} for one serving`}</Text>
      {unpriced.length > 0 ? <Text style={text.small}>{`Without ${unpriced.join(', ')}: we have no price yet.`}</Text> : null}
      <Text style={styles.line} testID="own-diet">
        {dietLabel(numbers)}
      </Text>
      <Text style={styles.line} testID="own-allergens">
        {allergens.length > 0 ? `Contains: ${allergenText(allergens)}` : 'No allergens in the foods you listed'}
      </Text>
      {mayContain.length > 0 ? <Text style={styles.line} testID="own-may-contain">{`May contain, from masala: ${allergenText(mayContain)}`}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.card, padding: spacing.md, gap: 6 },
  stale: { opacity: 0.5 },
  macros: { flexDirection: 'row', marginBottom: 6 },
  macro: { flex: 1, alignItems: 'center' },
  value: { fontFamily: fontFamily.extrabold, fontSize: 17, color: colors.ink },
  label: { fontFamily: fontFamily.regular, fontSize: fontSize.caption, color: colors.inkSoft },
  line: { fontFamily: fontFamily.medium, fontSize: fontSize.small, color: colors.ink },
});
