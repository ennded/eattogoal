import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { Egg, Leaf, Sprout } from 'lucide-react-native';
import { foodHabitsSchema, type FoodHabits } from '@eat2goal/shared';
import { Button } from '../../../src/components/Button';
import { Chip } from '../../../src/components/Chip';
import { FlowHeader } from '../../../src/components/FlowHeader';
import { FoodMark, NONVEG_BROWN, VEG_GREEN } from '../../../src/components/FoodMark';
import { Screen } from '../../../src/components/Screen';
import { saveFoodHabits } from '../../../src/lib/profileService';
import { useProfileDraftStore } from '../../../src/stores/profileDraftStore';
import { colors, fontFamily, radius, text } from '../../../src/theme/tokens';

type Form = (typeof foodHabitsSchema)['_input'];

const DIETS: Array<{ value: FoodHabits['dietType']; label: string; mark: ReactNode }> = [
  { value: 'veg', label: 'Veg', mark: <FoodMark color={VEG_GREEN} /> },
  {
    value: 'egg',
    label: 'Veg + egg',
    mark: (
      <View style={{ flexDirection: 'row', gap: 3, alignItems: 'center' }}>
        <FoodMark color={VEG_GREEN} />
        <Egg size={15} color={colors.inkSoft} strokeWidth={2} />
      </View>
    ),
  },
  { value: 'nonveg', label: 'Non-veg', mark: <FoodMark color={NONVEG_BROWN} /> },
  { value: 'jain', label: 'Jain', mark: <Sprout size={16} color={colors.inkSoft} strokeWidth={2} /> },
  { value: 'vegan', label: 'Vegan', mark: <Leaf size={16} color={colors.inkSoft} strokeWidth={2} /> },
];

const REGIONS: Array<{ value: FoodHabits['region']; label: string }> = [
  { value: 'pan_indian', label: 'Pan-Indian' },
  { value: 'north_indian', label: 'North Indian' },
  { value: 'south_indian', label: 'South Indian' },
  { value: 'maharashtrian', label: 'Maharashtrian' },
  { value: 'gujarati', label: 'Gujarati' },
  { value: 'bengali', label: 'Bengali' },
  { value: 'punjabi', label: 'Punjabi' },
];

const STYLES: Array<{ value: FoodHabits['foodStyle']; label: string }> = [
  { value: 'home', label: 'Home-style' },
  { value: 'mixed', label: 'Mixed' },
  { value: 'modern', label: 'Modern' },
];

const ALLERGENS: Array<{ value: FoodHabits['allergens'][number]; label: string }> = [
  { value: 'milk', label: 'Milk' },
  { value: 'egg', label: 'Egg' },
  { value: 'peanut', label: 'Peanut' },
  { value: 'tree_nut', label: 'Tree nuts' },
  { value: 'soy', label: 'Soy' },
  { value: 'gluten', label: 'Gluten' },
  { value: 'sesame', label: 'Sesame' },
  { value: 'fish', label: 'Fish' },
  { value: 'shellfish', label: 'Shellfish' },
  { value: 'mustard', label: 'Mustard' },
];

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
        render={({ field: { value, onChange } }) => (
          <View style={styles.tiles}>
            {DIETS.map((diet) => {
              const on = value === diet.value;
              return (
                <Pressable
                  key={diet.value}
                  testID={`diet-${diet.value}`}
                  accessibilityRole="button"
                  accessibilityLabel={diet.label}
                  accessibilityState={{ selected: on }}
                  onPress={() => {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
                    onChange(diet.value);
                  }}
                  style={[styles.tile, on ? styles.tileOn : styles.tileOff]}
                >
                  {diet.mark}
                  <Text style={[styles.tileText, { fontFamily: on ? fontFamily.bold : fontFamily.semibold, color: on ? colors.primary : colors.ink }]}>
                    {diet.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}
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
          render={({ field: { value, onChange } }) => (
            <View style={styles.chips}>
              {STYLES.map((s) => (
                <Chip key={s.value} testID={`style-${s.value}`} label={s.label} selected={value === s.value} onPress={() => onChange(s.value)} />
              ))}
            </View>
          )}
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
          render={({ field: { value, onChange } }) => (
            <View style={styles.chips}>
              {ALLERGENS.map((a) => {
                const list = value ?? [];
                const on = list.includes(a.value);
                return (
                  <Chip
                    key={a.value}
                    testID={`allergen-${a.value}`}
                    label={a.label}
                    selected={on}
                    onPress={() => onChange(on ? list.filter((x) => x !== a.value) : [...list, a.value])}
                  />
                );
              })}
            </View>
          )}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tile: { width: '23.5%', height: 64, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 6 },
  tileOn: { backgroundColor: colors.primaryTint, borderWidth: 2, borderColor: colors.primary },
  tileOff: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
  tileText: { fontSize: 13, textAlign: 'center' },
  group: { gap: 8 },
  groupTitle: { fontFamily: fontFamily.bold, fontSize: 15, color: colors.ink },
  optional: { fontFamily: fontFamily.regular, color: colors.inkSoft },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, borderRadius: radius.pill },
});
