import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { healthConditionsFor } from '@eat2goal/shared';
import { Button } from '../Button';
import { Screen } from '../Screen';
import { fetchProfile, submitHealthCheck } from '../../lib/profileService';
import { hidePlan } from '../../lib/saveProfile';
import { useAuthStore } from '../../stores/authStore';
import { useProfileDraftStore } from '../../stores/profileDraftStore';
import { colors, radius, text } from '../../theme/tokens';

/**
 * One list and one yes/no, in About you and in Profile. "Yes" hides the plan and opens the doctor screen. PRIVACY: the answer never says which condition. It is kept in memory only while About you is
 * open (stores/profileDraftStore.ts), so going back shows it, and is never written to storage or logs.
 */
export function HealthCheckForm({ header, onEligible }: { header: ReactNode; onEligible: () => void }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id);
  const draftSex = useProfileDraftStore((s) => s.body.sex);
  const answer = useProfileDraftStore((s) => s.healthAnyApply);
  // The app was closed midway: ask the server for the gender. If that fails, the full list is shown.
  const profile = useQuery({ queryKey: ['profile', userId], queryFn: fetchProfile, enabled: !draftSex, retry: false });
  const loadingSex = !draftSex && profile.isFetching;
  const conditions = healthConditionsFor(draftSex ?? profile.data?.sex);

  const send = useMutation({
    mutationFn: (anyApply: boolean) => submitHealthCheck({ anyApply }),
    // The query library must not keep a copy of the answer after this screen.
    gcTime: 0,
    onSuccess: (result) => {
      if (result.eligible) {
        onEligible();
        return;
      }
      void hidePlan(queryClient, userId);
      router.replace('/about-you/doctor');
    },
  });

  // Two equal buttons on purpose: a highlighted "No" would push people past a safety question.
  const answerButton = (title: string, anyApply: boolean, testID: string) => (
    <Button
      title={title}
      variant="secondary"
      onPress={() => {
        useProfileDraftStore.getState().setHealth(anyApply);
        send.mutate(anyApply);
      }}
      disabled={loadingSex || send.isPending}
      loading={send.isPending && send.variables === anyApply}
      testID={testID}
    />
  );

  return (
    <Screen
      gap={14}
      paddingTop={16}
      header={header}
      footer={
        <>
          {send.isError ? (
            <Text style={text.error} accessibilityRole="alert" testID="save-error">
              {`Not saved. ${send.error instanceof Error ? send.error.message : 'Something went wrong.'} Please tap your answer again.`}
            </Text>
          ) : null}
          {answer !== null && !send.isPending ? (
            <Text style={[text.small, styles.answer]} testID="health-answer">
              {`Your last answer: ${answer ? 'Yes, one or more' : 'No, none of these'}`}
            </Text>
          ) : null}
          {answerButton('Yes, one or more', true, 'health-yes')}
          {answerButton('No, none of these', false, 'health-no')}
        </>
      }
    >
      <View style={styles.heading}>
        <Text style={text.title} accessibilityRole="header">
          Do any of these apply to you?
        </Text>
        <Text style={styles.intro}>With these, a doctor should set your calories. This helps us know if a plan is right for you.</Text>
      </View>

      <View style={styles.card}>
        {loadingSex ? (
          <ActivityIndicator color={colors.primary} testID="health-loading" />
        ) : (
          conditions.map((condition) => (
            <View key={condition.key} style={styles.row} testID={`condition-${condition.key}`}>
              <View style={styles.dot} />
              <Text style={styles.label}>{condition.label}</Text>
            </View>
          ))
        )}
      </View>

      <Text style={text.small}>You don't need to say which one. We only save yes or no.</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  answer: { textAlign: 'center' },
  heading: { gap: 4 },
  intro: { ...text.body, fontSize: 14, lineHeight: 21 },
  card: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.card, padding: 16, gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  label: { ...text.label, flex: 1, fontSize: 16, lineHeight: 22 },
});
