import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { colors, radius } from '../../theme/tokens';

/** Grey blocks in the shape of the grocery list, gently pulsing while it loads. */
export function GrocerySkeleton() {
  const opacity = useSharedValue(1);
  const pulse = useAnimatedStyle(() => ({ opacity: opacity.value }));
  useEffect(() => {
    opacity.value = withRepeat(withTiming(0.45, { duration: 700 }), -1, true);
  }, [opacity]);

  return (
    <Animated.View style={[styles.wrapper, pulse]} testID="grocery-loading" accessible accessibilityLabel="Loading your grocery list">
      <View style={styles.summary} />
      {[0, 1, 2, 3, 4].map((n) => (
        <View key={n} style={styles.row} />
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: 12 },
  summary: { height: 110, borderRadius: radius.card, backgroundColor: colors.track },
  row: { height: 116, borderRadius: radius.card, backgroundColor: colors.track },
});
