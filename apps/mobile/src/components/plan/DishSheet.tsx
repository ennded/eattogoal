import { memo, useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronRight, CircleAlert } from 'lucide-react-native';
import type { PlanDish, PlanDishesResponse, PlanResponse } from '@eat2goal/shared';
import { allergenText } from '../../lib/foodChoices';
import { formatNumber } from '../../lib/format';
import { dishWarnings } from '../../lib/planAdvice';
import { WEEKDAY_LONG } from '../../lib/planDates';
import { describePlanError, fetchDishes, findMainMeal, mealsKey, shouldRetry } from '../../lib/planService';
import type { DishSheetState } from '../../lib/usePlanChanges';
import { colors, fontFamily, fontSize, radius, sizes, spacing, text } from '../../theme/tokens';
import { Button } from '../Button';
import { Sheet } from '../grocery/Sheet';
import { TextField } from '../TextField';
import { AllergyNote } from './AllergyNote';
import { SLOTS } from './MealCard';
import { PlanNotice } from './PlanNotice';

/** Wait until the user stops typing, so one word is one request. */
const SEARCH_WAIT_MS = 500;
const MIN_SEARCH = 2;

function blockedText({ reason, allergens = [] }: NonNullable<PlanDish['blocked']>): string {
  switch (reason) {
    case 'allergen':
      return `Not safe for your allergy${allergens.length > 0 ? ` (${allergenText(allergens).toLowerCase()})` : ''}`;
    case 'diet':
      return 'Does not fit your diet';
    case 'avoided_ingredient':
      return 'Has something you avoid';
    case 'never':
      return 'You asked us never to show this';
    case 'in_meal':
      return 'Already in this meal';
    case 'meal_full':
      return 'You already added 2 dishes to this meal';
    case 'same_dish':
      return 'Another version of this dish is already in this week';
  }
}

const numbers = (dish: PlanDish) => `${formatNumber(dish.kcal)} kcal, ${formatNumber(dish.protein)} g protein`;

const DishRow = memo(function DishRow({ dish, weekday, onPick }: { dish: PlanDish; weekday: number; onPick: (dish: PlanDish) => void }) {
  const blocked = dish.blocked && blockedText(dish.blocked);
  const against = !blocked && dishWarnings(dish, weekday).length > 0;
  return (
    <Pressable
      disabled={Boolean(blocked)}
      onPress={() => onPick(dish)}
      android_ripple={{ color: colors.primaryTint }}
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(blocked) }}
      accessibilityLabel={`${dish.name}, ${dish.homeMeasure}, ${numbers(dish)}${blocked ? `. ${blocked}` : against ? '. Goes against your goal' : ''}`}
      style={styles.row}
      testID={`dish-${dish.recipeId}`}
    >
      <View style={[styles.rowBody, blocked ? styles.faded : null]}>
        <Text style={styles.name}>{dish.name}</Text>
        <Text style={text.small}>{`${dish.homeMeasure} · ${numbers(dish)}`}</Text>
      </View>
      {blocked || against ? <Text style={styles.red}>{blocked || 'Goes against your goal'}</Text> : null}
      {blocked ? null : (
        <View style={styles.chevron}>
          <ChevronRight size={20} color={colors.inkSoft} strokeWidth={2} />
        </View>
      )}
    </Pressable>
  );
});

const ROWS = [
  { key: 'kcal', label: 'Calories', unit: ' kcal' },
  { key: 'protein', label: 'Protein', unit: ' g' },
  { key: 'carbs', label: 'Carbs', unit: ' g' },
  { key: 'fat', label: 'Fat', unit: ' g' },
] as const;

/** The day now and with the dish. The numbers come from the server. */
function DayChange({ before, after }: { before: PlanDishesResponse['before']; after: PlanDish['after'] }) {
  return (
    <View style={styles.table} testID="day-change">
      <View style={styles.line}>
        <Text style={[styles.cellLabel, styles.head]}>This day</Text>
        <Text style={[styles.cell, styles.head]}>Now</Text>
        <Text style={[styles.cell, styles.head]}>After</Text>
      </View>
      {ROWS.map(({ key, label, unit }) => (
        <View key={key} style={styles.line} accessible accessibilityLabel={`${label}: now ${formatNumber(before[key])}${unit}, after ${formatNumber(after[key])}${unit}`}>
          <Text style={styles.cellLabel}>{label}</Text>
          <Text style={styles.cell}>{`${formatNumber(before[key])}${unit}`}</Text>
          <Text style={[styles.cell, styles.after]} testID={`after-${key}`}>{`${formatNumber(after[key])}${unit}`}</Text>
        </View>
      ))}
    </View>
  );
}

/** "See more options" and "Add a dish": the dishes for one meal, then the day before and after. Mounted only while open. */
export function DishSheet({ plan, userId, state }: { plan: PlanResponse; userId: string | undefined; state: DishSheetState }) {
  const { target, pending, problem, canRetry, choose, clearProblem, close } = state;
  const { height } = useWindowDimensions();
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<PlanDish | null>(null);
  const adding = target.change === 'add';
  const weekday = plan.days.find((d) => d.date === target.date)?.weekday ?? 0;
  const slot = SLOTS[target.slot].label.toLowerCase();

  useEffect(() => {
    const words = typed.trim();
    const timer = setTimeout(() => setSearch(words.length >= MIN_SEARCH ? words : ''), SEARCH_WAIT_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  // The meals of the week are in the key: after a change the numbers of an earlier list are never shown.
  const dishes = useQuery({
    queryKey: ['dishes', userId, plan.id, target.date, target.slot, target.change, mealsKey(plan), search],
    queryFn: () => fetchDishes(plan.id, target, target.change, search),
    retry: shouldRetry,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
  const pick = useCallback((dish: PlanDish) => setPicked(dish), []);
  const back = () => {
    if (pending) return;
    clearProblem();
    setPicked(null);
  };

  const now = findMainMeal(plan, target);
  const title = adding ? `Add a dish to ${slot}` : `Choose another ${slot}`;
  const subtitle = adding ? WEEKDAY_LONG[weekday] : now ? `${WEEKDAY_LONG[weekday]}. Now: ${now.name}` : WEEKDAY_LONG[weekday];

  if (picked && dishes.data) {
    const warnings = dishWarnings(picked, weekday);
    return (
      <Sheet title={picked.name} subtitle={`${picked.homeMeasure} · ${numbers(picked)}`} onClose={close} onBack={back} testID="dish-sheet">
        <ScrollView style={styles.details} contentContainerStyle={styles.detailsContent} showsVerticalScrollIndicator={false}>
        <AllergyNote leaveOut={picked.leaveOut} testID="dish-leave-out" />
        <DayChange before={dishes.data.before} after={picked.after} />
        {warnings.length > 0 ? (
          <View style={styles.warning} accessibilityRole="alert" testID="goal-warning">
            <CircleAlert size={20} color={colors.danger} strokeWidth={2} />
            <View style={styles.rowBody}>
              {warnings.map((line) => (
                <Text key={line} style={styles.warningText}>
                  {line}
                </Text>
              ))}
              <Text style={[text.small, { color: colors.ink }]}>You can still choose it.</Text>
            </View>
          </View>
        ) : null}
        {problem ? <PlanNotice problem={problem} /> : null}
        </ScrollView>
        <Button
          title={problem && canRetry ? 'Try again' : adding ? 'Add this dish' : 'Use this dish'}
          onPress={() => choose(picked.recipeId)}
          loading={pending}
          testID="dish-confirm"
        />
        <Button title="Back to the list" variant="secondary" onPress={back} disabled={pending} testID="dish-back" />
      </Sheet>
    );
  }

  const list = dishes.data?.dishes ?? [];
  const loadProblem = dishes.isError && !dishes.data ? describePlanError(dishes.error, 'swap') : null;
  return (
    <Sheet title={title} subtitle={subtitle} onClose={close} testID="dish-sheet">
      {adding ? (
        <TextField label="Search dishes" value={typed} onChangeText={setTyped} placeholder="Roti, dal, salad..." autoCorrect={false} returnKeyType="search" maxLength={60} testID="dish-search" />
      ) : null}
      {loadProblem ? (
        <PlanNotice problem={{ ...loadProblem, title: loadProblem.offline ? loadProblem.title : "We couldn't load the dishes" }}>
          <Button title="Try again" variant="secondary" onPress={() => void dishes.refetch()} loading={dishes.isFetching} testID="dishes-retry" />
        </PlanNotice>
      ) : (
        <FlatList
          data={list}
          keyExtractor={(dish) => dish.recipeId}
          renderItem={({ item }) => <DishRow dish={item} weekday={weekday} onPick={pick} />}
          style={{ flexGrow: 0, flexShrink: 1, height: Math.round(height * (adding ? 0.42 : 0.55)), opacity: dishes.isPlaceholderData ? 0.5 : 1 }}
          initialNumToRender={8}
          windowSize={5}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            dishes.isPending ? (
              <ActivityIndicator color={colors.primary} style={styles.loading} testID="dishes-loading" />
            ) : (
              <Text style={[text.body, styles.empty]}>{search ? `We have no dish called "${search}" yet.` : 'No other dish fits this meal.'}</Text>
            )
          }
        />
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: sizes.touchLarge, paddingVertical: 10, paddingRight: spacing.xl, borderBottomWidth: 1, borderBottomColor: colors.track, justifyContent: 'center', gap: 2 },
  rowBody: { flex: 1, gap: 2 },
  faded: { opacity: 0.5 },
  chevron: { position: 'absolute', right: 0, top: 0, bottom: 0, justifyContent: 'center' },
  name: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
  red: { fontFamily: fontFamily.bold, fontSize: fontSize.small, color: colors.danger },
  details: { flexGrow: 0, flexShrink: 1 },
  detailsContent: { gap: spacing.md },
  loading: { marginTop: spacing.xxl },
  empty: { textAlign: 'center', marginTop: spacing.xl },
  table: { borderWidth: 1, borderColor: colors.line, borderRadius: radius.card, paddingHorizontal: 14, paddingVertical: 6 },
  line: { flexDirection: 'row', alignItems: 'center', minHeight: 34 },
  head: { fontFamily: fontFamily.medium, fontSize: fontSize.caption, color: colors.inkSoft },
  cellLabel: { flex: 1, fontFamily: fontFamily.medium, fontSize: fontSize.label, color: colors.inkSoft },
  cell: { width: 92, textAlign: 'right', fontFamily: fontFamily.semibold, fontSize: fontSize.label, color: colors.inkSoft },
  after: { fontFamily: fontFamily.extrabold, color: colors.ink },
  warning: { flexDirection: 'row', gap: 10, backgroundColor: colors.dangerTint, borderRadius: radius.card, padding: 14 },
  warningText: { fontFamily: fontFamily.bold, fontSize: fontSize.label, color: colors.danger },
});
