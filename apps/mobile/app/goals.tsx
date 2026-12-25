import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Clock,
  Dumbbell,
  Egg,
  IndianRupee,
  Info,
  Salad,
  TrendingDown,
  TrendingUp,
  UtensilsCrossed,
} from 'lucide-react-native';
import type { AddOnCard, MainGoalCard } from '@eat2goal/shared';
import { Button } from '../src/components/Button';
import { FlowHeader } from '../src/components/FlowHeader';
import { GoalCard } from '../src/components/GoalCard';
import { Screen } from '../src/components/Screen';
import {
  MAX_GOALS,
  countPicks,
  isBlockedByOpposite,
  isMainGoal,
  toSelection,
  toggleGoal,
  type AnyGoalCard,
} from '../src/lib/goalRules';
import { saveGoals } from '../src/lib/goalsService';
import { useAuthStore } from '../src/stores/authStore';
import { useGoalStore } from '../src/stores/goalStore';
import { useProfileDraftStore } from '../src/stores/profileDraftStore';
import { colors, goalTints, radius, spacing, text } from '../src/theme/tokens';

const ICON_SIZE = 22;

interface CardInfo {
  id: AnyGoalCard;
  label: string;
  description: string;
  icon: (color: string) => ReactNode;
}

const CARDS: CardInfo[] = [
  { id: 'lose', label: 'Lose weight', description: 'Slow, steady fat loss', icon: (c) => <TrendingDown size={ICON_SIZE} color={c} strokeWidth={2} /> },
  { id: 'gain', label: 'Gain weight', description: 'Healthy weight gain', icon: (c) => <TrendingUp size={ICON_SIZE} color={c} strokeWidth={2} /> },
  { id: 'build_muscle', label: 'Build muscle', description: 'More strength from food', icon: (c) => <Dumbbell size={ICON_SIZE} color={c} strokeWidth={2} /> },
  { id: 'eat_healthy', label: 'Eat healthy', description: 'Balanced everyday meals', icon: (c) => <Salad size={ICON_SIZE} color={c} strokeWidth={2} /> },
  { id: 'more_protein', label: 'More protein', description: 'Hit your protein daily', icon: (c) => <Egg size={ICON_SIZE} color={c} strokeWidth={2} /> },
  { id: 'budget', label: 'Eat on a budget', description: 'Good food, less spend', icon: (c) => <IndianRupee size={ICON_SIZE} color={c} strokeWidth={2} /> },
  { id: 'quick_meals', label: 'Quick meals', description: 'Ready in 20 minutes', icon: (c) => <Clock size={ICON_SIZE} color={c} strokeWidth={2} /> },
  { id: 'home_style', label: 'Home-style food', description: 'Like ghar ka khana', icon: (c) => <UtensilsCrossed size={ICON_SIZE} color={c} strokeWidth={2} /> },
];

const LABELS: Record<string, string> = Object.fromEntries(CARDS.map((c) => [c.id, c.label]));

// Shown locked: version 1 does not support these conditions (CLAUDE.md out-of-scope rule).
const COMING_SOON = ['Diabetes-friendly', 'Cholesterol care', 'PCOS care'];

function pairs<T>(items: T[]): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  return rows;
}

export default function GoalsScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const signedIn = useAuthStore((s) => s.status === 'signedIn');
  const mainGoal = useGoalStore((s) => s.mainGoal);
  const addOns = useGoalStore((s) => s.addOns);
  const setPicks = useGoalStore((s) => s.setPicks);
  const [error, setError] = useState<string | null>(null);

  // Back from About you: the picks were already saved and removed from the phone, so show the saved ones.
  useFocusEffect(
    useCallback(() => {
      const saved = useProfileDraftStore.getState().goals;
      if (signedIn && saved && countPicks(useGoalStore.getState()) === 0) setPicks(saved.mainGoal, saved.addOns);
    }, [signedIn, setPicks]),
  );

  const picks = useMemo(() => ({ mainGoal, addOns }), [mainGoal, addOns]);
  const count = countPicks(picks);
  const opposite = mainGoal !== null && (mainGoal === 'lose' || mainGoal === 'gain');
  const oppositeActive = opposite && CARDS.some((c) => isBlockedByOpposite(c.id, picks));
  const selection = toSelection(picks);

  function onToggle(id: AnyGoalCard) {
    const result = toggleGoal(picks, id);
    if (result.error) {
      setError(result.error);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
      return;
    }
    setError(null);
    setPicks(result.picks.mainGoal, result.picks.addOns);
  }

  // Logged out: the picks stay on the phone and are saved right after login.
  // Logged in without saved goals (sent here from Home): save now.
  const save = useMutation({
    mutationFn: async () => {
      if (!selection) throw new Error('Pick at least one main goal.');
      await saveGoals(selection);
      useGoalStore.getState().clearGoals();
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['destination'] });
      router.replace('/home');
    },
  });

  function onContinue() {
    if (!selection) {
      setError('Pick at least one main goal (Lose weight, Gain weight, Build muscle, or Eat healthy)');
      return;
    }
    setError(null);
    if (signedIn) save.mutate();
    else router.push('/login');
  }

  const blockedBy = mainGoal ? LABELS[mainGoal] : '';
  const message = error ?? (save.isError ? (save.error instanceof Error ? save.error.message : 'Could not save your goals. Please try again.') : null);

  return (
    <Screen
      gap={12}
      paddingTop={16}
      header={<FlowHeader title="Step 1 of 3" progress={15} />}
      footer={
        <View style={styles.footer}>
          <Text style={text.smallBold} testID="goal-counter">
            {count} of {MAX_GOALS} selected
          </Text>
          <Button
            title="Continue"
            onPress={onContinue}
            disabled={!selection}
            loading={save.isPending}
            style={styles.fullWidth}
            testID="goals-continue"
          />
        </View>
      }
    >
      <View style={styles.heading}>
        <Text style={styles.title} accessibilityRole="header">
          What do you want to work on?
        </Text>
        <Text style={styles.subtitle}>Pick up to 3. Your main goal is marked.</Text>
      </View>

      <View style={styles.grid}>
        {pairs(CARDS).map((row) => (
          <View key={row[0]!.id} style={styles.row}>
            {row.map((card) => {
              const selected = isMainGoal(card.id) ? mainGoal === card.id : addOns.includes(card.id as AddOnCard);
              const blocked = isBlockedByOpposite(card.id, picks);
              const tint = goalTints[card.id];
              return (
                <GoalCard
                  key={card.id}
                  testID={`goal-${card.id}`}
                  label={card.label}
                  description={blocked ? `Not with ${blockedBy}` : card.description}
                  tint={tint}
                  icon={card.icon(tint.ink)}
                  state={blocked ? 'disabled' : selected ? 'selected' : 'idle'}
                  isMain={selected && mainGoal === (card.id as MainGoalCard)}
                  onPress={() => onToggle(card.id)}
                />
              );
            })}
          </View>
        ))}
      </View>

      {oppositeActive ? (
        <View style={styles.info} testID="opposite-info">
          <Info size={20} color={colors.primary} strokeWidth={2} />
          <Text style={styles.infoText}>
            Lose weight and Gain weight pull in opposite directions, so you can pick only one. Tap {blockedBy} again to
            change.
          </Text>
        </View>
      ) : (
        <View style={styles.lockedRow}>
          {COMING_SOON.map((label) => (
            <GoalCard
              key={label}
              testID={`locked-${label}`}
              label={label}
              description="Coming soon"
              tint={goalTints.locked}
              icon={null}
              state="locked"
            />
          ))}
        </View>
      )}

      {message ? (
        <Text style={text.error} accessibilityRole="alert" testID="goals-error">
          {message}
        </Text>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { gap: 4 },
  title: { ...text.title, fontSize: 26, lineHeight: 31 },
  subtitle: { ...text.body, fontSize: 14, lineHeight: 20 },
  grid: { gap: 10 },
  row: { flexDirection: 'row', gap: 10 },
  lockedRow: { flexDirection: 'row', gap: spacing.xs },
  info: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.card,
    paddingVertical: spacing.sm,
    paddingHorizontal: 14,
  },
  infoText: { flex: 1, fontFamily: text.body.fontFamily, fontSize: 13, lineHeight: 19, color: colors.ink },
  footer: { alignItems: 'center', gap: 10 },
  fullWidth: { alignSelf: 'stretch' },
});
