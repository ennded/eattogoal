// A small stand-in for react-native-reanimated, for the parts the app uses.
// The library's own Jest mock does not load with this Expo SDK (it needs the native worklet runtime).
// Extend it when a new feature needs more.
export function reanimatedStandIn() {
  const { Text, View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: { View, Text, createAnimatedComponent: (component: unknown) => component },
    useSharedValue: (initial: unknown) => ({ value: initial }),
    useAnimatedStyle: (factory: () => object) => factory(),
    useReducedMotion: jest.fn(() => false),
    interpolate: (_value: number, _input: number[], output: number[]) => output[output.length - 1],
    Extrapolation: { CLAMP: 'clamp' },
    withSpring: (to: unknown) => to,
    withTiming: (to: unknown) => to,
    withRepeat: (animation: unknown) => animation,
    FadeInLeft: { duration: () => undefined },
    FadeInRight: { duration: () => undefined },
    FadeIn: { duration: () => undefined },
    FadeOut: { duration: () => undefined },
    SlideInDown: { duration: () => undefined },
    LinearTransition: { duration: () => undefined },
    FadeInDown: { duration: () => ({ delay: () => undefined }), delay: () => ({ duration: () => undefined }) },
    ZoomIn: { duration: () => undefined },
    withSequence: (...animations: unknown[]) => animations[animations.length - 1],
    Easing: { inOut: () => undefined, ease: undefined, linear: undefined },
  };
}
