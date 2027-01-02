import { StyleSheet, Text, View } from 'react-native';
import type { Masala, MasalaQuestion as Question } from '@eat2goal/shared';
import { ANSWERS, MIX_CHOICES, QUESTIONS, answerMasala } from '../../lib/ownDishService';
import { spacing, text } from '../../theme/tokens';
import { Chip } from '../Chip';

interface MasalaQuestionProps {
  question: Question;
  masala: Masala;
  onChange: (masala: Masala) => void;
  /** Two of the same question can be on one screen. */
  testPrefix?: string;
}

/** Is this masala in the dish: Yes, No or Not sure. For a ready-made mix also which one. */
export function MasalaQuestion({ question, masala, onChange, testPrefix = 'masala' }: MasalaQuestionProps) {
  const mixIds = masala.mixIds ?? [];
  return (
    <View style={styles.wrap}>
      <Text style={text.label}>{QUESTIONS[question].title}</Text>
      <View style={styles.chips}>
        {ANSWERS.map(({ value, label }) => (
          <Chip key={value} label={label} selected={masala[question] === value} onPress={() => onChange(answerMasala(masala, question, value))} testID={`${testPrefix}-${question}-${value}`} />
        ))}
      </View>
      {question === 'mixes' && masala.mixes === 'yes' ? (
        <>
          <Text style={text.small}>Which one? Pick none if it is another one, or if you do not know.</Text>
          <View style={styles.chips}>
            {MIX_CHOICES.map(({ id, label }) => {
              const on = mixIds.includes(id);
              return <Chip key={id} label={label} selected={on} onPress={() => onChange({ ...masala, mixIds: on ? mixIds.filter((m) => m !== id) : [...mixIds, id] })} testID={`${testPrefix}-mix-${id}`} />;
            })}
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
});
