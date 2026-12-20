import { useEffect } from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { z } from 'zod';
import { bodySchema } from '@eat2goal/shared';
import { Button } from '../../../src/components/Button';
import { FlowHeader } from '../../../src/components/FlowHeader';
import { PrivacyNote } from '../../../src/components/PrivacyNote';
import { Screen } from '../../../src/components/Screen';
import { SliderField } from '../../../src/components/SliderField';
import { saveBody } from '../../../src/lib/profileService';
import { useProfileDraftStore } from '../../../src/stores/profileDraftStore';
import { text } from '../../../src/theme/tokens';

const sizeSchema = z.object({ heightCm: bodySchema.shape.heightCm, weightKg: bodySchema.shape.weightKg });
type Size = z.infer<typeof sizeSchema>;

export default function BodySizeScreen() {
  const router = useRouter();
  const draft = useProfileDraftStore((s) => s.body);
  const setBody = useProfileDraftStore((s) => s.setBody);
  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<Size>({
    resolver: zodResolver(sizeSchema),
    defaultValues: { heightCm: draft.heightCm, weightKg: draft.weightKg },
  });

  // Opened without gender and age (for example after the app was closed): start from the first screen.
  const hasBasics = draft.age !== undefined && draft.sex !== undefined;
  useEffect(() => {
    if (!hasBasics) router.replace('/about-you/body');
  }, [hasBasics, router]);

  const save = useMutation({
    mutationFn: (size: Size) => saveBody(bodySchema.parse({ age: draft.age, sex: draft.sex, ...size })),
    onSuccess: (_profile, size) => {
      setBody(size);
      router.push('/about-you/activity');
    },
  });

  const submit = handleSubmit((size) => save.mutate(size));

  return (
    <Screen
      gap={16}
      paddingTop={20}
      header={<FlowHeader title="Step 2 of 3" progress={50} onBack={() => router.back()} />}
      footer={
        <>
          {save.isError ? (
            <Text style={text.error} accessibilityRole="alert" testID="save-error">
              {save.error instanceof Error ? save.error.message : 'Could not save. Please try again.'}
            </Text>
          ) : null}
          <Button title="Continue" onPress={() => void submit()} loading={save.isPending} testID="size-continue" />
        </>
      }
    >
      <Text style={text.title} accessibilityRole="header">
        Height and weight
      </Text>

      <View style={{ gap: 6 }}>
        <Controller
          control={control}
          name="heightCm"
          render={({ field: { value, onChange } }) => (
            <SliderField
              title="Height"
              ariaLabel="Height (cm)"
              unit="cm"
              value={value}
              min={100}
              max={250}
              minLabel="100 cm"
              maxLabel="250 cm"
              onChange={onChange}
            />
          )}
        />
        {errors.heightCm ? <Text style={text.error}>Move the slider to set your height</Text> : null}
      </View>

      <View style={{ gap: 6 }}>
        <Controller
          control={control}
          name="weightKg"
          render={({ field: { value, onChange } }) => (
            <SliderField
              title="Weight"
              ariaLabel="Weight (kg)"
              unit="kg"
              value={value}
              min={20}
              max={300}
              minLabel="20 kg"
              maxLabel="300 kg"
              onChange={onChange}
            />
          )}
        />
        {errors.weightKg ? <Text style={text.error}>Move the slider to set your weight</Text> : null}
      </View>

      <PrivacyNote />
    </Screen>
  );
}
