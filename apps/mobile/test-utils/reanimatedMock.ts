// Jest maps 'react-native-reanimated/mock' to this file (see jest.config.js), so every mock of
// Reanimated, including the one that expo-router/testing-library installs, uses the same stand-in.
import { reanimatedStandIn } from './reanimatedStandIn';

const mock = reanimatedStandIn();

export default mock.default;
export const useSharedValue = mock.useSharedValue;
export const useAnimatedStyle = mock.useAnimatedStyle;
export const useReducedMotion = mock.useReducedMotion;
export const interpolate = mock.interpolate;
export const Extrapolation = mock.Extrapolation;
export const withSpring = mock.withSpring;
export const withTiming = mock.withTiming;
export const withRepeat = mock.withRepeat;
export const FadeInLeft = mock.FadeInLeft;
export const FadeInRight = mock.FadeInRight;
export const FadeIn = mock.FadeIn;
export const FadeOut = mock.FadeOut;
export const SlideInDown = mock.SlideInDown;
export const FadeInDown = mock.FadeInDown;
export const ZoomIn = mock.ZoomIn;
export const withSequence = mock.withSequence;
export const Easing = mock.Easing;
