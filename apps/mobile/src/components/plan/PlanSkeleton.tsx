import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { colors, radius, sizes } from '../../theme/tokens';

/** Grey blocks in the shape of the plan, gently pulsing while it loads. */
export function PlanSkeleton() {
  const opacity = useSharedValue(1);
  const pulse = useAnimatedStyle(() => ({ opacity: opacity.value }));
  useEffect(() => {
    opacity.value = withRepeat(withTiming(0.45, { duration: 700 }), -1, true);
  }, [opacity]);

  return (
    <Animated.View style={[styles.wrapper, pulse]} testID="plan-loading" accessible accessibilityLabel="Loading your plan">
      <View style={styles.row}>
        {[0, 1, 2, 3, 4, 5, 6].map((n) => (
          <View key={n} style={styles.day} />
        ))}
      </View>
      <View style={styles.totals} />
      {[0, 1, 2, 3].map((n) => (
        <View key={n} style={styles.meal} />
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: 12 },
  row: { flexDirection: 'row', gap: 5 },
  day: { flex: 1, height: sizes.dayCell, borderRadius: 14, backgroundColor: colors.track },
  totals: { height: 88, borderRadius: radius.cardLarge, backgroundColor: colors.track },
  meal: { height: 92, borderRadius: radius.card, backgroundColor: colors.track },
});
