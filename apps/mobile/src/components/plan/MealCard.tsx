import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { ArrowLeftRight, Coffee, Cookie, Moon, Soup } from 'lucide-react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { leaveOutText, type MealType, type PlanMealResponse } from '@eat2goal/shared';
import { dietAlertText } from '../../lib/foodChoices';
import { formatNumber } from '../../lib/format';
import { mainMeal, mealKey } from '../../lib/planService';
import { colors, fontFamily, fontSize, goalTints, radius, sizes, spacing, text } from '../../theme/tokens';
import { Button } from '../Button';
import { PressableScale } from '../PressableScale';
import { AllergyNote } from './AllergyNote';

export const SLOTS: Record<MealType, { label: string; Icon: typeof Coffee; tint: { bg: string; ink: string } }> = {
  breakfast: { label: 'Breakfast', Icon: Coffee, tint: goalTints.gain },
  lunch: { label: 'Lunch', Icon: Soup, tint: goalTints.lose },
  snack: { label: 'Snack', Icon: Cookie, tint: goalTints.budget },
  dinner: { label: 'Dinner', Icon: Moon, tint: goalTints.build_muscle },
};

/** The same warning for a screen reader, which reads the card as one button. */
const allergyLabel = ({ leaveOut, allergyAlert, dietAlert }: PlanMealResponse) =>
  allergyAlert?.length ? 'Not safe for your allergy. ' : dietAlert ? `${dietAlertText(dietAlert)}. ` : leaveOut?.length ? `${leaveOutText(leaveOut)}. ` : '';

interface MealCardProps {
  slot: MealType;
  meals: PlanMealResponse[];
  /** Shows the Swap button (draft plans only). Not shown for a treat meal or an empty slot. */
  onSwap?: (meal: PlanMealResponse) => void;
  /** This card's swap is running: a spinner in place of the swap icon. */
  swapping?: boolean;
  /** Another action is running, so this Swap button waits. */
  swapDisabled?: boolean;
  /** Opens how to cook the dish. Only a recipe opens: not a treat, a side or an empty slot. */
  onOpen?: (meal: PlanMealResponse) => void;
  /** Makes a new plan. Shown under a dish that does not fit the user's diet, unless a swap can fix it. */
  onNewPlan?: () => void;
  /** This is the only dish of the plan that does not fit, so the API accepts a swap. */
  swapFixes?: boolean;
}

/** One meal slot of the day (mockup 15). An added protein side is listed under the dish of its slot. */
export function MealCard({ slot, meals, onSwap, swapping = false, swapDisabled = false, onOpen, onNewPlan, swapFixes = false }: MealCardProps) {
  const { label, Icon, tint } = SLOTS[slot];
  const main = mainMeal(meals);
  const extras = meals.filter((meal) => meal !== main);
  const canSwap = Boolean(onSwap && main && !main.isTreat);
  const inactive = swapping || swapDisabled;
  const key = mealKey(main);
  const [firstKey] = useState(key);
  const canOpen = Boolean(onOpen && main && main.kind === 'recipe' && main.recipeId && !main.isTreat);

  const dietAlert = meals.some((meal) => meal.dietAlert);
  const swapHelps = canSwap && swapFixes;

  return (
    <View style={styles.card} testID={`meal-${slot}`}>
      <View style={styles.row}>
        {/* The tile and text open the recipe. The Swap button is a separate button next to it. */}
        <PressableScale
          disabled={!canOpen || swapping}
          onPress={() => main && onOpen?.(main)}
          accessibilityRole={canOpen ? 'button' : undefined}
          accessibilityLabel={canOpen && main ? `${main.name}, ${label.toLowerCase()}. ${allergyLabel(main)}See how to cook it` : undefined}
          style={styles.open}
          testID={`open-${slot}`}
        >
          <View style={[styles.tile, { backgroundColor: tint.bg }]}>
            <Icon size={28} color={tint.ink} strokeWidth={2} />
          </View>
          {/* A new dish fades in after a swap. No animation on the first view. */}
          <Animated.View key={key} entering={key === firstKey ? undefined : FadeIn.duration(260)} style={styles.body}>
            <Text style={styles.slot}>{label}</Text>
            {main ? (
              <>
                <Text style={styles.name}>{main.name}</Text>
                <Text style={text.small}>{main.homeMeasure}</Text>
                <AllergyNote leaveOut={main.leaveOut} allergyAlert={main.allergyAlert} dietAlert={main.dietAlert} testID={`allergy-${slot}`} />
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
              <View key={side.foodId ?? side.name}>
                <Text style={styles.side}>
                  {`+ ${side.homeMeasure}: ${formatNumber(side.kcal)} kcal, ${formatNumber(side.protein)} g protein`}
                </Text>
                <AllergyNote allergyAlert={side.allergyAlert} dietAlert={side.dietAlert} />
              </View>
            ))}
          </Animated.View>
        </PressableScale>
        {canSwap && main && onSwap ? (
          <PressableScale
            testID={`swap-${slot}`}
            accessibilityRole="button"
            accessibilityLabel={`Swap ${label.toLowerCase()}`}
            accessibilityState={{ disabled: inactive, busy: swapping }}
            disabled={inactive}
            hitSlop={4}
            onPress={() => onSwap(main)}
            style={[styles.swap, swapDisabled && !swapping && styles.swapDisabled]}
          >
            {swapping ? (
              <ActivityIndicator color={colors.primary} testID={`swap-${slot}-loading`} />
            ) : (
              <ArrowLeftRight size={20} color={colors.primary} strokeWidth={2} />
            )}
          </PressableScale>
        ) : null}
      </View>
      {dietAlert && (swapHelps || onNewPlan) ? (
        <Button
          title={swapHelps ? 'Swap this dish' : 'Make a new plan'}
          variant="secondary"
          onPress={() => (swapHelps && main ? onSwap?.(main) : onNewPlan?.())}
          disabled={inactive}
          testID={`fix-${slot}`}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
    padding: 10,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.card,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  open: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: sizes.touchLarge },
  tile: { width: 72, height: 72, borderRadius: radius.input, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, gap: 2 },
  slot: { fontFamily: fontFamily.regular, fontSize: fontSize.caption, color: colors.inkSoft },
  name: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
  numbers: { fontFamily: fontFamily.semibold, fontSize: fontSize.small, color: colors.ink },
  protein: { color: colors.proteinText },
  side: { fontFamily: fontFamily.medium, fontSize: fontSize.small, color: colors.inkSoft, marginTop: 4 },
  swap: {
    width: sizes.touchLarge,
    height: sizes.touchLarge,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swapDisabled: { opacity: 0.45 },
});
