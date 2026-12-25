import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { Minus, Plus } from 'lucide-react-native';
import { z } from 'zod';
import { budgetSchema, type Budget } from '@eat2goal/shared';
import { Button } from '../../../src/components/Button';
import { FlowHeader } from '../../../src/components/FlowHeader';
import { Screen } from '../../../src/components/Screen';
import { SliderField } from '../../../src/components/SliderField';
import {
  BUDGET_STEP,
  MAX_BUDGET,
  TIGHT_BUDGET_NOTE,
  clampBudget,
  commonRangeText,
  defaultBudget,
  formatRs,
  isTightBudget,
  minBudget,
  peopleLabel,
} from '../../../src/lib/budgetRules';
import { saveBudget } from '../../../src/lib/profileService';
import { useProfileDraftStore } from '../../../src/stores/profileDraftStore';
import { colors, fontFamily, radius, text } from '../../../src/theme/tokens';

const MIN_PEOPLE = 1;
const MAX_PEOPLE = 10;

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
        render={({ field: { value, onChange } }) => {
          const people = Number.isFinite(value) ? value : 1;
          const step = (next: number) => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
            const clamped = Math.min(Math.max(next, MIN_PEOPLE), MAX_PEOPLE);
            onChange(clamped);
            onPeopleChange(clamped);
          };
          return (
            <View style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>How many people do you cook for?</Text>
              </View>
              <View style={styles.stepper}>
                <Pressable
                  testID="people-minus"
                  accessibilityRole="button"
                  accessibilityLabel="Fewer people"
                  disabled={people <= MIN_PEOPLE}
                  onPress={() => step(people - 1)}
                  style={[styles.round, people <= MIN_PEOPLE && { opacity: 0.4 }]}
                >
                  <Minus size={20} color={colors.ink} strokeWidth={2} />
                </Pressable>
                <Text style={styles.count} testID="people-count">
                  {peopleLabel(people)}
                </Text>
                <Pressable
                  testID="people-plus"
                  accessibilityRole="button"
                  accessibilityLabel="More people"
                  disabled={people >= MAX_PEOPLE}
                  onPress={() => step(people + 1)}
                  style={[styles.round, people >= MAX_PEOPLE && { opacity: 0.4 }]}
                >
                  <Plus size={20} color={colors.ink} strokeWidth={2} />
                </Pressable>
              </View>
            </View>
          );
        }}
      />

      <Controller
        control={control}
        name="weeklyBudgetInr"
        render={({ field: { value, onChange } }) => {
          const people = Number.isFinite(householdSize) ? householdSize : 1;
          const min = minBudget(people);
          return (
            <SliderField
              title="Weekly grocery budget"
              ariaLabel="Weekly grocery budget"
              unit=""
              value={value}
              min={min}
              max={MAX_BUDGET}
              step={BUDGET_STEP}
              fineButtons
              minLabel={formatRs(min)}
              maxLabel={formatRs(MAX_BUDGET)}
              formatValue={formatRs}
              onChange={(next) => {
                budgetTouched.current = true;
                onChange(next);
              }}
            >
              <Text style={text.small} testID="budget-helper">
                {commonRangeText(people)}
              </Text>
              {typeof value === 'number' && isTightBudget(value, people) ? (
                <View style={styles.tight} testID="budget-tight-note">
                  <Text style={styles.tightText}>{TIGHT_BUDGET_NOTE}</Text>
                </View>
              ) : null}
            </SliderField>
          );
        }}
      />
      {errors.weeklyBudgetInr ? <Text style={text.error}>Move the slider to set your budget</Text> : null}

      <View style={{ gap: 8 }}>
        <Text style={styles.cardTitle}>Treat meals per week</Text>
        <Controller
          control={control}
          name="treatMealsPerWeek"
          render={({ field: { value, onChange } }) => (
            <View style={styles.treats}>
              {[0, 1, 2].map((n) => {
                const on = value === n;
                return (
                  <Pressable
                    key={n}
                    testID={`treat-${n}`}
                    accessibilityRole="button"
                    accessibilityLabel={`${n} treat meals`}
                    accessibilityState={{ selected: on }}
                    onPress={() => {
                      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
                      onChange(n);
                    }}
                    style={[styles.treat, on ? styles.treatOn : styles.treatOff]}
                  >
                    <Text style={{ fontFamily: on ? fontFamily.extrabold : fontFamily.semibold, fontSize: 20, color: on ? colors.primary : colors.ink }}>{n}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        />
        <Text style={text.small}>Meals outside your plan, like eating out or ordering in.</Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  tight: { backgroundColor: colors.accentTint, borderRadius: radius.input, paddingVertical: 10, paddingHorizontal: 12 },
  tightText: { fontFamily: fontFamily.medium, fontSize: 13, lineHeight: 19, color: colors.accentText },
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.cardLarge,
    paddingVertical: 14,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardTitle: { fontFamily: fontFamily.bold, fontSize: 15, color: colors.ink },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  round: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  count: { fontFamily: fontFamily.extrabold, fontSize: 18, minWidth: 76, textAlign: 'center', color: colors.ink },
  treats: { flexDirection: 'row', gap: 8 },
  treat: { flex: 1, height: 64, borderRadius: radius.card, alignItems: 'center', justifyContent: 'center' },
  treatOn: { backgroundColor: colors.primaryTint, borderWidth: 2, borderColor: colors.primary },
  treatOff: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
});
