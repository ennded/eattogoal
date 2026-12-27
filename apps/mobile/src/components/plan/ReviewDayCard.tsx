import { Fragment, memo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { ArrowLeftRight, CircleAlert } from 'lucide-react-native';
import { leaveOutText, mealTypeSchema, type MealType, type PlanDayResponse, type PlanMealResponse } from '@eat2goal/shared';
import { allergenText, dietAlertText } from '../../lib/foodChoices';
import { formatNumber } from '../../lib/format';
import { missText } from '../../lib/planAdvice';
import { WEEKDAY_LONG, dateLabel } from '../../lib/planDates';
import { isUnfit, isUnfitSide, mainMeal } from '../../lib/planService';
import { colors, fontFamily, fontSize, radius, sizes, spacing, text } from '../../theme/tokens';
import { SLOTS } from './MealCard';
import { UnfitSide } from './UnfitSide';

type MealHandler = (date: string, slot: MealType, meal: PlanMealResponse) => void;

interface ReviewDayCardProps {
  day: PlanDayResponse;
  /** In place of "Tuesday, 8 Dec". */
  title?: string;
  note?: string;
  /** Left out for a day that cannot be changed. */
  onSwap?: MealHandler;
  /** Takes out a side that does not fit the user. Left out for a day that cannot be changed. */
  onRemove?: MealHandler;
  /** Today of an approved plan: only a dish that no longer fits the user can be swapped. */
  onlyUnfit?: boolean;
  /** A tap on a dish. */
  onOpen?: MealHandler;
  openHint: string;
  /** The meal of this day that is changing. */
  changing?: MealType | null;
  disabled?: boolean;
  testID: string;
}

/** The red line under a dish that is not right for this user. */
function alertOf({ allergyAlert, dietAlert }: PlanMealResponse): string | null {
  if (allergyAlert?.length) return `Not safe for your allergy (${allergenText(allergyAlert).toLowerCase()}). Please do not eat this.`;
  return dietAlert ? dietAlertText(dietAlert) : null;
}

/** One day in a short list: each meal on a line, and the day's calories and protein. Drawn again only when it changes. */
export const ReviewDayCard = memo(function ReviewDayCard({ day, title, note, onSwap, onRemove, onlyUnfit = false, onOpen, openHint, changing, disabled = false, testID }: ReviewDayCardProps) {
  const misses = day.misses ?? [];
  const missed = misses.length > 0 || !day.checkPassed;
  return (
    <View style={[styles.card, missed && styles.cardMissed]} testID={testID}>
      <View style={styles.header}>
        <Text style={styles.title} accessibilityRole="header">
          {title ?? `${WEEKDAY_LONG[day.weekday]}, ${dateLabel(day.date)}`}
        </Text>
        <Text style={styles.total}>{`${formatNumber(day.totals.kcal)} kcal · ${formatNumber(day.totals.protein)} g protein`}</Text>
      </View>
      {note ? <Text style={text.small}>{note}</Text> : null}
      {missed ? (
        <View style={styles.miss} testID={`${testID}-miss`}>
          <CircleAlert size={16} color={colors.accentText} strokeWidth={2} />
          <Text style={styles.missText}>{misses.length > 0 ? `This day ${misses.map(missText).join(', and ')}.` : 'This day does not fully meet your targets.'}</Text>
        </View>
      ) : null}
      {mealTypeSchema.options.map((slot) => {
        const meals = day.meals.filter((meal) => meal.slot === slot);
        const main = mainMeal(meals);
        const unfitSides = onRemove ? meals.filter((meal) => meal !== main && isUnfitSide(meal)) : [];
        const extras = meals.filter((meal) => meal !== main && !unfitSides.includes(meal));
        const { label, Icon, tint } = SLOTS[slot];
        const canOpen = Boolean(onOpen && main?.kind === 'recipe');
        const alerts = [...new Set(meals.flatMap((meal) => (unfitSides.includes(meal) ? [] : (alertOf(meal) ?? []))))];
        return (
          <Fragment key={slot}>
            <View style={styles.row}>
              <Pressable
                disabled={!canOpen || disabled}
                onPress={() => main && onOpen?.(day.date, slot, main)}
                android_ripple={{ color: colors.primaryTint }}
                accessibilityRole={canOpen ? 'button' : undefined}
                accessibilityLabel={`${label}: ${main?.name ?? 'no dish'}. ${[...alerts, ...(canOpen ? [openHint] : [])].join('. ')}`}
                style={styles.open}
                testID={`${testID}-${slot}`}
              >
                <View style={[styles.tile, { backgroundColor: tint.bg }]}>
                  <Icon size={18} color={tint.ink} strokeWidth={2} />
                </View>
                <View style={styles.body}>
                  <Text style={styles.name}>{main?.name ?? 'No dish found'}</Text>
                  {extras.map((extra) => (
                    <Text key={extra.recipeId ?? extra.foodId ?? extra.name} style={text.small}>{`+ ${extra.isAdded ? `${extra.name}, ` : ''}${extra.homeMeasure}`}</Text>
                  ))}
                  {main?.leaveOut?.length ? <Text style={styles.leaveOut}>{leaveOutText(main.leaveOut)}</Text> : null}
                  {alerts.map((line) => (
                    <Text key={line} style={styles.alert}>
                      {line}
                    </Text>
                  ))}
                </View>
              </Pressable>
              {onSwap && main?.kind === 'recipe' && (!onlyUnfit || isUnfit(main)) ? (
                <Pressable
                  onPress={() => onSwap(day.date, slot, main)}
                  disabled={disabled}
                  android_ripple={{ color: colors.primaryTint, borderless: true, radius: 22 }}
                  accessibilityRole="button"
                  accessibilityLabel={`Swap ${label.toLowerCase()} on ${WEEKDAY_LONG[day.weekday]}`}
                  accessibilityState={{ disabled, busy: changing === slot }}
                  style={[styles.swap, disabled && changing !== slot && styles.disabled]}
                  testID={`${testID}-swap-${slot}`}
                >
                  {changing === slot ? <ActivityIndicator color={colors.primary} /> : <ArrowLeftRight size={18} color={colors.primary} strokeWidth={2} />}
                </Pressable>
              ) : null}
            </View>
            {unfitSides.map((side) => (
              <UnfitSide
                key={side.foodId}
                side={side}
                onRemove={() => onRemove?.(day.date, slot, side)}
                removing={changing === slot}
                disabled={disabled}
                testID={`${testID}-remove-${side.foodId}`}
              />
            ))}
          </Fragment>
        );
      })}
    </View>
  );
});

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.card, padding: 14, gap: 6 },
  cardMissed: { borderColor: colors.accent },
  header: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', columnGap: spacing.xs },
  title: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
  total: { fontFamily: fontFamily.semibold, fontSize: fontSize.small, color: colors.proteinText },
  miss: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.accentTint, borderRadius: radius.input, paddingHorizontal: 10, paddingVertical: 6 },
  missText: { flex: 1, fontFamily: fontFamily.semibold, fontSize: fontSize.small, color: colors.accentText },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  open: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: sizes.touch },
  tile: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, paddingVertical: 4 },
  name: { fontFamily: fontFamily.semibold, fontSize: fontSize.label, color: colors.ink },
  leaveOut: { fontFamily: fontFamily.semibold, fontSize: fontSize.small, color: colors.accentText },
  alert: { fontFamily: fontFamily.bold, fontSize: fontSize.small, color: colors.danger },
  swap: { width: sizes.touch, height: sizes.touch, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.45 },
});
