import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { ApiError, NetworkError } from '../../lib/api';
import { BUDGET_STEP, MAX_BUDGET, TIGHT_BUDGET_NOTE, commonRangeText, formatRs, isTightBudget, minBudget } from '../../lib/budgetRules';
import { saveBudget, type Profile } from '../../lib/profileService';
import { colors, radius, spacing, text } from '../../theme/tokens';
import { Button } from '../Button';
import { SliderField } from '../SliderField';
import { Sheet } from '../grocery/Sheet';

interface BudgetSheetProps {
  budgetInr: number;
  householdSize: number;
  treatMealsPerWeek: number;
  onSaved: (profile: Profile) => void;
  onClose: () => void;
}

/** Change the weekly budget: the same slider and limits as in About you. Mounted only while open. */
export function BudgetSheet({ budgetInr, householdSize, treatMealsPerWeek, onSaved, onClose }: BudgetSheetProps) {
  const [value, setValue] = useState(budgetInr);
  const min = minBudget(householdSize);
  // A budget from before the minimum, or above the slider, is shown as it is until the user moves it.
  const max = Math.max(MAX_BUDGET, budgetInr);
  const save = useMutation({
    mutationFn: () => saveBudget({ weeklyBudgetInr: value, householdSize, treatMealsPerWeek }),
    onSuccess: onSaved,
  });
  const error = save.error;
  const close = () => {
    if (!save.isPending) onClose();
  };

  return (
    <Sheet title="Change budget" subtitle="Your grocery budget for one week" onClose={close} testID="budget-sheet">
      <SliderField
        title="Weekly budget"
        ariaLabel="Weekly budget"
        unit=""
        value={value}
        min={min}
        max={max}
        step={BUDGET_STEP}
        fineButtons
        minLabel={formatRs(min)}
        maxLabel={formatRs(max)}
        formatValue={formatRs}
        onChange={setValue}
      >
        <Text style={text.small}>{commonRangeText(householdSize)}</Text>
        {isTightBudget(value, householdSize) ? (
          <View style={styles.tight}>
            <Text style={[text.small, { color: colors.ink }]}>{TIGHT_BUDGET_NOTE}</Text>
          </View>
        ) : null}
      </SliderField>
      {error ? (
        <Text style={text.error} accessibilityRole="alert" testID="budget-error">
          {error instanceof NetworkError || (error instanceof ApiError && error.status < 500)
            ? error.message
            : 'Something went wrong on our side. Please try again.'}
        </Text>
      ) : null}
      <Button title="Save budget" onPress={() => save.mutate()} loading={save.isPending} disabled={value === budgetInr} testID="budget-save" />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  tight: { backgroundColor: colors.warningTint, borderRadius: radius.input, padding: spacing.sm },
});
