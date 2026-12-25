import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, Extrapolation, interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { colors, fontFamily } from '../theme/tokens';

// 1.35 s of motion and a 0.25 s fade: 1.6 s in all. With reduced motion: a still picture for 0.6 s, no fade.
export const MOTION_MS = 1350;
export const FADE_MS = 250;
export const STILL_MS = 600;

const STAGE = 200;
/** Food that drops into the bowl: where it lands (from the middle of the stage), its colour, and when it falls. */
const FOOD = [
  { x: -38, y: -14, size: 36, color: colors.carbs, from: 0.02 },
  { x: 2, y: -24, size: 42, color: colors.protein, from: 0.1 },
  { x: 40, y: -13, size: 34, color: colors.accent, from: 0.18 },
] as const;

/**
 * App opening: food drops into a bowl, the bowl turns into a target (the goal), then "Eat2Goal". It starts on the green
 * of the native splash and plays while the app loads underneath. A ready app is never held longer than MOTION_MS + FADE_MS;
 * an app that is not ready yet keeps the last picture instead of a blank screen.
 */
export function OpeningAnimation({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const reduced = useReducedMotion();
  const progress = useSharedValue(reduced ? 1 : 0);
  const cover = useSharedValue(1);
  const [played, setPlayed] = useState(false);

  // Timers, not animation callbacks, decide when it ends: the app opens even if the animation cannot run.
  useEffect(() => {
    if (!reduced) progress.value = withTiming(1, { duration: MOTION_MS, easing: Easing.linear });
    const timer = setTimeout(() => setPlayed(true), reduced ? STILL_MS : MOTION_MS);
    return () => clearTimeout(timer);
  }, [reduced, progress]);

  const leaving = played && ready;
  useEffect(() => {
    if (!leaving) return undefined;
    if (!reduced) cover.value = withTiming(0, { duration: FADE_MS });
    const timer = setTimeout(onDone, reduced ? 0 : FADE_MS);
    return () => clearTimeout(timer);
  }, [leaving, reduced, cover, onDone]);

  const coverStyle = useAnimatedStyle(() => ({ opacity: cover.value }));
  const bowlStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.08, 0.5, 0.62], [0, 1, 1, 0], Extrapolation.CLAMP),
    transform: [{ scale: interpolate(progress.value, [0, 0.12, 0.46, 0.62], [0.8, 1, 1, 0.5], Extrapolation.CLAMP) }],
  }));
  const goalStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.48, 0.6], [0, 1], Extrapolation.CLAMP),
    transform: [{ scale: interpolate(progress.value, [0.48, 0.68, 0.78], [0.4, 1.08, 1], Extrapolation.CLAMP) }],
  }));
  const nameStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.68, 0.84], [0, 1], Extrapolation.CLAMP),
    transform: [{ translateY: interpolate(progress.value, [0.68, 0.86], [16, 0], Extrapolation.CLAMP) }],
  }));

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.cover, coverStyle]} accessible accessibilityLabel="Eat2Goal" testID="opening">
      <View style={styles.stage}>
        {FOOD.map((food) => (
          <Food key={food.color} progress={progress} {...food} />
        ))}
        <Animated.View style={[styles.layer, bowlStyle]}>
          <Svg width={STAGE} height={STAGE} viewBox="0 0 200 200">
            <Path d="M28 100 H172 C172 140 142 166 100 166 C58 166 28 140 28 100 Z" fill={colors.white} />
            <Rect x={72} y={164} width={56} height={10} rx={5} fill={colors.white} />
            <Path d="M46 114 C50 132 64 144 82 149" stroke={colors.primaryTint} strokeWidth={7} strokeLinecap="round" fill="none" />
          </Svg>
        </Animated.View>
        <Animated.View style={[styles.layer, goalStyle]}>
          <Svg width={STAGE} height={STAGE} viewBox="0 0 200 200">
            <Circle cx={100} cy={100} r={70} fill={colors.white} />
            <Circle cx={100} cy={100} r={52} fill={colors.protein} />
            <Circle cx={100} cy={100} r={35} fill={colors.white} />
            <Circle cx={100} cy={100} r={18} fill={colors.accent} />
          </Svg>
        </Animated.View>
      </View>
      <Animated.Text style={[styles.name, nameStyle]} maxFontSizeMultiplier={1.4}>
        Eat2Goal
      </Animated.Text>
    </Animated.View>
  );
}

function Food({ progress, x, y, size, color, from }: { progress: { value: number }; x: number; y: number; size: number; color: string; from: number }) {
  const style = useAnimatedStyle(() => ({
    // Falls in, waits in the bowl, then moves to the middle and becomes the goal.
    opacity: interpolate(progress.value, [from, from + 0.06, 0.54, 0.6], [0, 1, 1, 0], Extrapolation.CLAMP),
    transform: [
      { translateX: interpolate(progress.value, [0.46, 0.58], [x, 0], Extrapolation.CLAMP) },
      { translateY: interpolate(progress.value, [from, from + 0.18, from + 0.23, from + 0.28, 0.46, 0.58], [-130, y, y - 9, y, y, 0], Extrapolation.CLAMP) },
      { scale: interpolate(progress.value, [0.46, 0.58], [1, 0.6], Extrapolation.CLAMP) },
    ],
  }));
  return (
    <Animated.View
      style={[styles.food, { width: size, height: size, borderRadius: size / 2, marginLeft: -size / 2, marginTop: -size / 2, backgroundColor: color }, style]}
    />
  );
}

const styles = StyleSheet.create({
  cover: { backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', gap: 12 },
  stage: { width: STAGE, height: STAGE },
  layer: { position: 'absolute', left: 0, top: 0 },
  food: { position: 'absolute', left: STAGE / 2, top: STAGE / 2 },
  name: { fontFamily: fontFamily.extrabold, fontSize: 36, color: colors.white, letterSpacing: -0.5 },
});
