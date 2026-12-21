import { Stack } from 'expo-router';
import { colors } from '../../../src/theme/tokens';

export default function AboutYouLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_right',
        contentStyle: { backgroundColor: colors.page },
      }}
    />
  );
}
