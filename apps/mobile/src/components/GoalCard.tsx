import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { Ban, Check, Lock } from 'lucide-react-native';
import { colors, fontFamily, goalTints, radius, spacing } from '../theme/tokens';

export type GoalCardState = 'idle' | 'selected' | 'disabled' | 'locked';

interface GoalCardProps {
  label: string;
  description: string;
  /** Pastel tint of this card. */
  tint: { bg: string; ink: string };
  icon: ReactNode;
  state: GoalCardState;
  /** Show the "Main" badge (only for the selected main goal). */
  isMain?: boolean;
  onPress?: () => void;
  testID?: string;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
const SPRING = { damping: 15, stiffness: 300 };

/** Goal card from mockup 02: tinted, lifts when selected, has a "Main" badge and a check circle. */
export function GoalCard({ label, description, tint, icon, state, isMain = false, onPress, testID }: GoalCardProps) {
  const scale = useSharedValue(1);
  const selected = state === 'selected';
  // Selected cards lift 2 px (mockup: translateY(-2px)).
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: withSpring(selected ? -2 : 0, SPRING) }, { scale: scale.value }],
  }));

  if (state === 'locked') {
    return (
      <View
        testID={testID}
        accessibilityState={{ disabled: true }}
        accessibilityLabel={`${label}, coming soon`}
        style={styles.locked}
      >
        <Lock size={18} color={goalTints.locked.ink} strokeWidth={2} />
        <Text style={styles.lockedLabel}>{label}</Text>
        <Text style={styles.lockedText}>{description}</Text>
      </View>
    );
  }

  const disabled = state === 'disabled';
  const bg = disabled ? goalTints.locked.bg : tint.bg;
  const ink = disabled ? goalTints.locked.ink : tint.ink;

  return (
    <AnimatedPressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={description}
      accessibilityState={{ selected, disabled }}
      onPressIn={() => {
        if (!disabled) scale.value = withSpring(0.97, SPRING);
      }}
      onPressOut={() => {
        scale.value = withSpring(1, SPRING);
      }}
      onPress={() => {
        if (disabled) return;
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
        onPress?.();
      }}
      style={[
        styles.card,
        { backgroundColor: bg },
        selected && styles.selected,
        animatedStyle,
      ]}
    >
      <View style={styles.topRow}>
        {disabled ? <Ban size={22} color={ink} strokeWidth={2} /> : icon}
        {selected ? (
          <View style={styles.badges}>
            {isMain ? (
              <View style={styles.mainBadge}>
                <Text style={styles.mainText}>Main</Text>
              </View>
            ) : null}
            <View style={styles.check} accessibilityLabel="Selected">
              <Check size={14} color={colors.white} strokeWidth={3} />
            </View>
          </View>
        ) : null}
      </View>
      <View>
        <Text style={[styles.label, { color: ink }]}>{label}</Text>
        <Text style={[styles.description, { color: ink }]}>{description}</Text>
      </View>
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    height: 84,
    padding: spacing.sm,
    borderRadius: radius.card,
    borderWidth: 2,
    borderColor: 'transparent',
    justifyContent: 'space-between',
  },
  selected: {
    borderColor: colors.primary,
    shadowColor: colors.ink,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 18,
    elevation: 6,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 22 },
  badges: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  mainBadge: { backgroundColor: colors.white, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  mainText: { fontFamily: fontFamily.bold, fontSize: 12, color: colors.primary },
  check: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontFamily: fontFamily.bold, fontSize: 15 },
  description: { fontFamily: fontFamily.medium, fontSize: 12 },
  locked: {
    flex: 1,
    backgroundColor: goalTints.locked.bg,
    borderRadius: 14,
    padding: 10,
    gap: spacing.xxs,
  },
  lockedLabel: { fontFamily: fontFamily.bold, fontSize: 12, color: colors.ink },
  lockedText: { fontFamily: fontFamily.regular, fontSize: 12, color: goalTints.locked.ink },
});
