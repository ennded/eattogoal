import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { ArrowLeftRight, Coffee, Cookie, Moon, Soup, X } from 'lucide-react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { leaveOutText, type MealType, type PlanMealResponse } from '@eat2goal/shared';
import { dietAlertText } from '../../lib/foodChoices';
import { formatNumber } from '../../lib/format';
import { isUnfit, isUnfitSide, mainMeal, mealKey } from '../../lib/planService';
import { colors, fontFamily, fontSize, goalTints, radius, sizes, spacing, text } from '../../theme/tokens';
import { Button } from '../Button';
import { PressableScale } from '../PressableScale';
import { AllergyNote } from './AllergyNote';
import { UnfitSide } from './UnfitSide';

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
  /** Shows the Swap button. One tap swaps. Not shown for a treat meal or an empty slot. */
  onSwap?: (meal: PlanMealResponse) => void;
  /** This card's swap is running: a spinner in place of the swap icon. */
  swapping?: boolean;
  /** Another action is running, so this Swap button waits. */
  swapDisabled?: boolean;
  /** "See more options": choose another dish from a list. */
  onOptions?: () => void;
  onAdd?: () => void;
  /** Takes out an added dish or fruit, or a side that does not fit the user. */
  onRemove?: (meal: PlanMealResponse) => void;
  /** Opens how to cook the dish. Only a recipe opens: not a treat, a side or an empty slot. */
  onOpen?: (meal: PlanMealResponse) => void;
  /** Makes a new plan. Shown under a dish that does not fit the user's diet, unless a swap can fix it. */
  onNewPlan?: () => void;
  /** Today of an approved plan: only a dish that no longer fits the user can be swapped or removed. */
  onlyUnfit?: boolean;
  /** This is the only dish of the plan that does not fit, so the API accepts a swap. */
  swapFixes?: boolean;
}

/** One meal slot of the day (mockup 15). An added protein side is listed under the dish of its slot. */
export function MealCard({ slot, meals, onSwap, swapping = false, swapDisabled = false, onOptions, onAdd, onRemove, onOpen, onNewPlan, onlyUnfit = false, swapFixes = false }: MealCardProps) {
  const { label, Icon, tint } = SLOTS[slot];
  const main = mainMeal(meals);
  const added = meals.filter((meal) => meal.isAdded);
  const unfitSides = onRemove ? meals.filter((meal) => meal !== main && isUnfitSide(meal)) : [];
  const extras = meals.filter((meal) => meal !== main && !meal.isAdded && !unfitSides.includes(meal));
  const canSwap = Boolean(onSwap && main && !main.isTreat && (!onlyUnfit || isUnfit(main)));
  const inactive = swapping || swapDisabled;
  const key = mealKey(main);
  const [firstKey] = useState(key);
  const canOpen = Boolean(onOpen && main && main.kind === 'recipe' && main.recipeId && !main.isTreat);

  // A side with its own Remove button needs no new plan.
  const dietAlert = meals.some((meal) => meal.dietAlert && !unfitSides.includes(meal));
  const swapHelps = canSwap && (swapFixes || onlyUnfit);
  // An unsafe dish of today has its own button. A new plan starts tomorrow, so it would not help today.
  const needsFix = dietAlert || (onlyUnfit && canSwap);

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
                <AllergyNote leaveOut={main.leaveOut} allergyAlert={main.allergyAlert} dietAlert={main.dietAlert} action={onlyUnfit && canSwap ? 'swap' : undefined} testID={`allergy-${slot}`} />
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
      {unfitSides.map((side) => (
        <UnfitSide key={side.foodId} side={side} onRemove={() => onRemove?.(side)} removing={swapping} disabled={inactive} testID={`remove-${side.foodId}`} />
      ))}
      {added.map((dish) => (
        <View key={dish.recipeId} style={styles.added} testID={`added-${dish.recipeId}`}>
          <PressableScale
            disabled={!onOpen || inactive}
            onPress={() => onOpen?.(dish)}
            accessibilityRole="button"
            accessibilityLabel={`${dish.name}, added to ${label.toLowerCase()}. ${allergyLabel(dish)}See how to cook it`}
            style={styles.addedBody}
          >
            <Text style={styles.addedName}>{`+ ${dish.name}`}</Text>
            <Text style={text.small}>{`${dish.homeMeasure}: ${formatNumber(dish.kcal)} kcal, ${formatNumber(dish.protein)} g protein`}</Text>
            <AllergyNote leaveOut={dish.leaveOut} allergyAlert={dish.allergyAlert} dietAlert={dish.dietAlert} />
          </PressableScale>
          {onRemove && (!onlyUnfit || isUnfit(dish)) ? (
            <PressableScale
              onPress={() => onRemove(dish)}
              disabled={inactive}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${dish.name}`}
              accessibilityState={{ disabled: inactive }}
              style={[styles.remove, inactive && styles.swapDisabled]}
              testID={`remove-${dish.recipeId}`}
            >
              <X size={18} color={colors.inkSoft} strokeWidth={2} />
            </PressableScale>
          ) : null}
        </View>
      ))}
      {onAdd || (onOptions && canSwap) ? (
        <View style={styles.links}>
          {onOptions && canSwap ? <LinkButton title="See more options" onPress={onOptions} disabled={inactive} testID={`options-${slot}`} /> : null}
          {onAdd ? <LinkButton title="Add a dish" onPress={onAdd} disabled={inactive} testID={`add-${slot}`} /> : null}
        </View>
      ) : null}
      {needsFix && (swapHelps || onNewPlan) ? (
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

/** A quiet button under the dish: the main button of the screen stays the only big one. */
function LinkButton({ title, onPress, disabled, testID }: { title: string; onPress: () => void; disabled: boolean; testID: string }) {
  return (
    <PressableScale onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityState={{ disabled }} style={[styles.link, disabled && styles.swapDisabled]} testID={testID}>
      <Text style={styles.linkText}>{title}</Text>
    </PressableScale>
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
  added: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderTopWidth: 1, borderTopColor: colors.track, paddingTop: spacing.xs },
  addedBody: { flex: 1, minHeight: sizes.touch, justifyContent: 'center' },
  addedName: { fontFamily: fontFamily.semibold, fontSize: fontSize.label, color: colors.ink },
  remove: { width: sizes.touch, height: sizes.touch, alignItems: 'center', justifyContent: 'center' },
  links: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: colors.track, marginBottom: -6 },
  link: { flex: 1, minHeight: sizes.touch, alignItems: 'center', justifyContent: 'center' },
  linkText: { fontFamily: fontFamily.bold, fontSize: fontSize.small, color: colors.primary },
});
