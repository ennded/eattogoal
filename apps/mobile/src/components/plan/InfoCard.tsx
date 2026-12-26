import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Info } from 'lucide-react-native';
import { colors, fontFamily, fontSize, radius, spacing, text } from '../../theme/tokens';

/** A calm note above the plan or the targets: a title, a few lines, and an optional button. */
export function InfoCard({ title, lines, children, testID }: { title: string; lines: string[]; children?: ReactNode; testID: string }) {
  return (
    <View style={styles.card} testID={testID}>
      <View style={styles.row}>
        <Info size={22} color={colors.primary} strokeWidth={2} />
        <View style={styles.body}>
          <Text style={styles.title}>{title}</Text>
          {lines.map((line) => (
            <Text key={line} style={[text.small, { color: colors.ink }]}>
              {line}
            </Text>
          ))}
        </View>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.primaryTint, borderRadius: radius.card, padding: 14, gap: spacing.sm },
  row: { flexDirection: 'row', gap: spacing.sm },
  body: { flex: 1, gap: 4 },
  title: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
});
