import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { GroceryLineResponse } from '@eat2goal/shared';
import {
  amountText,
  describeSaveError,
  formatGrams,
  parseAmount,
  unitFor,
  type AmountUnit,
} from '../../lib/groceryService';
import { colors, fontFamily, fontSize, radius, sizes, spacing, text } from '../../theme/tokens';
import { Button } from '../Button';
import { PressableScale } from '../PressableScale';
import { TextField } from '../TextField';
import { PlanNotice } from '../plan/PlanNotice';
import { Sheet } from './Sheet';

/** What was typed but not saved yet. */
export interface PantryDraft {
  value: string;
  unit: AmountUnit;
}

interface PantrySheetProps {
  /** `neededGrams` missing: the amount is not about one plan. */
  line: Pick<GroceryLineResponse, 'name' | 'pantryGrams'> & Partial<Pick<GroceryLineResponse, 'neededGrams'>>;
  pending: boolean;
  /** The last save error. The typed amount stays in the field. */
  error: unknown;
  /** Typed earlier and not saved: closing the sheet (or Android back) must not lose it. */
  draft?: PantryDraft;
  onDraft?: (draft: PantryDraft) => void;
  onSave: (grams: number) => void;
  onClose: () => void;
}

const UNITS: AmountUnit[] = ['g', 'kg'];

/** "I have this": how much of the food is already at home, in g or kg. 0 takes it off the pantry. */
export function PantrySheet({ line, pending, error, draft, onDraft, onSave, onClose }: PantrySheetProps) {
  const [unit, setUnit] = useState<AmountUnit>(() => draft?.unit ?? unitFor(Math.max(line.neededGrams ?? 0, line.pantryGrams)));
  const [value, setValue] = useState(() => draft?.value ?? (line.pantryGrams > 0 ? amountText(line.pantryGrams, unit) : ''));
  const [fieldError, setFieldError] = useState<string | undefined>();
  const problem = error ? describeSaveError(error) : null;

  const save = () => {
    if (pending) return;
    const check = parseAmount(value, unit);
    if (!check.ok) {
      setFieldError(check.message);
      return;
    }
    setFieldError(undefined);
    onSave(check.grams);
  };

  let button = <Button title="Save" onPress={save} loading={pending} testID="pantry-save" />;
  if (problem && !problem.canRetry) button = <Button title="Close" onPress={onClose} testID="pantry-close" />;
  else if (problem) button = <Button title="Try again" onPress={save} loading={pending} testID="pantry-retry" />;

  return (
    <Sheet title={`${line.name} at home`} subtitle={line.neededGrams === undefined ? undefined : `You need ${formatGrams(line.neededGrams)} for this plan.`} onClose={onClose} testID="pantry-sheet">
      <View style={styles.row}>
        <View style={styles.field}>
          <TextField
            label="How much do you have?"
            value={value}
            onChangeText={(next) => {
              setValue(next);
              onDraft?.({ value: next, unit });
              setFieldError(undefined);
            }}
            keyboardType="decimal-pad"
            inputMode="decimal"
            returnKeyType="done"
            onSubmitEditing={save}
            autoFocus
            maxLength={9}
            placeholder="0"
            error={fieldError}
            testID="pantry-amount"
          />
        </View>
        <View style={styles.units} accessibilityRole="radiogroup">
          {UNITS.map((u) => (
            <PressableScale
              key={u}
              onPress={() => {
                setUnit(u);
                onDraft?.({ value, unit: u });
              }}
              accessibilityRole="radio"
              accessibilityLabel={u === 'g' ? 'grams' : 'kilograms'}
              accessibilityState={{ selected: unit === u }}
              style={[styles.unit, unit === u && styles.unitOn]}
              testID={`pantry-unit-${u}`}
            >
              <Text style={[styles.unitText, unit === u && styles.unitTextOn]}>{u}</Text>
            </PressableScale>
          ))}
        </View>
      </View>
      <Text style={text.small}>Enter 0 if you have none. It is then taken off your list at home.</Text>

      {problem ? (
        <View testID="pantry-error">
          <PlanNotice problem={problem} />
        </View>
      ) : line.neededGrams === undefined ? null : (
        <Button
          title="I have all of it"
          variant="secondary"
          onPress={() => {
            setValue(amountText(line.neededGrams!, unit));
            setFieldError(undefined);
            onSave(line.neededGrams!);
          }}
          disabled={pending}
          testID="pantry-all"
        />
      )}
      {button}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  field: { flex: 1 },
  // Lined up with the input box, under the field's label.
  units: { flexDirection: 'row', marginTop: 26, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.line, padding: 3 },
  unit: { minWidth: sizes.touchLarge, height: sizes.touchLarge, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  unitOn: { backgroundColor: colors.primary },
  unitText: { fontFamily: fontFamily.bold, fontSize: fontSize.label, color: colors.ink },
  unitTextOn: { color: colors.white },
});
