import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { foodHabitsSchema, type FoodHabits } from '@eat2goal/shared';
import { Button } from '../../../src/components/Button';
import { Chip } from '../../../src/components/Chip';
import { FlowHeader } from '../../../src/components/FlowHeader';
import { Screen } from '../../../src/components/Screen';
import { AllergenInput, CookingStyleInput, DietInput } from '../../../src/components/profile/FoodInputs';
import { REGIONS } from '../../../src/lib/foodChoices';
import { saveFoodHabits } from '../../../src/lib/profileService';
import { useProfileDraftStore } from '../../../src/stores/profileDraftStore';
import { colors, fontFamily, radius, text } from '../../../src/theme/tokens';

type Form = (typeof foodHabitsSchema)['_input'];

export default function FoodScreen() {
  const router = useRouter();
  const [draft] = useState(() => useProfileDraftStore.getState().food);
  const {
    control,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<Form, unknown, FoodHabits>({
    resolver: zodResolver(foodHabitsSchema),
    defaultValues: {
      dietType: draft.dietType,
      allergens: draft.allergens ?? [],
      // "I like / I avoid" needs new logic, so it is hidden (as on the web). The API takes an empty list.
      dislikes: [],
      foodStyle: draft.foodStyle,
      region: draft.region,
    },
  });

  // Kept as it is typed, so going back never loses it.
  useEffect(() => {
    const typed = watch((values) => useProfileDraftStore.getState().setFood(values as Partial<FoodHabits>));
    return () => typed.unsubscribe();
  }, [watch]);

  const save = useMutation({
    mutationFn: (values: FoodHabits) => saveFoodHabits(values),
    onSuccess: () => router.push('/about-you/budget'),
  });
  const submit = handleSubmit((values) => save.mutate(values));

  return (
    <Screen
      gap={16}
      paddingTop={16}
      header={<FlowHeader title="Step 3 of 3" progress={72} onBack={() => router.dismissTo('/about-you/activity')} />}
      footer={
        <>
          {save.isError ? (
            <Text style={text.error} accessibilityRole="alert" testID="save-error">
              {save.error instanceof Error ? save.error.message : 'Could not save. Please try again.'}
            </Text>
          ) : null}
          <Button title="Continue" onPress={() => void submit()} loading={save.isPending} testID="food-continue" />
        </>
      }
    >
      <Text style={text.title} accessibilityRole="header">
        What do you eat?
      </Text>

      <Controller
        control={control}
        name="dietType"
        render={({ field: { value, onChange } }) => <DietInput value={value} onChange={onChange} />}
      />
      {errors.dietType ? <Text style={text.error}>Choose what you eat</Text> : null}

      <View style={styles.group}>
        <Text style={styles.groupTitle}>Food style</Text>
        <Controller
          control={control}
          name="region"
          render={({ field: { value, onChange } }) => (
            <View style={styles.chips}>
              {REGIONS.map((r) => (
                <Chip key={r.value} testID={`region-${r.value}`} label={r.label} selected={value === r.value} onPress={() => onChange(r.value)} />
              ))}
            </View>
          )}
        />
        {errors.region ? <Text style={text.error}>Pick your food style</Text> : null}
      </View>

      <View style={styles.group}>
        <Text style={styles.groupTitle}>Cooking style</Text>
        <Controller
          control={control}
          name="foodStyle"
          render={({ field: { value, onChange } }) => <CookingStyleInput value={value} onChange={onChange} />}
        />
        {errors.foodStyle ? <Text style={text.error}>Pick your cooking style</Text> : null}
      </View>

      <View style={styles.group}>
        <Text style={styles.groupTitle}>
          Allergies <Text style={styles.optional}>(optional)</Text>
        </Text>
        <Controller
          control={control}
          name="allergens"
          render={({ field: { value, onChange } }) => <AllergenInput value={value} onChange={onChange} />}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8 },
  groupTitle: { fontFamily: fontFamily.bold, fontSize: 15, color: colors.ink },
  optional: { fontFamily: fontFamily.regular, color: colors.inkSoft },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, borderRadius: radius.pill },
});
