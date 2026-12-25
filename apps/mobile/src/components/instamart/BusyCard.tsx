import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ShoppingCart } from 'lucide-react-native';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { colors, fontFamily, spacing, text } from '../../theme/tokens';

/** A gently bouncing cart while Swiggy works (checking prices or filling the cart). */
export function BusyCard({ title, message, testID }: { title: string; message: string; testID: string }) {
  const lift = useSharedValue(0);
  useEffect(() => {
    lift.value = withRepeat(withSequence(withTiming(-8, { duration: 420 }), withTiming(0, { duration: 420 })), -1);
  }, [lift]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: lift.value }] }));
  return (
    <View style={styles.wrap} accessibilityRole="progressbar" accessibilityLabel={title} accessibilityLiveRegion="polite" testID={testID}>
      <Animated.View style={[styles.circle, style]}>
        <ShoppingCart size={40} color={colors.primary} strokeWidth={2} />
      </Animated.View>
      <Text style={styles.title}>{title}</Text>
      <Text style={[text.body, styles.message]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.xs, paddingVertical: spacing.xxl },
  circle: { width: 96, height: 96, borderRadius: 48, backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.xs },
  title: { fontFamily: fontFamily.extrabold, fontSize: 22, color: colors.ink, textAlign: 'center' },
  message: { textAlign: 'center', maxWidth: 300 },
});
