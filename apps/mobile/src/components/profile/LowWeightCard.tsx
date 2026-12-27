import { StyleSheet, Text, View } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { HeartPulse } from 'lucide-react-native';
import { notSavedText } from '../../lib/saveProfile';
import { saveGoalChange, type Profile } from '../../lib/profileService';
import { colors, fontFamily, fontSize, radius, spacing, text } from '../../theme/tokens';
import { Button } from '../Button';

interface LowWeightCardProps {
  addOns: Profile['addOns'];
  /** The goal is "Eat healthy" now. */
  onSwitched: (profile: Profile) => void;
  onDoctor: () => void;
}

/** The goal is "Lose weight" and the weight is already low (BMI under 18.5). The user chooses what happens. */
export function LowWeightCard({ addOns, onSwitched, onDoctor }: LowWeightCardProps) {
  const change = useMutation({ mutationFn: () => saveGoalChange({ mainGoal: 'eat_healthy', addOns }), onSuccess: onSwitched });
  return (
    <View style={styles.card} testID="low-weight-card">
      <View style={styles.row}>
        <HeartPulse size={22} color={colors.primary} strokeWidth={2} />
        <View style={styles.body}>
          <Text style={styles.title}>{"Let's pause losing weight"}</Text>
          <Text style={[text.small, { color: colors.ink }]}>
            Your weight is on the low side for your height, so losing more may not be good for you. We will not make new weight-loss plans for now.
            Your goal stays the same until you change it.
          </Text>
        </View>
      </View>
      {change.isError ? (
        <Text style={text.error} accessibilityRole="alert" testID="low-weight-error">
          {notSavedText(change.error)}
        </Text>
      ) : null}
      <Button title="Change goal to Eat healthy" onPress={() => change.mutate()} loading={change.isPending} testID="low-weight-healthy" />
      <Button title="Talk to a doctor first" variant="secondary" onPress={onDoctor} disabled={change.isPending} testID="low-weight-doctor" />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.primaryTint, borderRadius: radius.card, padding: 14, gap: spacing.sm },
  row: { flexDirection: 'row', gap: spacing.sm },
  body: { flex: 1, gap: 4 },
  title: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
});
