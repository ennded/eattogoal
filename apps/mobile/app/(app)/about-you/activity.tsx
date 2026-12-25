import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { Activity as ActivityIcon, Armchair, Dumbbell, Footprints } from 'lucide-react-native';
import { activitySchema, type Activity } from '@eat2goal/shared';
import { Button } from '../../../src/components/Button';
import { ChoiceRow } from '../../../src/components/Choice';
import { DayChips } from '../../../src/components/DayChips';
import { FlowHeader } from '../../../src/components/FlowHeader';
import { Screen } from '../../../src/components/Screen';
import { saveActivity } from '../../../src/lib/profileService';
import { useProfileDraftStore } from '../../../src/stores/profileDraftStore';
import { colors, text } from '../../../src/theme/tokens';

const LEVELS: Array<{ value: Activity['activityLevel']; label: string; description: string; Icon: typeof Armchair }> = [
  { value: 'sitting', label: 'Mostly sitting', description: 'Desk job, little walking', Icon: Armchair },
  { value: 'light', label: 'Lightly active', description: 'Daily walks, housework', Icon: Footprints },
  { value: 'active', label: 'Active', description: 'Gym or sport 3 to 5 days a week', Icon: Dumbbell },
  { value: 'very_active', label: 'Very active', description: 'Daily training or physical work', Icon: ActivityIcon },
];

export default function ActivityScreen() {
  const router = useRouter();
  const [draft] = useState(() => useProfileDraftStore.getState().activity);
  const {
    control,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<Activity>({
    resolver: zodResolver(activitySchema),
    defaultValues: { activityLevel: draft.activityLevel, workoutDaysPerWeek: draft.workoutDaysPerWeek },
  });

  // Kept as it is typed, so going back never loses it.
  useEffect(() => {
    const typed = watch((values) => useProfileDraftStore.getState().setActivity(values));
    return () => typed.unsubscribe();
  }, [watch]);

  const save = useMutation({
    mutationFn: (activity: Activity) => saveActivity(activity),
    onSuccess: () => router.push('/about-you/food'),
  });

  const submit = handleSubmit((activity) => save.mutate(activity));

  return (
    <Screen
      gap={14}
      paddingTop={16}
      // Also right after a restart: dismissTo opens the step before when it is not in the history.
      header={<FlowHeader title="Step 2 of 3" progress={60} onBack={() => router.dismissTo('/about-you/body-size')} />}
      footer={
        <>
          {save.isError ? (
            <Text style={text.error} accessibilityRole="alert" testID="save-error">
              {save.error instanceof Error ? save.error.message : 'Could not save. Please try again.'}
            </Text>
          ) : null}
          <Button title="Continue" onPress={() => void submit()} loading={save.isPending} testID="activity-continue" />
        </>
      }
    >
      <Text style={text.title} accessibilityRole="header">
        How active is your week?
      </Text>

      <Controller
        control={control}
        name="activityLevel"
        render={({ field: { value, onChange } }) => (
          <View style={{ gap: 8 }}>
            {LEVELS.map(({ value: level, label, description, Icon }) => {
              const selected = value === level;
              return (
                <ChoiceRow
                  key={level}
                  testID={`level-${level}`}
                  label={label}
                  description={description}
                  icon={<Icon size={22} color={selected ? colors.primary : colors.inkSoft} strokeWidth={2} />}
                  selected={selected}
                  onPress={() => onChange(level)}
                />
              );
            })}
          </View>
        )}
      />
      {errors.activityLevel ? <Text style={text.error}>Pick how active you are</Text> : null}

      <View style={{ gap: 8 }}>
        <Text style={{ ...text.label, fontFamily: 'PlusJakartaSans_700Bold', fontSize: 15 }}>Workout days a week</Text>
        <Controller
          control={control}
          name="workoutDaysPerWeek"
          render={({ field: { value, onChange } }) => <DayChips value={value} onChange={onChange} />}
        />
        {errors.workoutDaysPerWeek ? <Text style={text.error}>Pick your workout days</Text> : null}
      </View>
    </Screen>
  );
}
