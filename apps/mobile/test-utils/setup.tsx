// Shared Jest setup for the mobile app (mocked native modules, no real device needed).

// Reanimated: its official Jest mock does not load with this Expo SDK (it needs the native worklet runtime),
// so this is a small stand-in for the parts the app uses. Extend it when a new feature needs more.
jest.mock('react-native-reanimated', () => {
  const { View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: { View, createAnimatedComponent: (component: unknown) => component },
    useSharedValue: (initial: unknown) => ({ value: initial }),
    useAnimatedStyle: (factory: () => object) => factory(),
    withSpring: (to: unknown) => to,
    withTiming: (to: unknown) => to,
  };
});

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(async () => undefined),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
}));

// In-memory SecureStore, so tests can check what was saved and cleared.
const mockSecureStoreData = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => mockSecureStoreData.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => {
    mockSecureStoreData.set(key, value);
  }),
  deleteItemAsync: jest.fn(async (key: string) => {
    mockSecureStoreData.delete(key);
  }),
}));

beforeEach(() => {
  mockSecureStoreData.clear();
  process.env.EXPO_PUBLIC_API_URL = 'http://10.0.2.2:4000';
});

// Icons are drawn with react-native-svg and shipped as ESM; tests only need a placeholder.
jest.mock('lucide-react-native', () => {
  const { View } = jest.requireActual('react-native');
  const icon = (name: string) => {
    const Icon = () => <View testID={`icon-${name}`} />;
    Icon.displayName = name;
    return Icon;
  };
  return { ArrowLeft: icon('ArrowLeft'), Lock: icon('Lock'), CheckCircle2: icon('CheckCircle2') };
});

// SafeAreaView renders nothing in Jest until the native side reports the insets; use the library's mock.
jest.mock('react-native-safe-area-context', () =>
  jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
