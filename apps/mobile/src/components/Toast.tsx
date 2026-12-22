import { useEffect } from 'react';
import { StyleSheet, Text } from 'react-native';
import { ArrowLeftRight } from 'lucide-react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { colors, fontFamily, fontSize, radius, sizes, spacing } from '../theme/tokens';

export const TOAST_MS = 4000;

/** A short dark note at the bottom of the screen (mockup 35). Hides itself after 4 seconds. */
export function Toast({ message, bottom, onHide }: { message: string; bottom: number; onHide: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onHide, TOAST_MS);
    return () => clearTimeout(timer);
  }, [message, onHide]);

  return (
    <Animated.View
      key={message}
      entering={FadeIn.duration(200)}
      exiting={FadeOut.duration(200)}
      style={[styles.toast, { bottom }]}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      pointerEvents="none"
      testID="toast"
    >
      <ArrowLeftRight size={20} color={TOAST_ICON} strokeWidth={2} />
      <Text style={styles.text}>{message}</Text>
    </Animated.View>
  );
}

/** Light green on the dark toast, as in the mockup. */
const TOAST_ICON = '#9BE0B9';

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    left: sizes.screenPadding,
    right: sizes.screenPadding,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: spacing.sm,
    borderRadius: radius.card,
    backgroundColor: colors.ink,
    shadowColor: colors.ink,
    shadowOpacity: 0.18,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  text: { flex: 1, fontFamily: fontFamily.semibold, fontSize: fontSize.label, color: colors.white },
});
