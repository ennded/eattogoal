import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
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
import { colors, fontFamily, text } from '../../../src/theme/tokens';

const sizeSchema = z.object({ heightCm: bodySchema.shape.heightCm, weightKg: bodySchema.shape.weightKg });
type Size = z.infer<typeof sizeSchema>;

const CM_PER_INCH = 2.54;
type HeightUnit = 'cm' | 'ft';
/** 5 ft 7 in, from a whole number of inches. */
export const formatFeetInches = (inches: number) => `${Math.floor(inches / 12)} ft ${inches % 12} in`;

/** Small cm | ft switch shown next to the Height title. */
function UnitSwitch({ unit, onChange }: { unit: HeightUnit; onChange: (unit: HeightUnit) => void }) {
  return (
    <View style={switchStyles.row} accessibilityRole="radiogroup">
      {(['cm', 'ft'] as const).map((u) => (
        <Pressable
          key={u}
          testID={`unit-${u}`}
          accessibilityRole="radio"
          accessibilityLabel={u === 'cm' ? 'Centimetres' : 'Feet and inches'}
          accessibilityState={{ selected: unit === u }}
          hitSlop={{ top: 8, bottom: 8 }}
          onPress={() => onChange(u)}
          style={[switchStyles.pill, unit === u && switchStyles.pillOn]}
        >
          <Text style={[switchStyles.text, { color: unit === u ? colors.white : colors.ink }]}>{u}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const switchStyles = StyleSheet.create({
  row: { flexDirection: 'row', borderRadius: 999, borderWidth: 1, borderColor: colors.line, padding: 2 },
  pill: { minWidth: 36, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  pillOn: { backgroundColor: colors.primary },
  text: { fontFamily: fontFamily.semibold, fontSize: 13 },
});

export default function BodySizeScreen() {
  // Height is always saved in cm. The feet and inches view is only a different way to set and read it.
  const [heightUnit, setHeightUnit] = useState<HeightUnit>('cm');
  const router = useRouter();
  const draft = useProfileDraftStore((s) => s.body);
  const {
    control,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<Size>({
    resolver: zodResolver(sizeSchema),
    defaultValues: { heightCm: draft.heightCm, weightKg: draft.weightKg },
  });

  // Kept as it is typed, so going back never loses it.
  useEffect(() => {
    const typed = watch((values) => useProfileDraftStore.getState().setBody(values));
    return () => typed.unsubscribe();
  }, [watch]);

  // Opened without gender and age (for example after the app was closed): start from the first screen.
  const hasBasics = draft.age !== undefined && draft.sex !== undefined;
  useEffect(() => {
    if (!hasBasics) router.replace('/about-you/body');
  }, [hasBasics, router]);

  const save = useMutation({
    mutationFn: (size: Size) => saveBody(bodySchema.parse({ age: draft.age, sex: draft.sex, ...size })),
    onSuccess: () => router.push('/about-you/activity'),
  });

  const submit = handleSubmit((size) => save.mutate(size));

  return (
    <Screen
      gap={16}
      paddingTop={20}
      header={<FlowHeader title="Step 2 of 3" progress={50} onBack={() => router.dismissTo('/about-you/body')} />}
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
          render={({ field: { value, onChange } }) =>
            heightUnit === 'cm' ? (
              <SliderField
                title="Height"
                titleRight={<UnitSwitch unit={heightUnit} onChange={setHeightUnit} />}
                ariaLabel="Height (cm)"
                unit="cm"
                value={value}
                min={100}
                max={250}
                minLabel="100 cm"
                maxLabel="250 cm"
                fineButtons
                startAt={165}
                onChange={onChange}
              />
            ) : (
              <SliderField
                title="Height"
                titleRight={<UnitSwitch unit={heightUnit} onChange={setHeightUnit} />}
                ariaLabel="Height (ft)"
                unit=""
                // The slider works in whole inches; the saved value stays in cm.
                value={typeof value === 'number' ? Math.round(value / CM_PER_INCH) : undefined}
                min={40}
                max={98}
                minLabel="3 ft 4 in"
                maxLabel="8 ft 2 in"
                formatValue={formatFeetInches}
                fineButtons
                startAt={65}
                onChange={(inches) => onChange(Math.round(inches * CM_PER_INCH))}
              />
            )
          }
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
              fineButtons
              startAt={60}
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
