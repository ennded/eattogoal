import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '../src/components/Button';
import { FlowHeader } from '../src/components/FlowHeader';
import { Screen } from '../src/components/Screen';
import { GoalPicker } from '../src/components/profile/GoalPicker';
import {
  MAX_GOALS,
  countPicks,
  toSelection,
  toggleGoal,
  type AnyGoalCard,
} from '../src/lib/goalRules';
import { saveGoals } from '../src/lib/goalsService';
import { useAuthStore } from '../src/stores/authStore';
import { useGoalStore } from '../src/stores/goalStore';
import { useProfileDraftStore } from '../src/stores/profileDraftStore';
import { text } from '../src/theme/tokens';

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

      <GoalPicker picks={picks} onToggle={onToggle} />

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
  footer: { alignItems: 'center', gap: 10 },
  fullWidth: { alignSelf: 'stretch' },
});
