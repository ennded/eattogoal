import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { X } from 'lucide-react-native';
import type { AmountUnit } from '@eat2goal/shared';
import { parseAmount, UNIT_LABELS, type FormRow } from '../../lib/ownDishService';
import { colors, fontFamily, fontSize, radius, sizes, spacing, text } from '../../theme/tokens';
import { Button } from '../Button';
import { Chip } from '../Chip';
import { PressableScale } from '../PressableScale';
import { TextField } from '../TextField';

interface IngredientRowProps {
  row: FormRow;
  onChange: (key: number, change: Partial<FormRow>) => void;
  onRemove: (key: number) => void;
  /** Looks for a listed food in place of this one. */
  onReplace: (row: FormRow) => void;
}

/** One ingredient: its amount in grams, or in a home measure that has a checked weight. Red when it is not on our list. */
export const IngredientRow = memo(function IngredientRow({ row, onChange, onRemove, onReplace }: IngredientRowProps) {
  const { key, name, food, amount, unit } = row;
  const wrong = amount.trim() !== '' && parseAmount(amount, unit) === null;
  const measures = food?.measures ?? [];
  const grams = measures.find((m) => m.unit === unit)?.grams;
  return (
    <View style={[styles.card, !food && styles.unknown]} testID={`row-${key}`}>
      <View style={styles.top}>
        <Text style={styles.name}>{name}</Text>
        <PressableScale onPress={() => onRemove(key)} accessibilityRole="button" accessibilityLabel={`Remove ${name}`} style={styles.remove} testID={`remove-${key}`}>
          <X size={20} color={colors.inkSoft} strokeWidth={2} />
        </PressableScale>
      </View>
      {food ? (
        <>
          <TextField
            label={`Amount, for the whole recipe (${UNIT_LABELS[unit]})`}
            value={amount}
            onChangeText={(typed) => onChange(key, { amount: typed })}
            keyboardType="decimal-pad"
            maxLength={7}
            placeholder={unit === 'g' ? 'For example 100' : 'For example 2'}
            error={wrong ? 'Type a number, such as 1.5' : undefined}
            testID={`amount-${key}`}
          />
          {measures.length > 0 ? (
            <View style={styles.units}>
              {(['g', ...measures.map((m) => m.unit)] as AmountUnit[]).map((choice) => (
                // Another unit is another amount, so the old number is not kept.
                <Chip key={choice} label={UNIT_LABELS[choice]} selected={choice === unit} onPress={() => choice !== unit && onChange(key, { unit: choice, amount: '' })} testID={`unit-${key}-${choice}`} />
              ))}
            </View>
          ) : null}
          <Text style={text.small}>{grams !== undefined ? `1 ${UNIT_LABELS[unit]} is about ${grams} g, raw.` : measures.length > 0 ? 'Raw weight, before cooking.' : 'Raw weight. Weigh it once: we have no checked weight for a cup or piece.'}</Text>
        </>
      ) : (
        <>
          <Text style={text.error} accessibilityRole="alert">
            This food is not on our list, so we cannot count it. Pick another food or remove it.
          </Text>
          <Button title="Pick another food" variant="secondary" onPress={() => onReplace(row)} testID={`replace-${key}`} />
        </>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.card, padding: spacing.md, gap: spacing.sm },
  unknown: { borderColor: colors.danger, borderWidth: 2, backgroundColor: colors.dangerTint },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  name: { flex: 1, fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
  remove: { width: sizes.touch, height: sizes.touch, margin: -8, alignItems: 'center', justifyContent: 'center' },
  units: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
});
