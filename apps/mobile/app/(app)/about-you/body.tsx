import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { bodySchema } from '@eat2goal/shared';
import { AgePicker } from '../../../src/components/AgePicker';
import { Button } from '../../../src/components/Button';
import { ChoiceTile } from '../../../src/components/Choice';
import { FlowHeader } from '../../../src/components/FlowHeader';
import { PrivacyNote } from '../../../src/components/PrivacyNote';
import { Screen } from '../../../src/components/Screen';
import { useProfileDraftStore } from '../../../src/stores/profileDraftStore';
import { text } from '../../../src/theme/tokens';

// Gender and age only. Height and weight are on the next screen, and the API gets all four together.
const basicsSchema = z.object({ age: bodySchema.shape.age, sex: bodySchema.shape.sex });
type Basics = z.infer<typeof basicsSchema>;

/** Two rows of two tiles. */
const SEX_ROWS = [
  [
    { value: 'male', label: 'Male' },
    { value: 'female', label: 'Female' },
  ],
  [
    { value: 'other', label: 'Other' },
    { value: 'prefer_not_to_say', label: 'Prefer not to say' },
  ],
] as const;

export default function BodyScreen() {
  const router = useRouter();
  // Read once: the form holds the answers, and every change is copied to the draft below.
  const [draft] = useState(() => useProfileDraftStore.getState().body);
  const {
    control,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<Basics>({
    resolver: zodResolver(basicsSchema),
    defaultValues: { age: draft.age, sex: draft.sex },
  });

  // Kept as it is typed, so going back never loses it.
  useEffect(() => {
    const typed = watch((values) => useProfileDraftStore.getState().setBody(values));
    return () => typed.unsubscribe();
  }, [watch]);

  const submit = handleSubmit(() => router.push('/about-you/body-size'));

  const ageError = errors.age ? (errors.age.type === 'invalid_type' ? 'Enter your age' : errors.age.message) : undefined;

  return (
    <Screen
      gap={20}
      paddingTop={20}
      // Back to Goals, never to the login.
      header={<FlowHeader title="Step 2 of 3" progress={40} onBack={() => router.dismissTo('/goals')} />}
      footer={<Button title="Continue" onPress={() => void submit()} testID="body-continue" />}
    >
      <Text style={text.title} accessibilityRole="header">
        Tell us a little about you
      </Text>

      <View style={styles.block}>
        <Text style={styles.heading}>Gender</Text>
        <Controller
          control={control}
          name="sex"
          render={({ field: { value, onChange } }) => (
            <View style={styles.tileRows}>
              {SEX_ROWS.map((row) => (
                <View key={row[0].value} style={styles.tiles}>
                  {row.map((option) => (
                    <ChoiceTile
                      key={option.value}
                      testID={`sex-${option.value}`}
                      label={option.label}
                      selected={value === option.value}
                      onPress={() => onChange(option.value)}
                    />
                  ))}
                </View>
              ))}
            </View>
          )}
        />
        {errors.sex ? <Text style={text.error}>Choose an option</Text> : null}
        <Text style={text.small}>
          We use this to work out your calories and choose the right health questions. If Male or Female doesn't fit, choose Other.
        </Text>
      </View>

      <View style={styles.block}>
        <Text style={styles.heading}>Age</Text>
        <Controller
          control={control}
          name="age"
          render={({ field: { value, onChange } }) => <AgePicker value={value} onChange={onChange} />}
        />
        {ageError ? (
          <Text style={text.error} accessibilityRole="alert">
            {ageError}
          </Text>
        ) : null}
      </View>

      <PrivacyNote />
    </Screen>
  );
}

const styles = StyleSheet.create({
  block: { gap: 10 },
  heading: { ...text.label, fontSize: 15, fontFamily: 'PlusJakartaSans_700Bold' },
  tileRows: { gap: 8 },
  tiles: { flexDirection: 'row', gap: 8 },
});
