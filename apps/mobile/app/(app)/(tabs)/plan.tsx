import { useCallback, useEffect, useState } from 'react';
import { BackHandler, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { CalendarDays, Check, CircleAlert, WifiOff } from 'lucide-react-native';
import Animated, { FadeInLeft, FadeInRight } from 'react-native-reanimated';
import {
  mealTypeSchema,
  type CurrentPlanResponse,
  type MacroTargets,
  type MealType,
  type PlanMealResponse,
  type PlanResponse,
} from '@eat2goal/shared';
import { Button } from '../../../src/components/Button';
import { CenterMessage } from '../../../src/components/CenterMessage';
import { Screen } from '../../../src/components/Screen';
import { TabTitle } from '../../../src/components/TabTitle';
import { Toast } from '../../../src/components/Toast';
import { BudgetCard } from '../../../src/components/plan/BudgetCard';
import { BudgetSheet } from '../../../src/components/plan/BudgetSheet';
import { FoodAtHome } from '../../../src/components/plan/FoodAtHome';
import { DishSheet } from '../../../src/components/plan/DishSheet';
import { GroceryCompareCard } from '../../../src/components/plan/GroceryCompareCard';
import { DayPicker } from '../../../src/components/plan/DayPicker';
import { DayTotals } from '../../../src/components/plan/DayTotals';
import { LowWeightCard } from '../../../src/components/profile/LowWeightCard';
import { InfoCard } from '../../../src/components/plan/InfoCard';
import { MealCard } from '../../../src/components/plan/MealCard';
import { OrderAskSheet } from '../../../src/components/plan/OrderAskSheet';
import { MakingWeek } from '../../../src/components/plan/MakingWeek';
import { PlanNotice } from '../../../src/components/plan/PlanNotice';
import { PlanSkeleton } from '../../../src/components/plan/PlanSkeleton';
import { RemakeSheet } from '../../../src/components/plan/RemakeSheet';
import { UncheckedHomeCard, useHomeEstimate } from '../../../src/components/plan/UncheckedHomeCard';
import { ReviewDayCard } from '../../../src/components/plan/ReviewDayCard';
import { fetchGroceryList, fetchGroceryPreview, formatGrams, isLowestFound } from '../../../src/lib/groceryService';
import { numbersChanged, otherWarnings, planAdvice } from '../../../src/lib/planAdvice';
import { indiaToday, weekLabel } from '../../../src/lib/planDates';
import {
  dayRights,
  deleteDraft,
  describePlanError,
  fetchCurrentPlan,
  fetchTargets,
  isUnfit,
  redirectForPlanError,
  shouldRetry,
  shownPlan,
  todayBefore,
  withPlan,
  type DayRights,
} from '../../../src/lib/planService';
import { ApiError } from '../../../src/lib/api';
import { fetchProfile, type Profile } from '../../../src/lib/profileService';
import { useAndroidBack } from '../../../src/lib/useAndroidBack';
import { useBuildPlan } from '../../../src/lib/useBuildPlan';
import { usePlanChanges } from '../../../src/lib/usePlanChanges';
import { useAuthStore } from '../../../src/stores/authStore';
import { colors, fontFamily, fontSize, radius, spacing, text } from '../../../src/theme/tokens';

const EDGES = ['top', 'left', 'right'] as const;
const ICON = { size: 40, color: colors.primary, strokeWidth: 2 } as const;
/** The toast sits just above the pinned footer button. */
const TOAST_ABOVE_FOOTER = 92;

const successHaptic = () => {
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
};

/** The week plan (mockup 15): build it, look at each day, change a dish. Approving is on the final list. */
export default function PlanScreen() {
  // The first main screen: Android back leaves the app. It never goes back to About you, Goals or the login.
  useAndroidBack(BackHandler.exitApp);
  const router = useRouter();
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id);
  const planKey = ['plan', userId];

  const current = useQuery({ queryKey: planKey, queryFn: fetchCurrentPlan, retry: shouldRetry });
  // While a new plan waits for approval, the screen shows that draft. The approved plan stays active behind it.
  const plan = shownPlan(current.data);
  const waiting = current.data?.pendingDraft !== undefined;
  const targets = useQuery({
    queryKey: ['targets', userId],
    queryFn: fetchTargets,
    retry: shouldRetry,
    enabled: Boolean(plan),
  });
  // The budget. If it does not load, only the budget card is hidden. The Grocery tab uses the same answer.
  const profile = useQuery({ queryKey: ['profile', userId], queryFn: fetchProfile, retry: shouldRetry, enabled: Boolean(plan) });

  // What the user really pays: full packs, minus food at home. The same answers as the final list and the Grocery tab.
  const isApproved = plan?.status === 'approved';
  const groceries = useQuery<{ totalCostInr: number }>({
    queryKey: isApproved ? ['grocery', userId, plan?.id] : ['grocery', userId, 'preview', plan?.id],
    queryFn: () => (isApproved ? fetchGroceryList(plan!.id) : fetchGroceryPreview(plan!.id)),
    retry: shouldRetry,
    enabled: Boolean(plan),
  });

  const estimate = useHomeEstimate(plan?.status === 'draft').data;

  const showPlan = (next: PlanResponse) =>
    queryClient.setQueryData<CurrentPlanResponse | null>(planKey, (now) => withPlan(now, next));
  // A draft that is out of date next to an approved plan: its new version waits there too.
  const build = useBuildPlan(plan, waiting ? { replaceApproved: true } : {}, showPlan);
  const discard = useMutation({
    mutationFn: deleteDraft,
    onSuccess: async () => {
      queryClient.setQueryData<CurrentPlanResponse | null>(planKey, (now) => (now ? { ...now, pendingDraft: undefined } : now));
      setToast('Your approved plan is kept');
      await queryClient.invalidateQueries({ queryKey: planKey });
    },
  });
  const [budgetOpen, setBudgetOpen] = useState(false);
  const [remake, setRemake] = useState<null | 'new' | 'cheaper' | 'diet' | 'home'>(null);
  /** "What do you have at home?": before the first plan, or from the budget card. */
  const [homeOpen, setHomeOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const hideToast = useCallback(() => setToast(null), []);
  const changes = usePlanChanges(current.data, () => void current.refetch());
  const busy = changes.pending || discard.isPending;

  const startBuild = () => {
    changes.clear();
    build.mutate();
  };
  const reload = async () => {
    await current.refetch();
    build.reset();
    discard.reset();
    changes.clear();
  };
  const askRemake = (kind: 'new' | 'cheaper' | 'diet' | 'home') => {
    build.reset();
    discard.reset();
    changes.clear();
    setRemake(kind);
  };

  // A load error from an earlier visit stays until the new answer is in, so it may only redirect when idle.
  const redirect =
    redirectForPlanError(current.isFetching ? null : current.error, 'load') ??
    redirectForPlanError(build.error, 'build') ??
    redirectForPlanError(changes.error, 'swap');
  useEffect(() => {
    if (redirect) router.replace(redirect);
  }, [redirect, router]);

  if (redirect || current.isPending) {
    return (
      <Screen edges={EDGES} gap={14}>
        <TabTitle>Your plan</TabTitle>
        <PlanSkeleton />
      </Screen>
    );
  }

  if (homeOpen) {
    const first = !plan;
    const goOn = () => {
      setHomeOpen(false);
      if (first) startBuild();
      else askRemake('home');
    };
    const skip = (unchecked: boolean) => {
      if (unchecked) setToast('Your saved amounts are kept. The grocery list may be wrong.');
      goOn();
    };
    return <FoodAtHome firstPlan={first} onDone={goOn} onSkip={first ? skip : undefined} onBack={() => setHomeOpen(false)} />;
  }

  if (build.isPending) {
    return (
      <Screen edges={EDGES}>
        <TabTitle>Your plan</TabTitle>
        <MakingWeek />
      </Screen>
    );
  }

  const actionProblem = build.error
    ? describePlanError(build.error, 'build')
    : discard.error
      ? { ...describePlanError(discard.error, 'load'), title: "We couldn't remove the new plan" }
      : changes.notice;
  const loadProblem = current.error ? describePlanError(current.error, 'load') : null;
  const problem = actionProblem ?? loadProblem;

  const buildButton = (title: string, onPress = startBuild) => (
    <Button title={title} onPress={onPress} testID="plan-build" />
  );
  const reloadButton = (title: string, variant?: 'secondary') => (
    <Button title={title} variant={variant} onPress={() => void reload()} loading={current.isFetching} testID="plan-reload" />
  );

  // The first load failed, so there is nothing to show yet.
  if (plan === undefined) {
    return (
      <Screen edges={EDGES} footer={reloadButton('Try again')}>
        <TabTitle>Your plan</TabTitle>
        <CenterMessage
          icon={loadProblem?.offline ? <WifiOff {...ICON} /> : <CircleAlert {...ICON} />}
          title={loadProblem?.title ?? "We couldn't load your plan"}
          message={loadProblem?.message ?? 'Please try again.'}
        />
      </Screen>
    );
  }

  // The goal is "Lose weight" and the weight is low. Without a plan the profile is not loaded, so the refusal tells it.
  const refused = build.error instanceof ApiError && build.error.code === 'WEIGHT_LOSS_PAUSED';
  const lowWeight =
    profile.data?.weightLossPaused || refused ? (
      <LowWeightCard
        addOns={profile.data?.addOns ?? []}
        onSwitched={(saved: Profile) => {
          queryClient.setQueryData(['profile', userId], saved);
          void queryClient.invalidateQueries({ queryKey: ['targets', userId] });
          build.reset();
          setToast('Your goal is now Eat healthy');
          if (plan) askRemake('new');
        }}
        onDoctor={() => router.push('/low-weight')}
      />
    ) : null;

  if (plan === null) {
    const reloadHelps = actionProblem ? actionProblem.fix === 'reload' : loadProblem !== null;
    return (
      <Screen edges={EDGES} footer={reloadHelps ? reloadButton('Reload') : actionProblem ? buildButton('Try again') : buildButton('Build my week', () => setHomeOpen(true))}>
        <TabTitle>Your plan</TabTitle>
        {lowWeight ?? (problem ? <PlanNotice problem={problem} /> : null)}
        <CenterMessage
          icon={<CalendarDays {...ICON} />}
          title="No plan yet"
          message="We'll build 7 days of Indian meals that fit your targets, budget and food habits."
        />
      </Screen>
    );
  }

  const isDraft = plan.status === 'draft';
  const openRecipe = (date: string, slot: MealType, meal: PlanMealResponse) => router.push({ pathname: '/recipe/[id]', params: { id: meal.recipeId!, date, slot, ...(meal.sides?.length ? { sides: meal.sides.join(',') } : {}) } });
  const budget = profile.data?.weeklyBudgetInr;
  const people = profile.data?.householdSize;
  const changed = numbersChanged(plan, targets.data?.targets, budget);
  const today = indiaToday();
  const advice = planAdvice(plan, targets.data, changed, today);
  const todayDay = todayBefore(current.data, today);
  // One main button: what fixes the problem, else the final list of a draft (Approve is there), else the grocery list.
  let footer = isDraft ? (
    <Button title="Review and approve" onPress={() => router.push('/plan-review')} disabled={busy} testID="plan-review" />
  ) : (
    <Button title="See grocery list" onPress={() => router.navigate('/grocery')} testID="plan-grocery" />
  );
  if (actionProblem?.fix === 'reload') footer = reloadButton('Reload');
  else if (changes.notice?.fix === 'rebuild' && plan.status === 'approved' && plan.days.at(-1)!.date >= today) {
    // An approved plan that still runs: the new one waits as a draft next to it.
    footer = <Button title="Make a new plan" onPress={() => askRemake('new')} disabled={busy} testID="plan-remake-notice" />;
  } else if (build.isError || actionProblem?.fix === 'rebuild') footer = buildButton(actionProblem?.fix === 'rebuild' ? 'Build a new plan' : 'Try again');

  return (
    <View style={styles.flex}>
      <Screen edges={EDGES} gap={14} footer={footer}>
        <View style={styles.heading}>
          <TabTitle>Your plan</TabTitle>
          <View style={styles.meta}>
            <Text style={text.small}>{weekLabel(plan.days)}</Text>
            <View style={[styles.badge, isDraft ? styles.badgeDraft : styles.badgeApproved]} testID="plan-status">
              {isDraft ? null : <Check size={14} color={colors.primary} strokeWidth={3} />}
              <Text style={[styles.badgeText, { color: isDraft ? colors.accentText : colors.primary }]}>
                {isDraft ? 'Draft' : 'Approved'}
              </Text>
            </View>
          </View>
        </View>

        {problem && !refused ? <PlanNotice problem={problem}>{actionProblem ? null : reloadButton('Try again', 'secondary')}</PlanNotice> : null}

        {changes.alsoBuy.length > 0 ? (
          <InfoCard title="Also buy" lines={['For the meals you changed. It is on your grocery list too.', ...changes.alsoBuy.map((i) => `${i.name}: ${formatGrams(i.grams)}`)]} testID="plan-also-buy">
            <Button title="OK, hide this" variant="secondary" onPress={changes.hideAlsoBuy} testID="also-buy-hide" />
          </InfoCard>
        ) : null}
        {waiting ? (
          <GroceryCompareCard
            planId={current.data!.id}
            draftId={plan.id}
            intro="This is a new draft. Your approved plan and grocery list change only when you approve it."
          >
            <Button
              title="Keep my old plan"
              variant="secondary"
              onPress={() => discard.mutate(plan.id)}
              loading={discard.isPending}
              disabled={busy}
              testID="plan-keep-old"
            />
          </GroceryCompareCard>
        ) : null}
        {plan.ownDishesLeftOut?.length ? (
          <InfoCard title="Your own dishes are not in this plan" lines={[`A new plan does not take them over: ${plan.ownDishesLeftOut.join(', ')}.`, 'You can add them again.']} testID="own-left-out">
            <Button title="Open My dishes" variant="secondary" onPress={() => router.push('/own-dish')} disabled={busy} testID="own-left-out-open" />
          </InfoCard>
        ) : null}
        {plan.wantedNotes?.length ? <InfoCard title="Foods you want" lines={plan.wantedNotes} testID="wanted-notes" /> : null}
        {isDraft && estimate?.unchecked ? <UncheckedHomeCard disabled={busy} onCheck={() => setHomeOpen(true)} /> : null}
        {lowWeight}
        {changed && !lowWeight ? (
          <InfoCard title="Your numbers changed" lines={['This plan was made with your old calories, protein or budget.']} testID="plan-changed">
            <Button title="Make a new plan" variant="secondary" onPress={() => askRemake('new')} disabled={busy} testID="plan-remake" />
          </InfoCard>
        ) : null}

        {todayDay ? (
          <ReviewDayCard
            day={todayDay}
            title="Today"
            note={waiting ? 'Stays the same. The new plan starts after today.' : 'From your earlier plan. Your new plan starts tomorrow.'}
            onSwap={dayRights(current.data!, today, today) === 'unfit' ? changes.swap : undefined}
            onRemove={dayRights(current.data!, today, today) === 'unfit' ? changes.remove : undefined}
            onlyUnfit
            changing={changes.changing?.startsWith(today) ? (changes.changing.split(':')[1] as MealType) : null}
            disabled={busy}
            onOpen={openRecipe}
            openHint="See how to cook it"
            testID="plan-today"
          />
        ) : null}
        <PlanWeek
          plan={plan}
          current={current.data!}
          targets={targets.data?.targets}
          changes={changes}
          disabled={busy}
          onOpen={openRecipe}
          onNewPlan={() => askRemake('diet')}
          onReplaceOld={() => askRemake('new')}
        />

        {advice ? (
          <InfoCard title={advice.days.length === 1 ? '1 day misses a target' : `${advice.days.length} days miss a target`} lines={[...advice.days, advice.suggestion]} testID="plan-advice">
            {advice.changeCalories ? (
              <Button title="Change calories" variant="secondary" onPress={() => router.push('/targets')} disabled={busy} testID="advice-calories" />
            ) : null}
          </InfoCard>
        ) : null}
        {budget != null && budget > 0 && !groceries.isPending ? (
          <BudgetCard
            // Without the grocery total (it did not load, or the plan is too old for a list) the food cost is shown, as such.
            {...(groceries.data
              ? {
                  costInr: groceries.data.totalCostInr,
                  label: 'Estimated grocery total',
                  note: 'Full packs from the shop, without the food you have at home.',
                  lowestFound: isLowestFound(plan, groceries.data.totalCostInr, budget),
                }
              : { costInr: plan.summary.estimatedGroceryCostInr })}
            budgetInr={budget}
            disabled={busy}
            onChange={() => setBudgetOpen(true)}
            onCheaper={() => askRemake('cheaper')}
            onHome={() => setHomeOpen(true)}
          />
        ) : null}

        {targets.isError ? (
          <Text style={text.small} testID="targets-error">
            Your daily targets could not be loaded, so only the plan's own numbers are shown.
          </Text>
        ) : null}
        {otherWarnings(plan).map((warning) => (
          <Text key={warning} style={text.small}>
            {`Note: ${warning}`}
          </Text>
        ))}
        <Text style={styles.disclaimer}>General wellness guidance, not medical advice.</Text>
      </Screen>

      {changes.toast ? (
        <Toast {...changes.toast} bottom={TOAST_ABOVE_FOOTER} />
      ) : toast ? (
        <Toast message={toast} bottom={TOAST_ABOVE_FOOTER} onHide={hideToast} />
      ) : null}

      {budgetOpen && budget != null && people != null ? (
        <BudgetSheet
          budgetInr={budget}
          householdSize={people}
          treatMealsPerWeek={profile.data?.treatMealsPerWeek ?? 0}
          onSaved={(saved) => {
            queryClient.setQueryData(['profile', userId], saved);
            setBudgetOpen(false);
            setToast('Budget saved');
            askRemake('new');
          }}
          onClose={() => setBudgetOpen(false)}
        />
      ) : null}
      {remake && current.data ? (
        <RemakeSheet
          current={current.data}
          cheaper={remake === 'cheaper'}
          forDiet={remake === 'diet'}
          forHome={remake === 'home'}
          onDone={() => {
            setToast(`${remake === 'cheaper' ? 'Cheaper' : 'New'} plan ready. Check it, then approve.`);
            setRemake(null);
            successHaptic();
          }}
          onClose={() => setRemake(null)}
        />
      ) : null}

      {changes.sheet ? <DishSheet plan={changes.sheet.plan} userId={userId} state={changes.sheet} /> : null}
      {changes.orderAsk ? <OrderAskSheet {...changes.orderAsk} /> : null}
    </View>
  );
}

interface PlanWeekProps {
  /** The plan on screen: the draft that waits, else the plan itself. */
  plan: PlanResponse;
  current: CurrentPlanResponse;
  targets: MacroTargets | undefined;
  changes: ReturnType<typeof usePlanChanges>;
  /** Another action runs, so the buttons wait. */
  disabled: boolean;
  /** Opens the recipe of a meal. */
  onOpen: (date: string, slot: MealType, meal: PlanMealResponse) => void;
  /** Asks to make a new plan, for a dish that does not fit the diet. */
  onNewPlan: () => void;
  /** Asks to make a new plan, because this one was approved before meals could be changed. */
  onReplaceOld: () => void;
}

/** Day picker, day totals and the 4 meals of the chosen day. Opens on today, else on the first day. */
function PlanWeek({ plan, current, targets, changes, disabled, onOpen, onNewPlan, onReplaceOld }: PlanWeekProps) {
  const [picked, setPicked] = useState<{ date: string; forward: boolean } | null>(null);
  const today = indiaToday();
  const day = plan.days.find((d) => d.date === picked?.date) ?? plan.days.find((d) => d.date === today) ?? plan.days[0];
  if (!day) return null;
  const isLocked = (date: string) => current.status === 'approved' && date <= today;
  const rights = dayRights(current, day.date, today);
  const can = rights === 'all' || rights === 'unfit' ? changes : undefined;
  const onlyUnfit = rights === 'unfit';

  // The API refuses a swap while another dish does not fit either, and it never swaps a side.
  const unfit = plan.days.filter((d) => !isLocked(d.date)).flatMap((d) => d.meals).filter((meal) => meal.dietAlert || meal.allergyAlert?.length);
  const swapFixes = unfit.length === 1 && isUnfit(unfit[0]!) && !unfit[0]!.isAdded;

  // A later day slides in from the right, an earlier one from the left. No animation on the first view.
  const entering = picked ? (picked.forward ? FadeInRight : FadeInLeft).duration(220) : undefined;
  return (
    <>
      <DayPicker days={plan.days} selected={day.date} onSelect={(date) => setPicked({ date, forward: date >= day.date })} />
      <Animated.View key={day.date} entering={entering} style={styles.day}>
        <DayTotals day={day} targets={targets} />
        {rights === 'old' ? (
          <InfoCard title="Want to change a meal?" lines={['This plan was approved before meals could be changed. Make a new plan, and change any meal there.']} testID="plan-too-old">
            <Button title="Make a new plan" variant="secondary" onPress={onReplaceOld} disabled={disabled} testID="plan-too-old-new" />
          </InfoCard>
        ) : (
          <LockedNote rights={rights} isToday={day.date === today} waiting={current.pendingDraft !== undefined} />
        )}
        {mealTypeSchema.options.map((slot) => (
          <MealCard
            key={slot}
            slot={slot}
            meals={day.meals.filter((meal) => meal.slot === slot)}
            onSwap={can ? (meal) => can.swap(day.date, slot, meal) : undefined}
            onOptions={can ? () => can.openOptions(day.date, slot) : undefined}
            onAdd={can && !onlyUnfit ? () => can.openAdd(day.date, slot) : undefined}
            onRemove={can ? (meal) => can.remove(day.date, slot, meal) : undefined}
            onlyUnfit={onlyUnfit}
            swapping={changes.changing === `${day.date}:${slot}`}
            swapDisabled={disabled}
            onOpen={(meal) => onOpen(day.date, slot, meal)}
            onNewPlan={onNewPlan}
            swapFixes={swapFixes}
          />
        ))}
      </Animated.View>
    </>
  );
}

/** Why a day of an approved plan has no buttons, or only one. */
function LockedNote({ rights, isToday, waiting }: { rights: DayRights; isToday: boolean; waiting: boolean }) {
  if (rights === 'all') return null;
  const note =
    rights === 'unfit'
      ? 'Today you can only change food that is not right for you.'
      : waiting
        ? 'This day stays as it is in your approved plan.'
        : isToday
          ? 'Today stays as it is. You can change meals from tomorrow on.'
          : 'This day is over, so it stays as it is.';
  return (
    <Text style={text.small} testID="day-note">
      {note}
    </Text>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  heading: { gap: spacing.xxs },
  meta: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 3 },
  badgeDraft: { backgroundColor: colors.accentTint },
  badgeApproved: { backgroundColor: colors.primaryTint },
  badgeText: { fontFamily: fontFamily.bold, fontSize: fontSize.caption },
  day: { gap: 10 },
  disclaimer: { fontFamily: fontFamily.regular, fontSize: fontSize.caption, color: colors.inkSoft, textAlign: 'center' },
});
