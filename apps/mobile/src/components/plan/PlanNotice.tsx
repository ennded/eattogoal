import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CircleAlert, WifiOff } from 'lucide-react-native';
import type { PlanProblem } from '../../lib/planService';
import { colors, fontFamily, fontSize, radius, spacing, text } from '../../theme/tokens';

/** What went wrong, in a card above the plan (also used by the grocery list). `children` is an optional button. */
export function PlanNotice({ problem, children }: { problem: Pick<PlanProblem, 'title' | 'message' | 'offline'>; children?: ReactNode }) {
  const Icon = problem.offline ? WifiOff : CircleAlert;
  return (
    <View style={styles.card} testID="plan-notice">
      <View style={styles.row} accessibilityRole="alert">
        <Icon size={22} color={colors.accentText} strokeWidth={2} />
        <View style={styles.body}>
          <Text style={styles.title}>{problem.title}</Text>
          <Text style={[text.small, { color: colors.ink }]}>{problem.message}</Text>
        </View>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.warningTint, borderRadius: radius.card, padding: 14, gap: spacing.sm },
  row: { flexDirection: 'row', gap: spacing.sm },
  body: { flex: 1, gap: 2 },
  title: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
});
