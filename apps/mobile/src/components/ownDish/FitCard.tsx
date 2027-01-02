import { StyleSheet, Text, View } from 'react-native';
import { CircleAlert } from 'lucide-react-native';
import type { DishFit, Masala } from '@eat2goal/shared';
import { fitReasons } from '../../lib/ownDishService';
import { colors, fontFamily, fontSize, radius, spacing, text } from '../../theme/tokens';
import { AllergyNote } from '../plan/AllergyNote';
import { MasalaQuestion } from './MasalaQuestion';

interface FitCardProps {
  fit: DishFit;
  masala: Masala;
  onMasala: (masala: Masala) => void;
}

/** Why the plan refuses this dish for this user. When a masala answer is the cause, it can be changed right here. */
export function FitCard({ fit, masala, onMasala }: FitCardProps) {
  if (!fit.blocked) return <AllergyNote leaveOut={fit.leaveOut} testID="own-leave-out" />;
  const reasons = fitReasons(fit);
  const questions = [...new Set(reasons.flatMap((r) => r.questions))];
  return (
    <View style={styles.card} testID="own-blocked">
      <View style={styles.row} accessibilityRole="alert">
        <CircleAlert size={22} color={colors.danger} strokeWidth={2} />
        <View style={styles.body}>
          <Text style={styles.title}>You cannot add this to your plan</Text>
          {reasons.map(({ text: reason }) => (
            <Text key={reason} style={[text.small, { color: colors.ink }]}>
              {reason}
            </Text>
          ))}
        </View>
      </View>
      {questions.length > 0 ? <Text style={text.label}>Check the pack, then change your answer:</Text> : null}
      {questions.map((question) => (
        <MasalaQuestion key={question} question={question} masala={masala} onChange={onMasala} testPrefix="fix" />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.dangerTint, borderRadius: radius.card, padding: 14, gap: spacing.sm },
  row: { flexDirection: 'row', gap: spacing.sm },
  body: { flex: 1, gap: 4 },
  title: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
});
