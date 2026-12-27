import { useEffect } from 'react';
import { StyleSheet, Text } from 'react-native';
import { ArrowLeftRight, CircleAlert } from 'lucide-react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { colors, fontFamily, fontSize, radius, sizes, spacing } from '../theme/tokens';
import { PressableScale } from './PressableScale';

export const TOAST_MS = 4000;

interface ToastProps {
  message: string;
  bottom: number;
  onHide: () => void;
  /** A button in the note, for example Undo. */
  action?: { label: string; onPress: () => void };
  /** Something went wrong: another icon. */
  problem?: boolean;
  /** How long it stays. null: until the user does something. */
  durationMs?: number | null;
}

/** A short dark note at the bottom of the screen (mockup 35). Hides itself after 4 seconds. */
export function Toast({ message, bottom, onHide, action, problem = false, durationMs = TOAST_MS }: ToastProps) {
  useEffect(() => {
    if (durationMs === null) return undefined;
    const timer = setTimeout(onHide, durationMs);
    return () => clearTimeout(timer);
  }, [message, onHide, durationMs]);
  const Icon = problem ? CircleAlert : ArrowLeftRight;

  return (
    <Animated.View
      key={message}
      entering={FadeIn.duration(200)}
      exiting={FadeOut.duration(200)}
      style={[styles.toast, { bottom }]}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      pointerEvents={action ? 'box-none' : 'none'}
      testID="toast"
    >
      <Icon size={20} color={problem ? PROBLEM_ICON : TOAST_ICON} strokeWidth={2} />
      <Text style={styles.text}>{message}</Text>
      {action ? (
        <PressableScale onPress={action.onPress} accessibilityRole="button" accessibilityLabel={action.label} style={styles.action} testID="toast-action">
          <Text style={styles.actionText}>{action.label}</Text>
        </PressableScale>
      ) : null}
    </Animated.View>
  );
}

/** Light green on the dark toast, as in the mockup. */
const TOAST_ICON = '#9BE0B9';
const PROBLEM_ICON = '#F6C79B';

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
  action: { minHeight: sizes.touch, minWidth: sizes.touch, marginVertical: -8, paddingHorizontal: spacing.xs, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontFamily: fontFamily.extrabold, fontSize: fontSize.label, color: TOAST_ICON },
  text: { flex: 1, fontFamily: fontFamily.semibold, fontSize: fontSize.label, color: colors.white },
});
