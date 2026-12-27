import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Egg, Leaf, Sprout } from 'lucide-react-native';
import { allergenSchema, type Allergen, type FoodHabits } from '@eat2goal/shared';
import { ALLERGEN_LABELS } from '../../lib/foodChoices';
import { colors, fontFamily } from '../../theme/tokens';
import { Chip } from '../Chip';
import { FoodMark, NONVEG_BROWN, VEG_GREEN } from '../FoodMark';

// The same inputs in About you and in Profile.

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

const STYLES: Array<{ value: FoodHabits['foodStyle']; label: string }> = [
  { value: 'home', label: 'Home-style' },
  { value: 'mixed', label: 'Mixed' },
  { value: 'modern', label: 'Modern' },
];

export function DietInput({ value, onChange }: { value: FoodHabits['dietType'] | undefined; onChange: (diet: FoodHabits['dietType']) => void }) {
  return (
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
  );
}

export function CookingStyleInput({ value, onChange }: { value: FoodHabits['foodStyle'] | undefined; onChange: (style: FoodHabits['foodStyle']) => void }) {
  return (
    <View style={styles.chips}>
      {STYLES.map((s) => (
        <Chip key={s.value} testID={`style-${s.value}`} label={s.label} selected={value === s.value} onPress={() => onChange(s.value)} />
      ))}
    </View>
  );
}

export function AllergenInput({ value, onChange }: { value: Allergen[] | undefined; onChange: (allergens: Allergen[]) => void }) {
  return (
    <View style={styles.chips}>
      {allergenSchema.options.map((a) => {
        const list = value ?? [];
        const on = list.includes(a);
        return (
          <Chip
            key={a}
            testID={`allergen-${a}`}
            label={ALLERGEN_LABELS[a]}
            selected={on}
            onPress={() => onChange(on ? list.filter((x) => x !== a) : [...list, a])}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tile: { width: '23.5%', height: 64, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 6 },
  tileOn: { backgroundColor: colors.primaryTint, borderWidth: 2, borderColor: colors.primary },
  tileOff: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
  tileText: { fontSize: 13, textAlign: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
