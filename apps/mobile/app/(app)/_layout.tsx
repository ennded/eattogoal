import { Stack } from 'expo-router';
import { colors } from '../../src/theme/tokens';

export default function AppLayout() {
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.page } }}>
      {/* Recipe and targets slide in from the right, over the tabs. */}
      <Stack.Screen name="recipe/[id]" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="own-dish/index" options={{ animation: 'slide_from_right' }} />
      {/* A swipe back would lose what is typed without asking. */}
      <Stack.Screen name="own-dish/edit" options={{ animation: 'slide_from_right', gestureEnabled: false }} />
      <Stack.Screen name="own-dish/plan" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="plan-review" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="targets" options={{ animation: 'slide_from_right' }} />
      {['about', 'goal', 'activity', 'food', 'people', 'health'].map((name) => (
        <Stack.Screen key={name} name={`edit/${name}`} options={{ animation: 'slide_from_right' }} />
      ))}
      <Stack.Screen name="weight" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="delete-account" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="low-weight" options={{ animation: 'slide_from_right' }} />
      {/* Swiggy cart fill. The connected route is the deep link the Swiggy login comes back to. */}
      <Stack.Screen name="instamart/index" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="instamart/connected" options={{ animation: 'fade' }} />
    </Stack>
  );
}
