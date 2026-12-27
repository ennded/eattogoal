import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Minus, Plus } from 'lucide-react-native';
import { BUDGET_STEP, MAX_BUDGET, TIGHT_BUDGET_NOTE, commonRangeText, formatRs, isTightBudget, minBudget, peopleLabel } from '../../lib/budgetRules';
import { colors, fontFamily, radius, text } from '../../theme/tokens';
import { SliderField } from '../SliderField';

// The same inputs in About you and in Profile.

const MIN_PEOPLE = 1;
const MAX_PEOPLE = 10;

export function PeopleInput({ value: people, onChange }: { value: number; onChange: (people: number) => void }) {
  const step = (next: number) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    onChange(Math.min(Math.max(next, MIN_PEOPLE), MAX_PEOPLE));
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
}

export function BudgetInput({ value, people, onChange }: { value: number | undefined; people: number; onChange: (budget: number) => void }) {
  const min = minBudget(people);
  // A budget above the slider is shown as it is until the user moves it.
  const max = Math.max(MAX_BUDGET, value ?? 0);
  return (
    <SliderField
      title="Weekly grocery budget"
      ariaLabel="Weekly grocery budget"
      unit=""
      value={value}
      min={min}
      max={max}
      step={BUDGET_STEP}
      fineButtons
      minLabel={formatRs(min)}
      maxLabel={formatRs(max)}
      formatValue={formatRs}
      onChange={onChange}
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
}

export function TreatsInput({ value, onChange }: { value: number | undefined; onChange: (treats: number) => void }) {
  return (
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
  treats: { flexDirection: 'row', gap: 8 },
  treat: { flex: 1, height: 64, borderRadius: radius.card, alignItems: 'center', justifyContent: 'center' },
  treatOn: { backgroundColor: colors.primaryTint, borderWidth: 2, borderColor: colors.primary },
  treatOff: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
  count: { fontFamily: fontFamily.extrabold, fontSize: 18, minWidth: 76, textAlign: 'center', color: colors.ink },
});
