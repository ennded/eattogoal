// Shared Jest setup for the mobile app (mocked native modules, no real device needed).

// Reanimated: see reanimatedStandIn.tsx for why this is a stand-in.
jest.mock('react-native-reanimated', () => jest.requireActual('./reanimatedStandIn').reanimatedStandIn());

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(async () => undefined),
  notificationAsync: jest.fn(async () => undefined),
  selectionAsync: jest.fn(async () => undefined),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));

// AsyncStorage: the library's own in-memory mock (used by the goal store).
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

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
  const names = ['Armchair', 'Footprints', 'Activity', 'ArrowLeft', 'Lock', 'CheckCircle2', 'Ban', 'Check', 'Clock', 'Dumbbell', 'Egg', 'IndianRupee', 'Info', 'Salad', 'TrendingDown', 'TrendingUp', 'UtensilsCrossed', 'Leaf', 'Sprout', 'Stethoscope', 'RefreshCw', 'Minus', 'Pencil', 'Plus', 'CalendarDays', 'ShoppingBasket', 'User', 'Coffee', 'Soup', 'Cookie', 'Moon', 'WifiOff', 'CircleAlert', 'ArrowLeftRight', 'X', 'House', 'Search', 'ExternalLink', 'CircleCheck', 'SearchX', 'Target', 'ChevronRight', 'ShoppingCart', 'MapPin', 'Unlink', 'TriangleAlert', 'PackageX', 'Receipt', 'Plug', 'BadgeCheck', 'Banknote', 'Smartphone', 'Scale', 'HeartPulse', 'Users', 'Trash2'];
  return Object.fromEntries(names.map((name) => [name, icon(name)]));
});

// The in-app browser for the Swiggy login. Tests set what it returns.
jest.mock('expo-web-browser', () => ({
  openAuthSessionAsync: jest.fn(async () => ({ type: 'cancel' })),
  dismissAuthSession: jest.fn(),
  WebBrowserResultType: { CANCEL: 'cancel', DISMISS: 'dismiss', OPENED: 'opened', LOCKED: 'locked' },
}));

// SafeAreaView renders nothing in Jest until the native side reports the insets; use the library's mock.
jest.mock('react-native-safe-area-context', () =>
  jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

// The native slider is replaced by a plain view that keeps its props, so tests can call onValueChange.
jest.mock('@react-native-community/slider', () => {
  const { View } = jest.requireActual('react-native');
  return { __esModule: true, default: (props: object) => <View {...props} /> };
});
