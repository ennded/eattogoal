import { useState } from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation } from '@tanstack/react-query';
import { healthCheckSchema, type HealthCheck } from '@eat2goal/shared';
import { Button } from '../../../src/components/Button';
import { FlowHeader } from '../../../src/components/FlowHeader';
import { PrivacyNote } from '../../../src/components/PrivacyNote';
import { Screen } from '../../../src/components/Screen';
import { YesNo } from '../../../src/components/YesNo';
import { submitHealthCheck } from '../../../src/lib/profileService';
import { text } from '../../../src/theme/tokens';

const QUESTIONS: Array<{ key: keyof HealthCheck; label: string }> = [
  { key: 'isPregnant', label: 'Are you currently pregnant?' },
  { key: 'isBreastfeeding', label: 'Are you currently breastfeeding?' },
  { key: 'hasKidneyDisease', label: 'Do you have kidney disease?' },
  { key: 'hasLiverDisease', label: 'Do you have liver disease?' },
  { key: 'hasDiabetesType1', label: 'Do you have Type 1 diabetes?' },
  { key: 'hasDiabetesType2', label: 'Do you have Type 2 diabetes?' },
  { key: 'usesInsulin', label: 'Do you use insulin?' },
  { key: 'hasHighCholesterol', label: 'Have you been told you have high cholesterol?' },
  { key: 'hasPcos', label: 'Have you been diagnosed with PCOS?' },
  { key: 'hasEatingDisorder', label: 'Have you been treated for an eating disorder?' },
];

type Answers = Record<keyof HealthCheck, boolean | null>;
const EMPTY = Object.fromEntries(QUESTIONS.map((q) => [q.key, null])) as Answers;

export default function HealthCheckScreen() {
  const router = useRouter();
  // PRIVACY: the answers live only in this screen's state. They are sent once and never stored on the phone.
  const [answers, setAnswers] = useState<Answers>(EMPTY);
  const allAnswered = QUESTIONS.every((q) => answers[q.key] !== null);

  const send = useMutation({
    mutationFn: () => submitHealthCheck(healthCheckSchema.parse(answers)),
    onSuccess: (result) => {
      if (result.eligible) router.push('/about-you/consents');
      else router.replace('/about-you/doctor');
    },
  });

  return (
    <Screen
      gap={14}
      paddingTop={16}
      header={<FlowHeader title="Step 3 of 3" progress={95} onBack={router.canGoBack() ? () => router.back() : undefined} />}
      footer={
        <>
          {send.isError ? (
            <Text style={text.error} accessibilityRole="alert" testID="save-error">
              {send.error instanceof Error ? send.error.message : 'Could not send. Please try again.'}
            </Text>
          ) : null}
          <Button title="Continue" onPress={() => send.mutate()} disabled={!allAnswered} loading={send.isPending} testID="health-continue" />
        </>
      }
    >
      <View style={{ gap: 4 }}>
        <Text style={text.title} accessibilityRole="header">
          A quick health check
        </Text>
        <Text style={{ ...text.body, fontSize: 14, lineHeight: 21 }}>This keeps your plan safe. Answer what you are comfortable with.</Text>
      </View>

      {QUESTIONS.map((q) => (
        <YesNo
          key={q.key}
          testID={`q-${q.key}`}
          question={q.label}
          value={answers[q.key]}
          onChange={(v) => setAnswers((prev) => ({ ...prev, [q.key]: v }))}
        />
      ))}

      <PrivacyNote />
    </Screen>
  );
}
