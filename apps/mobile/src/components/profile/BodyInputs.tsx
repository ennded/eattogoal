import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Body } from '@eat2goal/shared';
import { colors, fontFamily } from '../../theme/tokens';
import { ChoiceTile } from '../Choice';
import { SliderField } from '../SliderField';

// The same inputs in About you and in Profile.

/** Two rows of two tiles. */
const SEX_ROWS = [
  [
    { value: 'male', label: 'Male' },
    { value: 'female', label: 'Female' },
  ],
  [
    { value: 'other', label: 'Other' },
    { value: 'prefer_not_to_say', label: 'Prefer not to say' },
  ],
] as const;

export function SexInput({ value, onChange }: { value: Body['sex'] | undefined; onChange: (sex: Body['sex']) => void }) {
  return (
    <View style={styles.tileRows}>
        {SEX_ROWS.map((row) => (
          <View key={row[0].value} style={styles.tiles}>
            {row.map((option) => (
              <ChoiceTile
                key={option.value}
                testID={`sex-${option.value}`}
                label={option.label}
                selected={value === option.value}
                onPress={() => onChange(option.value)}
              />
            ))}
          </View>
        ))}
    </View>
  );
}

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

/** Height is always saved in cm. The feet and inches view is only a different way to set and read it. */
export function HeightInput({ value, onChange }: { value: number | undefined; onChange: (cm: number) => void }) {
  const [heightUnit, setHeightUnit] = useState<HeightUnit>('cm');
  return heightUnit === 'cm' ? (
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
  );
}

const styles = StyleSheet.create({
  tileRows: { gap: 8 },
  tiles: { flexDirection: 'row', gap: 8 },
});
