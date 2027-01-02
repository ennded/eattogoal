import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, CircleAlert, WifiOff } from 'lucide-react-native';
import { mealTypeSchema, type Masala, type MealType } from '@eat2goal/shared';
import { BackHeader } from '../../../src/components/BackHeader';
import { BlockSkeleton } from '../../../src/components/BlockSkeleton';
import { Button } from '../../../src/components/Button';
import { CenterMessage } from '../../../src/components/CenterMessage';
import { ChoiceTile } from '../../../src/components/Choice';
import { Chip } from '../../../src/components/Chip';
import { FitCard } from '../../../src/components/ownDish/FitCard';
import { DayPicker } from '../../../src/components/plan/DayPicker';
import { DishSheet } from '../../../src/components/plan/DishSheet';
import { SLOTS } from '../../../src/components/plan/MealCard';
import { OrderAskSheet } from '../../../src/components/plan/OrderAskSheet';
import { PlanNotice } from '../../../src/components/plan/PlanNotice';
import { Screen } from '../../../src/components/Screen';
import { Toast } from '../../../src/components/Toast';
import { describeOwnDishError, fetchOwnDish, newSaveKey, saveOwnDish } from '../../../src/lib/ownDishService';
import { indiaToday } from '../../../src/lib/planDates';
import { dayRights, describePlanError, fetchCurrentPlan, findMainMeal, redirectForPlanError, shouldRetry, shownPlan } from '../../../src/lib/planService';
import { usePlanChanges } from '../../../src/lib/usePlanChanges';
import { useAuthStore } from '../../../src/stores/authStore';
import { colors, fontFamily, spacing, text } from '../../../src/theme/tokens';

const ICON = { size: 40, color: colors.primary, strokeWidth: 2 } as const;
const TOAST_ABOVE_FOOTER = 156;

/** "Add to my plan" for an own dish: the day, the meal, next to it or in its place. Then the same sheet and Undo as the Plan tab. */
export default function PlanOwnDishScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ id: string; date?: string; slot?: string }>();
  const userId = useAuthStore((s) => s.user?.id);
  /** A changed masala answer saves a new version, with a new id. */
  const [id, setId] = useState(params.id);
  const dish = useQuery({ queryKey: ['ownDish', userId, id], queryFn: () => fetchOwnDish(id), retry: shouldRetry, enabled: Boolean(id) });
  const current = useQuery({ queryKey: ['plan', userId], queryFn: fetchCurrentPlan, retry: shouldRetry });
  const changes = usePlanChanges(current.data, () => void current.refetch());
  const [picked, setPicked] = useState<{ date?: string; slot?: MealType; change: 'add' | 'swap' }>({
    date: params.date,
    slot: mealTypeSchema.safeParse(params.slot).data,
    change: 'add',
  });

  const fix = useMutation({
    mutationFn: ({ masala, saveKey }: { masala: Masala; saveKey: string }) => {
      const { name, mealTypes, servings, items } = dish.data!;
      return saveOwnDish({ saveKey, name, mealTypes, servings, masala, items: items.map(({ foodId, amount, unit }) => ({ foodId, amount, unit })) }, id);
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(['ownDish', userId, saved.id], saved);
      for (const key of ['ownDishes', 'dishes']) void queryClient.invalidateQueries({ queryKey: [key, userId] });
      setId(saved.id);
    },
  });

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/own-dish'));
  const redirect = redirectForPlanError(dish.error, 'load') ?? redirectForPlanError(current.error, 'load') ?? redirectForPlanError(changes.error, 'swap');
  useEffect(() => {
    if (redirect) router.replace(redirect);
  }, [redirect, router]);

  const header = <BackHeader title="Add to my plan" onBack={goBack} />;
  const failed = (!dish.data && dish.error) || (current.data === undefined && current.error);
  if (redirect || (!failed && (!dish.data || current.data === undefined))) {
    return (
      <Screen header={header} gap={14}>
        <BlockSkeleton blocks={[28, 56, 80, 72]} label="Loading your plan" testID="own-plan-loading" />
      </Screen>
    );
  }
  if (failed || !dish.data) {
    const problem = dish.data ? describePlanError(failed, 'load') : describeOwnDishError(dish.error, 'load');
    const retry = () => {
      if (dish.isError) void dish.refetch();
      if (current.isError) void current.refetch();
    };
    return (
      <Screen header={header} footer={<Button title="Try again" onPress={retry} loading={dish.isFetching || current.isFetching} testID="own-plan-retry" />}>
        <CenterMessage icon={problem.offline ? <WifiOff {...ICON} /> : <CircleAlert {...ICON} />} title={problem.title} message={problem.message} />
      </Screen>
    );
  }

  const { name, mealTypes, masala, numbers } = dish.data;
  const today = indiaToday();
  const plan = shownPlan(current.data);
  const days = plan?.days.filter((day) => day.date >= today && dayRights(current.data!, day.date, today) === 'all') ?? [];
  if (!plan || days.length === 0) {
    return (
      <Screen header={header} footer={<Button title="Go to my plan" onPress={() => router.navigate('/plan')} testID="own-plan-go" />}>
        <CenterMessage
          icon={<CalendarDays {...ICON} />}
          title={plan ? 'No day can be changed' : 'No plan yet'}
          message={plan ? 'The meals of today and of past days stay as they are. Make a new plan, then add your dish.' : 'Build your week first. Then you can add your own dish to it.'}
        />
      </Screen>
    );
  }

  const day = days.find((d) => d.date === picked.date) ?? days[0]!;
  const slot = picked.slot ?? mealTypes[0]!;
  const main = findMainMeal(plan, { date: day.date, slot });
  // A dish only takes the place of a meal it suits, as with our own recipes. Next to a meal it can always be.
  const canSwap = mealTypes.includes(slot) && main?.kind === 'recipe';
  const change = canSwap ? picked.change : 'add';
  const { fit } = numbers;
  const label = SLOTS[slot].label.toLowerCase();

  return (
    <View style={styles.flex}>
      <Screen
        header={header}
        gap={20}
        footer={
          <>
            <Button title="Next" onPress={() => changes.openDish({ date: day.date, slot, change, recipeId: id })} disabled={fit.blocked || changes.pending || fix.isPending} testID="own-plan-next" />
            <Button title="See my plan" variant="secondary" onPress={() => router.navigate('/plan')} testID="own-plan-go" />
          </>
        }
      >
        <Text style={styles.name} accessibilityRole="header">
          {name}
        </Text>
        {changes.notice ? <PlanNotice problem={changes.notice} /> : null}
        {fix.isError ? (
          <PlanNotice problem={describeOwnDishError(fix.error, 'save')}>
            <Button title="Try again" variant="secondary" onPress={() => fix.variables && fix.mutate(fix.variables)} testID="own-fix-retry" />
          </PlanNotice>
        ) : null}
        <View style={fix.isPending && styles.waiting} pointerEvents={fix.isPending ? 'none' : 'auto'}>
          <FitCard fit={fit} masala={fix.isPending ? fix.variables.masala : masala} onMasala={(next) => fix.mutate({ masala: next, saveKey: newSaveKey() })} />
        </View>
        {fit.blocked ? (
          <Button title="Edit this dish" variant="secondary" onPress={() => router.push({ pathname: '/own-dish/edit', params: { id } })} testID="own-plan-edit" />
        ) : (
          <>
            <View style={styles.block}>
              <Text style={styles.section}>Which day?</Text>
              <DayPicker days={days} selected={day.date} onSelect={(date) => setPicked({ ...picked, date })} />
            </View>
            <View style={styles.block}>
              <Text style={styles.section}>Which meal?</Text>
              <View style={styles.chips}>
                {mealTypeSchema.options.map((option) => (
                  <Chip key={option} label={SLOTS[option].label} selected={option === slot} onPress={() => setPicked({ ...picked, slot: option })} testID={`own-plan-${option}`} />
                ))}
              </View>
              {main ? <Text style={text.small}>{`Now: ${main.name}`}</Text> : null}
            </View>
            <View style={styles.tiles}>
              <ChoiceTile label={`Add to ${label}`} selected={change === 'add'} onPress={() => setPicked({ ...picked, change: 'add' })} testID="own-plan-add" />
              {canSwap ? <ChoiceTile label={`Swap the ${label}`} selected={change === 'swap'} onPress={() => setPicked({ ...picked, change: 'swap' })} testID="own-plan-swap" /> : null}
            </View>
          </>
        )}
      </Screen>
      {changes.toast ? <Toast {...changes.toast} bottom={TOAST_ABOVE_FOOTER} /> : null}
      {changes.sheet ? <DishSheet plan={changes.sheet.plan} userId={userId} state={changes.sheet} /> : null}
      {changes.orderAsk ? <OrderAskSheet {...changes.orderAsk} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  waiting: { opacity: 0.5 },
  name: { fontFamily: fontFamily.extrabold, fontSize: 22, lineHeight: 28, color: colors.ink },
  section: { fontFamily: fontFamily.bold, fontSize: 17, color: colors.ink },
  block: { gap: spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  tiles: { flexDirection: 'row', gap: spacing.xs },
});
