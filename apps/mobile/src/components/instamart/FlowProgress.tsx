import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { colors, fontFamily, fontSize, radius, spacing } from '../../theme/tokens';

export const FLOW_STEPS = ['Connect', 'Address', 'Check', 'Done'] as const;
/** When the user can order in the app. */
export const ORDER_STEPS = ['Connect', 'Address', 'Check', 'Pay'] as const;

/** "Step 2 of 4 · Address" with a bar that slides to the step. */
export function FlowProgress({ step, steps = FLOW_STEPS }: { step: number; steps?: readonly string[] }) {
  const progress = useSharedValue(step / steps.length);
  useEffect(() => {
    progress.value = withTiming(step / steps.length, { duration: 320 });
  }, [step, steps, progress]);
  const fill = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));
  return (
    <View style={styles.wrap} accessible accessibilityLabel={`Step ${step} of ${steps.length}, ${steps[step - 1]}`} testID="flow-progress">
      <Text style={styles.label}>{`Step ${step} of ${steps.length} · ${steps[step - 1]}`}</Text>
      <View style={styles.track}>
        <Animated.View style={[styles.fill, fill]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
  label: { fontFamily: fontFamily.semibold, fontSize: fontSize.caption, color: colors.inkSoft },
  track: { height: 6, borderRadius: radius.pill, backgroundColor: colors.track, overflow: 'hidden' },
  fill: { height: 6, borderRadius: radius.pill, backgroundColor: colors.primary },
});
