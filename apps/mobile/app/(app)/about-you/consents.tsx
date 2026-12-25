import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient, useMutation } from '@tanstack/react-query';
import { Controller, useForm, type Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Check, Lock } from 'lucide-react-native';
import { consentsSchema, type Consents } from '@eat2goal/shared';
import { Button } from '../../../src/components/Button';
import { FlowHeader } from '../../../src/components/FlowHeader';
import { Screen } from '../../../src/components/Screen';
import { saveConsents } from '../../../src/lib/profileService';
import { useProfileDraftStore } from '../../../src/stores/profileDraftStore';
import { colors, radius, text } from '../../../src/theme/tokens';

type Form = { dataProcessing: boolean };

export default function ConsentsScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<Form>({
    // The checkbox starts as false; the shared schema only accepts true, so an untouched box shows its error.
    resolver: zodResolver(consentsSchema) as unknown as Resolver<Form>,
    defaultValues: { dataProcessing: useProfileDraftStore.getState().consentTicked },
  });

  const save = useMutation({
    mutationFn: (values: Consents) => saveConsents(values),
    onSuccess: async () => {
      // About you is finished: forget the answers, the health answer first of all.
      useProfileDraftStore.getState().reset();
      // Home checks the server again, so it must not reuse an older answer.
      await queryClient.invalidateQueries({ queryKey: ['destination'] });
      router.replace('/home');
    },
  });
  const submit = handleSubmit((values) => save.mutate(consentsSchema.parse(values)));

  return (
    <Screen
      gap={14}
      paddingTop={16}
      header={<FlowHeader title="Step 3 of 3" progress={100} onBack={() => router.dismissTo('/about-you/health-check')} />}
      footer={
        <>
          {save.isError ? (
            <Text style={text.error} accessibilityRole="alert" testID="save-error">
              {save.error instanceof Error ? save.error.message : 'Could not save. Please try again.'}
            </Text>
          ) : null}
          <Button title="Finish" onPress={() => void submit()} loading={save.isPending} testID="consents-finish" />
        </>
      }
    >
      <Text style={text.title} accessibilityRole="header">
        One last thing
      </Text>

      <Controller
        control={control}
        name="dataProcessing"
        render={({ field: { value, onChange } }) => (
          <Pressable
            testID="consent-data"
            accessibilityRole="checkbox"
            accessibilityState={{ checked: value }}
            onPress={() => {
              onChange(!value);
              useProfileDraftStore.getState().setConsent(!value);
            }}
            style={styles.card}
          >
            <View style={[styles.box, value ? styles.boxOn : styles.boxOff]}>{value ? <Check size={16} color={colors.white} strokeWidth={3} /> : null}</View>
            <Text style={styles.consentText}>
              I agree that Eat2Goal may store and process my health and nutrition data to generate a personalised meal plan. I can delete my
              data at any time from Profile settings.
            </Text>
          </Pressable>
        )}
      />
      {errors.dataProcessing ? (
        <Text style={text.error} accessibilityRole="alert" testID="consent-error">
          You must accept data processing to continue
        </Text>
      ) : null}

      <View style={styles.note}>
        <Lock size={18} color={colors.inkSoft} strokeWidth={2} />
        <Text style={[text.small, { flex: 1 }]}>
          Your data is stored securely and never sold to third parties. Health answers are encrypted and not readable by our team.
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: 44,
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.card,
    padding: 14,
  },
  box: { width: 24, height: 24, borderRadius: 6, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  boxOn: { backgroundColor: colors.primary },
  boxOff: { backgroundColor: colors.card, borderWidth: 1.5, borderColor: colors.inkSoft },
  consentText: { flex: 1, fontFamily: text.body.fontFamily, fontSize: 14, lineHeight: 21, color: colors.ink },
  note: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
});
