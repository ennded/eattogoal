import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { z } from 'zod';
import { budgetSchema, type Budget } from '@eat2goal/shared';
import { Button } from '../../../src/components/Button';
import { FlowHeader } from '../../../src/components/FlowHeader';
import { Screen } from '../../../src/components/Screen';
import { BudgetInput, PeopleInput, TreatsInput } from '../../../src/components/profile/PeopleBudgetInputs';
import { clampBudget, defaultBudget } from '../../../src/lib/budgetRules';
import { saveBudget } from '../../../src/lib/profileService';
import { useProfileDraftStore } from '../../../src/stores/profileDraftStore';
import { colors, fontFamily, text } from '../../../src/theme/tokens';

// Same rules as the shared schema, with a friendly message for an untouched slider.
const formSchema = budgetSchema.extend({
  weeklyBudgetInr: z.number({ error: 'Move the slider to set your budget' }).int().min(500).max(50000),
});
type Form = z.input<typeof formSchema>;


export default function BudgetScreen() {
  const router = useRouter();
  const [draft] = useState(() => useProfileDraftStore.getState().budget);
  const {
    control,
    getValues,
    setValue,
    watch,
    handleSubmit,
    formState: { errors },
  } = useForm<Form, unknown, Budget>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      // New user: Rs 1,000 for each person. A saved budget is kept, but never below the minimum for the people.
      weeklyBudgetInr: clampBudget(draft.weeklyBudgetInr ?? defaultBudget(draft.householdSize ?? 1), draft.householdSize ?? 1),
      householdSize: draft.householdSize ?? 1,
      treatMealsPerWeek: draft.treatMealsPerWeek ?? 1,
    },
  });

  // Until the user moves the budget themselves, it follows the number of people (Rs 1,000 each).
  const budgetTouched = useRef(draft.weeklyBudgetInr !== undefined);
  // Kept as it is typed, so going back never loses it. A budget the user has not moved is not an answer yet.
  useEffect(() => {
    const typed = watch(({ weeklyBudgetInr, ...rest }) =>
      useProfileDraftStore.getState().setBudget(budgetTouched.current ? { weeklyBudgetInr, ...rest } : rest),
    );
    return () => typed.unsubscribe();
  }, [watch]);

  function onPeopleChange(people: number) {
    const budget = getValues('weeklyBudgetInr');
    // Below the new minimum: raise it to the minimum. Untouched: keep following the default.
    const next = budgetTouched.current ? clampBudget(budget, people) : defaultBudget(people);
    if (next !== budget) setValue('weeklyBudgetInr', next, { shouldValidate: true });
  }

  const householdSize = watch('householdSize');

  const save = useMutation({
    mutationFn: (values: Budget) => saveBudget(values),
    onSuccess: () => router.push('/about-you/health-check'),
  });
  const submit = handleSubmit((values) => {
    // Continue accepts the suggested budget: from now on it is the user's own.
    budgetTouched.current = true;
    useProfileDraftStore.getState().setBudget(values);
    save.mutate(values);
  });

  return (
    <Screen
      gap={16}
      paddingTop={16}
      header={<FlowHeader title="Step 3 of 3" progress={84} onBack={() => router.dismissTo('/about-you/food')} />}
      footer={
        <>
          {save.isError ? (
            <Text style={text.error} accessibilityRole="alert" testID="save-error">
              {save.error instanceof Error ? save.error.message : 'Could not save. Please try again.'}
            </Text>
          ) : null}
          <Button title="Continue" onPress={() => void submit()} loading={save.isPending} testID="budget-continue" />
        </>
      }
    >
      <Text style={text.title} accessibilityRole="header">
        Your home and budget
      </Text>

      <Controller
        control={control}
        name="householdSize"
        render={({ field: { value, onChange } }) => (
          <PeopleInput
            value={Number.isFinite(value) ? value : 1}
            onChange={(people) => {
              onChange(people);
              onPeopleChange(people);
            }}
          />
        )}
      />

      <Controller
        control={control}
        name="weeklyBudgetInr"
        render={({ field: { value, onChange } }) => (
          <BudgetInput
            value={value}
            people={Number.isFinite(householdSize) ? householdSize : 1}
            onChange={(next) => {
              budgetTouched.current = true;
              onChange(next);
            }}
          />
        )}
      />
      {errors.weeklyBudgetInr ? <Text style={text.error}>Move the slider to set your budget</Text> : null}

      <View style={{ gap: 8 }}>
        <Text style={styles.cardTitle}>Treat meals per week</Text>
        <Controller
          control={control}
          name="treatMealsPerWeek"
          render={({ field: { value, onChange } }) => <TreatsInput value={value} onChange={onChange} />}
        />
        <Text style={text.small}>Meals outside your plan, like eating out or ordering in.</Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  cardTitle: { fontFamily: fontFamily.bold, fontSize: 15, color: colors.ink },
});
