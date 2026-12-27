import { TextField } from './TextField';

/** Weight in kg, typed: a slider cannot set 71.5 exactly. */
export function WeightField({ label = 'Weight (kg)', value, onChange, error }: { label?: string; value: string; onChange: (typed: string) => void; error?: string }) {
  return (
    <TextField
      label={label}
      value={value}
      onChangeText={onChange}
      error={error}
      keyboardType="decimal-pad"
      inputMode="decimal"
      maxLength={5}
      selectTextOnFocus
      placeholder="For example 70.5"
      testID="weight-input"
    />
  );
}

export const WEIGHT_ERROR = 'Enter a weight from 20 to 300 kg, for example 70.5';
