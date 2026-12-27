import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { CalendarDays, Check, CircleAlert, WifiOff } from 'lucide-react-native';
import Animated, { FadeInLeft, FadeInRight } from 'react-native-reanimated';
import {
  leaveOutText,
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
import { GroceryCompareCard } from '../../../src/components/plan/GroceryCompareCard';
import { DayPicker } from '../../../src/components/plan/DayPicker';
import { DayTotals } from '../../../src/components/plan/DayTotals';
import { InfoCard } from '../../../src/components/plan/InfoCard';
import { MealCard } from '../../../src/components/plan/MealCard';
import { PlanNotice } from '../../../src/components/plan/PlanNotice';
import { PlanSkeleton } from '../../../src/components/plan/PlanSkeleton';
import { RemakeSheet } from '../../../src/components/plan/RemakeSheet';
import { SwapSheet } from '../../../src/components/plan/SwapSheet';
import { formatRs } from '../../../src/lib/budgetRules';
import { numbersChanged, otherWarnings, planAdvice } from '../../../src/lib/planAdvice';
import { indiaToday, weekLabel } from '../../../src/lib/planDates';
import {
  approvePlan,
  buildPlan,
  deleteDraft,
  describePlanError,
  fetchCurrentPlan,
  fetchTargets,
  findMainMeal,
  redirectForPlanError,
  shouldRetry,
  shownPlan,
  swapErrorKind,
  swapMealSafely,
  withPlan,
  type PlanProblem,
} from '../../../src/lib/planService';
import { fetchProfile } from '../../../src/lib/profileService';
import { useAndroidBack } from '../../../src/lib/useAndroidBack';
import { useAuthStore } from '../../../src/stores/authStore';
import { colors, fontFamily, fontSize, radius, spacing, text } from '../../../src/theme/tokens';

const EDGES = ['top', 'left', 'right'] as const;
const ICON = { size: 40, color: colors.primary, strokeWidth: 2 } as const;
/** The toast sits just above the pinned footer (button plus the short note above it). */
const TOAST_ABOVE_FOOTER = 124;

interface SwapTarget {
  date: string;
  slot: MealType;
  /** The meal as the user saw it when they tapped Swap. */
  meal: PlanMealResponse;
}

const successHaptic = () => {
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
};

/** The week plan (mockup 15): build it, look at each day, swap a meal, approve it. */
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

  const showPlan = (next: PlanResponse) =>
    queryClient.setQueryData<CurrentPlanResponse | null>(planKey, (now) => withPlan(now, next));
  // A draft that is out of date next to an approved plan: its new version waits there too.
  const build = useMutation({ mutationFn: () => buildPlan(waiting ? { replaceApproved: true } : {}), onSuccess: showPlan });
  const discard = useMutation({
    mutationFn: deleteDraft,
    onSuccess: async () => {
      queryClient.setQueryData<CurrentPlanResponse | null>(planKey, (now) => (now ? { ...now, pendingDraft: undefined } : now));
      setToast('Your approved plan is kept');
      await queryClient.invalidateQueries({ queryKey: planKey });
    },
  });
  const [budgetOpen, setBudgetOpen] = useState(false);
  const [remake, setRemake] = useState<null | 'new' | 'cheaper' | 'diet'>(null);
  const approve = useMutation({
    mutationFn: approvePlan,
    onSuccess: (next) => {
      showPlan(next);
      // The Grocery tab shows the list of the approved plan: load it again.
      void queryClient.invalidateQueries({ queryKey: ['grocery'] });
      successHaptic();
    },
  });

  // Swap. The sheet may be closed while a swap runs: the card keeps its spinner until the answer comes.
  const [swapTarget, setSwapTarget] = useState<SwapTarget | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [swapError, setSwapError] = useState<unknown>(null);
  /** A swap failure that changed the plan under us. Shown above the plan, which is loaded again. */
  const [swapNotice, setSwapNotice] = useState<PlanProblem | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const hideToast = useCallback(() => setToast(null), []);
  // Set before mutate, so a second tap in the same frame sends nothing.
  const swapLock = useRef(false);

  const endSwap = () => {
    setSwapTarget(null);
    setSheetOpen(false);
    setSwapError(null);
  };
  const swap = useMutation({
    mutationFn: ({ planId, target, recheck }: { planId: string; target: SwapTarget; recheck: boolean }) =>
      swapMealSafely(planId, { date: target.date, slot: target.slot }, target.meal, recheck),
    onSuccess: (outcome, { target }) => {
      // A swap changes the grocery total of a waiting draft.
      void queryClient.invalidateQueries({ queryKey: ['grocery', userId] });
      if (outcome.swapped && outcome.plan) showPlan(outcome.plan);
      else queryClient.setQueryData(planKey, outcome.plan);
      const shown = shownPlan(outcome.plan);
      const now = shown ? findMainMeal(shown, target) : undefined;
      if (outcome.swapped) setToast(now ? `Meal swapped to ${now.name}${now.leaveOut?.length ? `. ${leaveOutText(now.leaveOut)}` : ''}` : 'Meal swapped');
      else setToast(now ? `This meal was already swapped to ${now.name}` : 'Your plan was updated');
      successHaptic();
      endSwap();
    },
    onError: (err) => {
      const kind = swapErrorKind(err);
      if (kind === 'reload') {
        setSwapNotice(describePlanError(err, 'swap'));
        endSwap();
        void current.refetch();
      } else if (kind === 'redirect') {
        endSwap();
      } else {
        // Shown in the sheet, which opens again if the user closed it while waiting.
        setSwapError(err);
        setSheetOpen(true);
      }
    },
    onSettled: () => {
      swapLock.current = false;
    },
  });
  const busy = swap.isPending || approve.isPending || build.isPending || discard.isPending;

  const openSwap = (date: string, slot: MealType, meal: PlanMealResponse) => {
    if (busy || swapLock.current) return;
    swap.reset();
    approve.reset();
    build.reset();
    setSwapNotice(null);
    setSwapError(null);
    setSwapTarget({ date, slot, meal });
    setSheetOpen(true);
  };
  const sendSwap = (recheck: boolean) => {
    if (!plan || !swapTarget || swapLock.current) return;
    swapLock.current = true;
    swap.mutate({ planId: plan.id, target: swapTarget, recheck });
  };
  const closeSheet = () => {
    setSheetOpen(false);
    if (!swap.isPending) endSwap();
  };

  const startBuild = () => {
    approve.reset();
    setSwapNotice(null);
    build.mutate();
  };
  const startApprove = (planId: string) => {
    setSwapNotice(null);
    discard.reset();
    approve.mutate(planId);
  };
  const reload = async () => {
    await current.refetch();
    approve.reset();
    build.reset();
    discard.reset();
    setSwapNotice(null);
  };
  const askRemake = (kind: 'new' | 'cheaper' | 'diet') => {
    build.reset();
    approve.reset();
    discard.reset();
    setSwapNotice(null);
    setRemake(kind);
  };

  // A load error from an earlier visit stays until the new answer is in, so it may only redirect when idle.
  const redirect =
    redirectForPlanError(current.isFetching ? null : current.error, 'load') ??
    redirectForPlanError(build.error, 'build') ??
    redirectForPlanError(approve.error, 'approve') ??
    redirectForPlanError(swap.error, 'swap');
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

  const actionProblem = build.error
    ? describePlanError(build.error, 'build')
    : approve.error
      ? describePlanError(approve.error, 'approve')
      : discard.error
        ? { ...describePlanError(discard.error, 'load'), title: "We couldn't remove the new plan" }
        : swapNotice;
  const loadProblem = current.error ? describePlanError(current.error, 'load') : null;
  const problem = actionProblem ?? loadProblem;

  const buildButton = (title: string) => (
    <Button title={title} onPress={startBuild} loading={build.isPending} testID="plan-build" />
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

  if (plan === null) {
    const reloadHelps = actionProblem ? actionProblem.fix === 'reload' : loadProblem !== null;
    return (
      <Screen edges={EDGES} footer={reloadHelps ? reloadButton('Reload') : buildButton(actionProblem ? 'Try again' : 'Build my week')}>
        <TabTitle>Your plan</TabTitle>
        {problem ? <PlanNotice problem={problem} /> : null}
        <CenterMessage
          icon={<CalendarDays {...ICON} />}
          title={build.isPending ? 'Building your week' : 'No plan yet'}
          message={
            build.isPending
              ? 'Picking Indian meals you like and balancing your protein.'
              : "We'll build 7 days of Indian meals that fit your targets, budget and food habits."
          }
        />
      </Screen>
    );
  }

  const isDraft = plan.status === 'draft';
  const budget = profile.data?.weeklyBudgetInr;
  const people = profile.data?.householdSize;
  const changed = numbersChanged(plan, targets.data?.targets, budget);
  const advice = planAdvice(plan, targets.data, changed, indiaToday());
  // One main button: what fixes the problem, else Approve on a draft, else the next step (the grocery list).
  // The API refuses swaps once a plan is approved.
  let footer = isDraft ? (
    <>
      <Text style={styles.footnote} testID="swap-footnote">
        {"You can't swap meals after you approve."}
      </Text>
      <Button
        title="Approve plan"
        onPress={() => startApprove(plan.id)}
        loading={approve.isPending}
        disabled={swap.isPending || discard.isPending}
        testID="plan-approve"
      />
    </>
  ) : (
    <Button title="See grocery list" onPress={() => router.navigate('/grocery')} testID="plan-grocery" />
  );
  if (actionProblem?.fix === 'reload') footer = reloadButton('Reload');
  else if (build.isPending || build.isError || actionProblem?.fix === 'rebuild') footer = buildButton('Build a new plan');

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

        {problem ? <PlanNotice problem={problem}>{actionProblem ? null : reloadButton('Try again', 'secondary')}</PlanNotice> : null}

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
        {changed ? (
          <InfoCard title="Your numbers changed" lines={['This plan was made with your old calories, protein or budget.']} testID="plan-changed">
            <Button title="Make a new plan" variant="secondary" onPress={() => askRemake('new')} disabled={busy} testID="plan-remake" />
          </InfoCard>
        ) : null}

        <PlanWeek
          plan={plan}
          targets={targets.data?.targets}
          onSwap={isDraft ? openSwap : undefined}
          swapping={swap.isPending && swapTarget ? `${swapTarget.date}:${swapTarget.slot}` : null}
          swapDisabled={busy}
          onOpen={(date, slot, meal) => router.push({ pathname: '/recipe/[id]', params: { id: meal.recipeId!, date, slot } })}
          onNewPlan={() => askRemake('diet')}
        />

        {advice ? (
          <InfoCard title={advice.days.length === 1 ? '1 day misses a target' : `${advice.days.length} days miss a target`} lines={[...advice.days, advice.suggestion]} testID="plan-advice">
            {advice.changeCalories ? (
              <Button title="Change calories" variant="secondary" onPress={() => router.push('/targets')} disabled={busy} testID="advice-calories" />
            ) : null}
          </InfoCard>
        ) : null}
        {budget != null && budget > 0 ? (
          <BudgetCard
            costInr={plan.summary.estimatedGroceryCostInr}
            budgetInr={budget}
            disabled={busy}
            onChange={() => setBudgetOpen(true)}
            onCheaper={() => askRemake('cheaper')}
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

      {toast ? <Toast message={toast} bottom={footer ? TOAST_ABOVE_FOOTER : spacing.md} onHide={hideToast} /> : null}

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
          onDone={(next) => {
            const saved = plan.summary.estimatedGroceryCostInr - next.summary.estimatedGroceryCostInr;
            // Next to an approved plan the card compares the grocery totals: a lower food cost does not make those lower.
            setToast(remake === 'cheaper' && saved > 0 && current.data?.status !== 'approved' ? `New plan ready, about ${formatRs(saved)} cheaper` : 'New plan ready. Check it, then approve.');
            setRemake(null);
            successHaptic();
          }}
          onClose={() => setRemake(null)}
        />
      ) : null}

      {swapTarget && sheetOpen ? (
        <SwapSheet
          slot={swapTarget.slot}
          meal={swapTarget.meal}
          pending={swap.isPending}
          problem={swapError ? describePlanError(swapError, 'swap') : null}
          errorKind={swapError ? swapErrorKind(swapError) : null}
          onSwap={() => sendSwap(false)}
          onRetry={() => sendSwap(true)}
          onClose={closeSheet}
        />
      ) : null}
    </View>
  );
}

interface PlanWeekProps {
  plan: PlanResponse;
  targets: MacroTargets | undefined;
  /** Given on a draft plan only. */
  onSwap?: (date: string, slot: MealType, meal: PlanMealResponse) => void;
  /** "date:slot" of the meal being swapped. */
  swapping: string | null;
  /** Another action runs, so the Swap buttons wait. */
  swapDisabled: boolean;
  /** Opens the recipe of a meal. */
  onOpen: (date: string, slot: MealType, meal: PlanMealResponse) => void;
  /** Asks to make a new plan, for a dish that does not fit the diet. */
  onNewPlan: () => void;
}

/** Day picker, day totals and the 4 meals of the chosen day. Opens on today, else on the first day. */
function PlanWeek({ plan, targets, onSwap, swapping, swapDisabled, onOpen, onNewPlan }: PlanWeekProps) {
  const [picked, setPicked] = useState<{ date: string; forward: boolean } | null>(null);
  const today = indiaToday();
  const day = plan.days.find((d) => d.date === picked?.date) ?? plan.days.find((d) => d.date === today) ?? plan.days[0];
  if (!day) return null;

  // The API refuses a swap while another dish does not fit either, and it never swaps a side.
  const unfit = plan.days.flatMap((d) => d.meals).filter((meal) => meal.dietAlert || meal.allergyAlert?.length);
  const swapFixes = unfit.length === 1 && unfit[0]!.kind === 'recipe';

  // A later day slides in from the right, an earlier one from the left. No animation on the first view.
  const entering = picked ? (picked.forward ? FadeInRight : FadeInLeft).duration(220) : undefined;
  return (
    <>
      <DayPicker days={plan.days} selected={day.date} onSelect={(date) => setPicked({ date, forward: date >= day.date })} />
      <Animated.View key={day.date} entering={entering} style={styles.day}>
        <DayTotals day={day} targets={targets} />
        {mealTypeSchema.options.map((slot) => (
          <MealCard
            key={slot}
            slot={slot}
            meals={day.meals.filter((meal) => meal.slot === slot)}
            onSwap={onSwap ? (meal) => onSwap(day.date, slot, meal) : undefined}
            swapping={swapping === `${day.date}:${slot}`}
            swapDisabled={swapDisabled}
            onOpen={(meal) => onOpen(day.date, slot, meal)}
            onNewPlan={onNewPlan}
            swapFixes={swapFixes}
          />
        ))}
      </Animated.View>
    </>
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
  footnote: { fontFamily: fontFamily.medium, fontSize: fontSize.caption, color: colors.inkSoft, textAlign: 'center' },
  disclaimer: { fontFamily: fontFamily.regular, fontSize: fontSize.caption, color: colors.inkSoft, textAlign: 'center' },
});
