import { useEffect } from 'react';
import { ActivityIndicator, BackHandler, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { WifiOff } from 'lucide-react-native';
import { Button } from '../../src/components/Button';
import { CenterMessage } from '../../src/components/CenterMessage';
import { Screen } from '../../src/components/Screen';
import { logout } from '../../src/lib/authService';
import { resolveDestination } from '../../src/lib/profileService';
import { useAndroidBack } from '../../src/lib/useAndroidBack';
import { useAuthStore } from '../../src/stores/authStore';
import { colors, spacing } from '../../src/theme/tokens';

/**
 * A short stop after login and after About you. It sends goals that are still waiting on the phone, asks the
 * server what is saved, and opens the right screen: Goals, the missing About you step, or the Plan tab.
 */
export default function HomeScreen() {
  const router = useRouter();
  const userId = useAuthStore((s) => s.user?.id);
  // Logged in: Android back leaves the app. It never goes back to the screens before the login.
  useAndroidBack(BackHandler.exitApp);
  const signOut = useMutation({ mutationFn: logout });

  // Keyed by user, so one person's answer is never reused for another.
  const check = useQuery({
    queryKey: ['destination', userId],
    queryFn: resolveDestination,
    retry: false,
    gcTime: 0,
  });

  // Only an answer from now: an older one would send someone who just corrected the health check back to the doctor screen.
  const destination = check.isFetchedAfterMount ? check.data : undefined;
  useEffect(() => {
    if (destination) router.replace(destination);
  }, [destination, router]);

  if (check.isError) {
    return (
      <Screen
        footer={
          <>
            <Button title="Try again" onPress={() => void check.refetch()} loading={check.isFetching} />
            <Button title="Log out" variant="secondary" onPress={() => signOut.mutate()} loading={signOut.isPending} testID="logout" />
          </>
        }
      >
        <CenterMessage
          icon={<WifiOff size={40} color={colors.primary} strokeWidth={2} />}
          title="Can't reach Eat2Goal"
          message="We could not check your answers. Nothing was lost. Please try again."
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <View style={styles.center} testID="goals-check-loading">
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, paddingVertical: spacing.xxxl, alignItems: 'center', justifyContent: 'center' },
});
