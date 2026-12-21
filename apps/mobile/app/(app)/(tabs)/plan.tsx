import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { CalendarDays, Check, CircleAlert, WifiOff } from 'lucide-react-native';
import Animated, { FadeInLeft, FadeInRight } from 'react-native-reanimated';
import { mealTypeSchema, type MacroTargets, type PlanResponse } from '@eat2goal/shared';
import { Button } from '../../../src/components/Button';
import { CenterMessage } from '../../../src/components/CenterMessage';
import { Screen } from '../../../src/components/Screen';
import { TabTitle } from '../../../src/components/TabTitle';
import { DayPicker } from '../../../src/components/plan/DayPicker';
import { DayTotals } from '../../../src/components/plan/DayTotals';
import { MealCard } from '../../../src/components/plan/MealCard';
import { PlanNotice } from '../../../src/components/plan/PlanNotice';
import { PlanSkeleton } from '../../../src/components/plan/PlanSkeleton';
import { indiaToday, weekLabel } from '../../../src/lib/planDates';
import {
  approvePlan,
  buildPlan,
  describePlanError,
  fetchCurrentPlan,
  fetchTargets,
  redirectForPlanError,
  shouldRetry,
} from '../../../src/lib/planService';
import { useAuthStore } from '../../../src/stores/authStore';
import { colors, fontFamily, fontSize, radius, spacing, text } from '../../../src/theme/tokens';

const EDGES = ['top', 'left', 'right'] as const;
const ICON = { size: 40, color: colors.primary, strokeWidth: 2 } as const;

/** The week plan (mockup 15): build it, look at each day, approve it. */
export default function PlanScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id);
  const planKey = ['plan', userId];

  const current = useQuery({ queryKey: planKey, queryFn: fetchCurrentPlan, retry: shouldRetry });
  const plan = current.data;
  const targets = useQuery({
    queryKey: ['targets', userId],
    queryFn: fetchTargets,
    retry: shouldRetry,
    enabled: Boolean(plan),
  });

  const showPlan = (next: PlanResponse) => queryClient.setQueryData(planKey, next);
  const build = useMutation({ mutationFn: buildPlan, onSuccess: showPlan });
  const approve = useMutation({
    mutationFn: approvePlan,
    onSuccess: (next) => {
      showPlan(next);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    },
  });

  const startBuild = () => {
    approve.reset();
    build.mutate();
  };
  const reload = async () => {
    await current.refetch();
    approve.reset();
    build.reset();
  };

  // A load error from an earlier visit stays until the new answer is in, so it may only redirect when idle.
  const redirect =
    redirectForPlanError(current.isFetching ? null : current.error, 'load') ??
    redirectForPlanError(build.error, 'build') ??
    redirectForPlanError(approve.error, 'approve');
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
      : null;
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
  // One main button: what fixes the problem, else Approve.
  let footer = isDraft ? (
    <Button title="Approve plan" onPress={() => approve.mutate(plan.id)} loading={approve.isPending} testID="plan-approve" />
  ) : undefined;
  if (actionProblem?.fix === 'reload') footer = reloadButton('Reload');
  else if (build.isPending || build.isError || actionProblem?.fix === 'rebuild') footer = buildButton('Build a new plan');

  return (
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

      <PlanWeek plan={plan} targets={targets.data?.targets} />

      {targets.isError ? (
        <Text style={text.small} testID="targets-error">
          Your daily targets could not be loaded, so only the plan's own numbers are shown.
        </Text>
      ) : null}
      {plan.warnings.map((warning) => (
        <Text key={warning} style={text.small}>
          {`Note: ${warning}`}
        </Text>
      ))}
      <Text style={styles.disclaimer}>General wellness guidance, not medical advice.</Text>
    </Screen>
  );
}

/** Day picker, day totals and the 4 meals of the chosen day. Opens on today, else on the first day. */
function PlanWeek({ plan, targets }: { plan: PlanResponse; targets: MacroTargets | undefined }) {
  const [picked, setPicked] = useState<{ date: string; forward: boolean } | null>(null);
  const today = indiaToday();
  const day = plan.days.find((d) => d.date === picked?.date) ?? plan.days.find((d) => d.date === today) ?? plan.days[0];
  if (!day) return null;

  // A later day slides in from the right, an earlier one from the left. No animation on the first view.
  const entering = picked ? (picked.forward ? FadeInRight : FadeInLeft).duration(220) : undefined;
  return (
    <>
      <DayPicker days={plan.days} selected={day.date} onSelect={(date) => setPicked({ date, forward: date >= day.date })} />
      <Animated.View key={day.date} entering={entering} style={styles.day}>
        <DayTotals day={day} targets={targets} />
        {mealTypeSchema.options.map((slot) => (
          <MealCard key={slot} slot={slot} meals={day.meals.filter((meal) => meal.slot === slot)} />
        ))}
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  heading: { gap: spacing.xxs },
  meta: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 3 },
  badgeDraft: { backgroundColor: colors.accentTint },
  badgeApproved: { backgroundColor: colors.primaryTint },
  badgeText: { fontFamily: fontFamily.bold, fontSize: fontSize.caption },
  day: { gap: 10 },
  disclaimer: { fontFamily: fontFamily.regular, fontSize: fontSize.caption, color: colors.inkSoft, textAlign: 'center' },
});
