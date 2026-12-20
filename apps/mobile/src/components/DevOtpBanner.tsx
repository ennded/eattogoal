import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, fontFamily, radius, sizes, spacing } from '../theme/tokens';

interface DevOtpBannerProps {
  /** The code the API returned. Only present in local development (the API never sends it otherwise). */
  devOtp: string | undefined;
  onFill: (code: string) => void;
}

/**
 * DEV ONLY helper shown until a real SMS service exists.
 * It renders only when the API returned a `devOtp`, and never in a release build (`__DEV__` is false there),
 * so switching the API to a real SMS provider removes it without any app change.
 */
export function DevOtpBanner({ devOtp, onFill }: DevOtpBannerProps) {
  if (!__DEV__ || !devOtp) return null;

  return (
    <View style={styles.banner} accessibilityRole="alert" testID="dev-otp-banner">
      <View style={styles.textBox}>
        <Text style={styles.badge}>DEV ONLY</Text>
        <Text style={styles.code}>Dev code: {devOtp}</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Fill code"
        onPress={() => onFill(devOtp)}
        style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
      >
        <Text style={styles.buttonText}>Fill code</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    backgroundColor: colors.accentTint,
    borderRadius: radius.input,
    paddingVertical: spacing.sm,
    paddingLeft: 14,
    paddingRight: spacing.xs,
  },
  textBox: { flex: 1, gap: 2 },
  badge: { fontFamily: fontFamily.bold, fontSize: 11, letterSpacing: 0.6, color: colors.accentText },
  code: { fontFamily: fontFamily.bold, fontSize: 16, color: colors.accentText },
  button: {
    minHeight: sizes.touch,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonPressed: { opacity: 0.85 },
  buttonText: { fontFamily: fontFamily.bold, fontSize: 14, color: colors.white },
});
