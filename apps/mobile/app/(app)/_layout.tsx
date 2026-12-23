import { Stack } from 'expo-router';
import { colors } from '../../src/theme/tokens';

export default function AppLayout() {
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.page } }}>
      {/* Recipe and targets slide in from the right, over the tabs. */}
      <Stack.Screen name="recipe/[id]" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="targets" options={{ animation: 'slide_from_right' }} />
    </Stack>
  );
}
