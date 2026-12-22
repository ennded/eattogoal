import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, fontFamily, spacing, text } from '../theme/tokens';

interface CenterMessageProps {
  icon: ReactNode;
  title: string;
  message: string;
}

/** Icon, title and text in the middle of a screen (mockups 32 and 33): empty, error and "coming soon" states. */
export function CenterMessage({ icon, title, message }: CenterMessageProps) {
  return (
    <View style={styles.wrapper}>
      <View style={styles.circle}>{icon}</View>
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      <Text style={[text.body, styles.message]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.xs, paddingVertical: spacing.xxl },
  circle: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: colors.primaryTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  title: { fontFamily: fontFamily.extrabold, fontSize: 22, color: colors.ink, textAlign: 'center' },
  message: { textAlign: 'center', maxWidth: 300 },
});
