import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { CalendarDays, CircleAlert, WifiOff } from 'lucide-react-native';
import type { CurrentPlanResponse, GroceryPreviewResponse, MealType, PlanResponse } from '@eat2goal/shared';
import { BackHeader } from '../../src/components/BackHeader';
import { Button } from '../../src/components/Button';
import { CenterMessage } from '../../src/components/CenterMessage';
import { Screen } from '../../src/components/Screen';
import { Toast } from '../../src/components/Toast';
import { BudgetSheet } from '../../src/components/plan/BudgetSheet';
import { DishSheet } from '../../src/components/plan/DishSheet';
import { FoodAtHome } from '../../src/components/plan/FoodAtHome';
import { MakingWeek } from '../../src/components/plan/MakingWeek';
import { PlanNotice } from '../../src/components/plan/PlanNotice';
import { PlanSkeleton } from '../../src/components/plan/PlanSkeleton';
import { RemakeSheet } from '../../src/components/plan/RemakeSheet';
import { InfoCard } from '../../src/components/plan/InfoCard';
import { UncheckedHomeCard, useHomeEstimate } from '../../src/components/plan/UncheckedHomeCard';
import { ReviewDayCard } from '../../src/components/plan/ReviewDayCard';
import { formatRs } from '../../src/lib/budgetRules';
import { formatNumber } from '../../src/lib/format';
import { budgetVerdict, rangeText } from '../../src/lib/priceText';
import { fetchGroceryPreview, isLowestFound, overBudgetInr, unpricedText } from '../../src/lib/groceryService';
import { dateLabel, indiaToday, weekLabel } from '../../src/lib/planDates';
import { approvePlan, describePlanError, fetchCurrentPlan, redirectForPlanError, shouldRetry, shownPlan, withPlan } from '../../src/lib/planService';
import { fetchProfile } from '../../src/lib/profileService';
import { useBuildPlan } from '../../src/lib/useBuildPlan';
import { usePlanChanges } from '../../src/lib/usePlanChanges';
import { useAuthStore } from '../../src/stores/authStore';
import { colors, fontFamily, fontSize, radius, spacing, text } from '../../src/theme/tokens';

const ICON = { size: 40, color: colors.primary, strokeWidth: 2 } as const;
/** The toast sits above the pinned footer: the short note, the button and the space at the bottom of the phone. */
const TOAST_ABOVE_FOOTER = 140;

interface CostsProps {
  plan: PlanResponse;
  grocery: GroceryPreviewResponse | undefined;
  failed: boolean;
  budget: number | null | undefined;
  disabled: boolean;
  onRaise: () => void;
  onHome: () => void;
}

/** The week in numbers: daily average, plan cost, and the grocery total against the budget. */
function WeekSummary({ plan, grocery, failed, budget, disabled, onRaise, onHome }: CostsProps) {
  const { averages, estimatedGroceryCostInr } = plan.summary;
  const missed = plan.days.filter((day) => (day.misses?.length ?? 0) > 0 || !day.checkPassed).length;
  const total = grocery ? Math.round(grocery.totalCostInr) : null;
  const over = total !== null && budget != null && budget > 0 ? total - budget : null;
  const lowest = grocery !== undefined && budget != null && isLowestFound(plan, grocery.totalCostInr, budget);
  const verdict = grocery?.prices && budget != null && budget > 0 ? budgetVerdict(grocery.totalCostInr, grocery.prices, budget) : null;
  const unpriced = grocery ? unpricedText(grocery.unpricedCount) : null;
  return (
    <View style={styles.card} testID="review-summary">
      <View style={styles.line}>
        <Text style={styles.label}>Average day</Text>
        <Text style={styles.value}>{`${formatNumber(averages.kcal)} kcal · ${formatNumber(averages.protein)} g protein`}</Text>
      </View>
      <View style={styles.line}>
        <Text style={styles.label}>Plan cost</Text>
        <Text style={styles.value} testID="review-plan-cost">{`About ${formatRs(Math.round(estimatedGroceryCostInr))}`}</Text>
      </View>
      <View style={styles.line}>
        <Text style={styles.label}>Groceries to buy</Text>
        <Text style={styles.value} testID="review-grocery-total">
          {grocery?.prices ? rangeText(grocery.prices) : total !== null ? `About ${formatRs(total)}` : failed ? 'Not available now' : 'Working it out...'}
          {total !== null && budget != null && budget > 0 ? <Text style={styles.of}>{` of ${formatRs(budget)}`}</Text> : null}
        </Text>
      </View>
      {over !== null && over > 0 ? (
        <View style={styles.overBox}>
          {verdict ? <Text style={styles.overText} testID="review-budget-state">{verdict.text}</Text> : null}
          <Text style={styles.overText} testID="review-budget">
            {`About ${formatRs(over)} over your weekly budget. Shops sell full packs.`}
          </Text>
          {lowest ? <Text style={text.small} testID="review-no-fit">{`No plan fits your budget yet. Lowest total we found: ${formatRs(total!)}.`}</Text> : null}
          <Button title="Raise budget" variant="secondary" onPress={onRaise} disabled={disabled} testID="review-raise" />
          <Button title="Mark food at home" variant="secondary" onPress={onHome} disabled={disabled} testID="review-home" />
        </View>
      ) : over !== null ? (
        <Text style={[styles.verdict, { color: verdict?.state === 'close' ? colors.accentText : colors.proteinText }]} testID="review-budget">
          {verdict?.text ?? 'Within your weekly budget'}
        </Text>
      ) : null}
      {grocery?.restOfDay ? <Text style={text.small}>{`With what you still need on ${dateLabel(grocery.restOfDay)}.`}</Text> : null}
      {unpriced ? <Text style={text.small}>{unpriced}</Text> : null}
      <Text style={[styles.verdict, { color: missed > 0 ? colors.accentText : colors.proteinText }]} testID="review-missed">
        {missed === 0 ? 'Every day meets your targets' : missed === 1 ? '1 day misses a target' : `${missed} days miss a target`}
      </Text>
    </View>
  );
}

/** The final list: the whole week, what it costs, and one last chance to swap before approving. */
export default function PlanReviewScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id);
  const planKey = ['plan', userId];
  const current = useQuery({ queryKey: planKey, queryFn: fetchCurrentPlan, retry: shouldRetry });
  const plan = shownPlan(current.data);
  const waiting = current.data?.pendingDraft !== undefined;
  const isDraft = plan?.status === 'draft';
  const profile = useQuery({ queryKey: ['profile', userId], queryFn: fetchProfile, retry: shouldRetry });
  const grocery = useQuery({
    queryKey: ['grocery', userId, 'preview', plan?.id],
    queryFn: () => fetchGroceryPreview(plan!.id),
    enabled: isDraft,
    retry: shouldRetry,
  });

  const estimate = useHomeEstimate(isDraft).data;

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/plan'));
  const showPlan = (next: PlanResponse) => queryClient.setQueryData<CurrentPlanResponse | null>(planKey, (now) => withPlan(now, next));
  const changes = usePlanChanges(current.data, () => void current.refetch());
  const approve = useMutation({
    mutationFn: approvePlan,
    onSuccess: (next) => {
      showPlan(next);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      // The Grocery tab shows the list of the approved plan, and the Plan tab today's meals from before: load both again.
      void queryClient.invalidateQueries({ queryKey: ['grocery'] });
      void queryClient.invalidateQueries({ queryKey: planKey });
      goBack();
    },
  });
  const build = useBuildPlan(plan, waiting ? { replaceApproved: true } : {}, (next) => {
    approve.reset();
    changes.clear();
    showPlan(next);
  });
  const busy = changes.pending || approve.isPending;
  const [budgetOpen, setBudgetOpen] = useState(false);
  const [homeOpen, setHomeOpen] = useState(false);
  const [remake, setRemake] = useState<null | 'new' | 'home'>(null);

  const redirect =
    redirectForPlanError(current.isFetching ? null : current.error, 'load') ??
    redirectForPlanError(approve.error, 'approve') ??
    redirectForPlanError(build.error, 'build') ??
    redirectForPlanError(changes.error, 'swap');
  useEffect(() => {
    if (redirect) router.replace(redirect);
  }, [redirect, router]);

  const { swap, remove, openOptions } = changes;
  const open = useCallback((date: string, slot: MealType) => openOptions(date, slot), [openOptions]);
  const header = <BackHeader title="Your week" onBack={goBack} />;

  if (redirect || current.isPending) {
    return (
      <Screen header={header} gap={14} paddingTop={spacing.xs}>
        <PlanSkeleton />
      </Screen>
    );
  }
  if (build.isPending) {
    return (
      <Screen header={header}>
        <MakingWeek />
      </Screen>
    );
  }
  if (!plan || !isDraft) {
    const problem = plan === undefined ? describePlanError(current.error, 'load') : null;
    return (
      <Screen
        header={header}
        footer={
          problem ? (
            <Button title="Try again" onPress={() => void current.refetch()} loading={current.isFetching} testID="review-retry" />
          ) : (
            <Button title="Back to plan" onPress={goBack} testID="review-back" />
          )
        }
      >
        <CenterMessage
          icon={problem?.offline ? <WifiOff {...ICON} /> : problem ? <CircleAlert {...ICON} /> : <CalendarDays {...ICON} />}
          title={problem?.title ?? (plan ? 'Your plan is approved' : 'No plan yet')}
          message={problem?.message ?? (plan ? 'There is nothing left to approve.' : 'Build your week first.')}
        />
      </Screen>
    );
  }

  if (homeOpen) {
    const close = () => setHomeOpen(false);
    return <FoodAtHome onDone={() => { close(); setRemake('home'); }} onBack={close} />;
  }

  const over = overBudgetInr(grocery.data?.totalCostInr ?? 0, profile.data?.weeklyBudgetInr);
  const problem = build.error ? describePlanError(build.error, 'build') : approve.error ? describePlanError(approve.error, 'approve') : changes.notice;
  const reload = async () => {
    await Promise.all([current.refetch(), grocery.refetch()]);
    approve.reset();
    build.reset();
    changes.clear();
  };
  const startApprove = () => {
    changes.clear();
    approve.mutate(plan.id);
  };
  const today = indiaToday();

  // One main button: what fixes the problem, else Approve.
  let footer = (
    <>
      {over > 0 ? (
        <Text style={[styles.verdict, styles.center, { color: colors.accentText }]} testID="approve-over">
          {`Groceries are about ${formatRs(over)} over your budget. You can still approve.`}
        </Text>
      ) : null}
      <Text style={styles.footnote} testID="swap-footnote">
        After you approve, you can change meals from tomorrow on.
      </Text>
      <Button title="Approve plan" onPress={startApprove} loading={approve.isPending} disabled={busy} testID="plan-approve" />
    </>
  );
  if (problem?.fix === 'reload') footer = <Button title="Reload" onPress={() => void reload()} loading={current.isFetching} testID="plan-reload" />;
  else if (build.isError || problem?.fix === 'rebuild') {
    footer = <Button title={problem?.fix === 'rebuild' ? 'Build a new plan' : 'Try again'} onPress={() => build.mutate()} testID="plan-build" />;
  }

  return (
    <View style={styles.flex}>
      <Screen header={header} footer={footer} gap={12} paddingTop={spacing.xs}>
        <Text style={text.small}>{`${weekLabel(plan.days)}. Tap a dish for more options, or the arrows to swap it.`}</Text>
        {problem ? <PlanNotice problem={problem} /> : null}
        {plan.ownDishesLeftOut?.length ? (
          <InfoCard title="Your own dishes are not in this plan" lines={[`A new plan does not take them over: ${plan.ownDishesLeftOut.join(', ')}.`, 'You can add them again.']} testID="own-left-out">
            <Button title="Open My dishes" variant="secondary" onPress={() => router.push('/own-dish')} disabled={busy} testID="own-left-out-open" />
          </InfoCard>
        ) : null}
        {plan.wantedNotes?.length ? <InfoCard title="Foods you want" lines={plan.wantedNotes} testID="wanted-notes" /> : null}
        {estimate?.unchecked ? <UncheckedHomeCard disabled={busy} onCheck={() => setHomeOpen(true)} /> : null}
        <WeekSummary plan={plan} grocery={grocery.data} failed={grocery.isError} budget={profile.data?.weeklyBudgetInr} disabled={busy} onRaise={() => setBudgetOpen(true)} onHome={() => setHomeOpen(true)} />
        {plan.days.map((day) => {
          const locked = waiting && day.date <= today;
          return (
            <ReviewDayCard
              key={day.date}
              day={day}
              note={locked ? 'Stays as it is in your approved plan.' : undefined}
              onSwap={locked ? undefined : swap}
              onRemove={locked ? undefined : remove}
              onOpen={locked ? undefined : open}
              openHint="See more options"
              changing={changes.changing?.startsWith(day.date) ? (changes.changing.split(':')[1] as MealType) : null}
              disabled={busy}
              testID={`review-${day.date}`}
            />
          );
        })}
        <Text style={styles.footnote}>General wellness guidance, not medical advice.</Text>
      </Screen>
      {changes.toast ? <Toast {...changes.toast} bottom={TOAST_ABOVE_FOOTER} /> : null}
      {budgetOpen && profile.data?.weeklyBudgetInr != null && profile.data.householdSize != null ? (
        <BudgetSheet
          budgetInr={profile.data.weeklyBudgetInr}
          householdSize={profile.data.householdSize}
          treatMealsPerWeek={profile.data.treatMealsPerWeek ?? 0}
          onSaved={(saved) => {
            queryClient.setQueryData(['profile', userId], saved);
            setBudgetOpen(false);
            setRemake('new');
          }}
          onClose={() => setBudgetOpen(false)}
        />
      ) : null}
      {remake && current.data ? (
        <RemakeSheet
          current={current.data}
          forHome={remake === 'home'}
          onDone={() => {
            approve.reset();
            changes.clear();
            setRemake(null);
          }}
          onClose={() => setRemake(null)}
        />
      ) : null}
      {changes.sheet ? <DishSheet plan={changes.sheet.plan} userId={userId} state={changes.sheet} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.cardLarge, padding: spacing.md, gap: spacing.xs },
  line: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', columnGap: spacing.xs },
  label: { fontFamily: fontFamily.medium, fontSize: fontSize.label, color: colors.inkSoft },
  value: { fontFamily: fontFamily.extrabold, fontSize: fontSize.body, color: colors.ink },
  of: { fontFamily: fontFamily.medium, fontSize: fontSize.small, color: colors.inkSoft },
  verdict: { fontFamily: fontFamily.bold, fontSize: fontSize.small },
  overBox: { gap: spacing.xs, backgroundColor: colors.accentTint, borderRadius: radius.input, padding: spacing.sm },
  overText: { fontFamily: fontFamily.extrabold, fontSize: fontSize.body, color: colors.accentText },
  center: { textAlign: 'center' },
  footnote: { fontFamily: fontFamily.medium, fontSize: fontSize.caption, color: colors.inkSoft, textAlign: 'center' },
});
