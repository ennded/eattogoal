import { StyleSheet, Text, View } from 'react-native';
import { Coffee, Cookie, Moon, Soup } from 'lucide-react-native';
import type { MealType, PlanMealResponse } from '@eat2goal/shared';
import { formatNumber } from '../../lib/format';
import { colors, fontFamily, fontSize, goalTints, radius, spacing, text } from '../../theme/tokens';

const SLOTS: Record<MealType, { label: string; Icon: typeof Coffee; tint: { bg: string; ink: string } }> = {
  breakfast: { label: 'Breakfast', Icon: Coffee, tint: goalTints.gain },
  lunch: { label: 'Lunch', Icon: Soup, tint: goalTints.lose },
  snack: { label: 'Snack', Icon: Cookie, tint: goalTints.budget },
  dinner: { label: 'Dinner', Icon: Moon, tint: goalTints.build_muscle },
};

/** One meal slot of the day (mockup 15). An added protein side is listed under the dish of its slot. */
export function MealCard({ slot, meals }: { slot: MealType; meals: PlanMealResponse[] }) {
  const { label, Icon, tint } = SLOTS[slot];
  const main = meals.find((meal) => meal.kind !== 'side') ?? meals[0];
  const extras = meals.filter((meal) => meal !== main);

  return (
    <View style={styles.card} testID={`meal-${slot}`}>
      <View style={[styles.tile, { backgroundColor: tint.bg }]}>
        <Icon size={28} color={tint.ink} strokeWidth={2} />
      </View>
      <View style={styles.body}>
        <Text style={styles.slot}>{label}</Text>
        {main ? (
          <>
            <Text style={styles.name}>{main.name}</Text>
            <Text style={text.small}>{main.homeMeasure}</Text>
            {main.isTreat ? (
              <Text style={styles.numbers}>{`About ${formatNumber(main.kcal)} kcal`}</Text>
            ) : (
              <Text style={styles.numbers}>
                {`${formatNumber(main.kcal)} kcal  `}
                <Text style={styles.protein}>{`${formatNumber(main.protein)} g protein`}</Text>
              </Text>
            )}
          </>
        ) : (
          <Text style={text.small}>We found no recipe for this meal that fits your choices.</Text>
        )}
        {extras.map((side) => (
          <Text key={side.foodId ?? side.name} style={styles.side}>
            {`+ ${side.homeMeasure}: ${formatNumber(side.kcal)} kcal, ${formatNumber(side.protein)} g protein`}
          </Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: 10,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.card,
  },
  tile: { width: 72, height: 72, borderRadius: radius.input, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, gap: 2 },
  slot: { fontFamily: fontFamily.regular, fontSize: fontSize.caption, color: colors.inkSoft },
  name: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
  numbers: { fontFamily: fontFamily.semibold, fontSize: fontSize.small, color: colors.ink },
  protein: { color: colors.proteinText },
  side: { fontFamily: fontFamily.medium, fontSize: fontSize.small, color: colors.inkSoft, marginTop: 4 },
});
