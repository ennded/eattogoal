import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { colors, radius } from '../theme/tokens';

interface BlockSkeletonProps {
  /** Height of each grey block, top to bottom. */
  blocks: number[];
  label: string;
  testID: string;
}

/** Grey blocks in the shape of the screen, gently pulsing while it loads. */
export function BlockSkeleton({ blocks, label, testID }: BlockSkeletonProps) {
  const opacity = useSharedValue(1);
  const pulse = useAnimatedStyle(() => ({ opacity: opacity.value }));
  useEffect(() => {
    opacity.value = withRepeat(withTiming(0.45, { duration: 700 }), -1, true);
  }, [opacity]);

  return (
    <Animated.View style={[styles.wrapper, pulse]} testID={testID} accessible accessibilityLabel={label}>
      {blocks.map((height, n) => (
        <View key={n} style={[styles.block, { height }]} />
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: 12 },
  block: { borderRadius: radius.card, backgroundColor: colors.track },
});
