import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Stack, useRouter, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/plus-jakarta-sans';
import { AppErrorFallback } from '../src/components/AppErrorFallback';
import { OpeningAnimation } from '../src/components/OpeningAnimation';
import { bootstrapSession } from '../src/lib/authService';
import { queryClient } from '../src/lib/queryClient';
import { useAuthStore } from '../src/stores/authStore';
import { useGoalStore } from '../src/stores/goalStore';
import { colors } from '../src/theme/tokens';

// Keep the native splash (brand green, "Eat2Goal") up until the fonts are there. Then the opening animation takes over
// on the same green, while the silent login check goes on.
void SplashScreen.preventAutoHideAsync().catch(() => undefined);

// Once per app start, not again when this layout is created a second time.
let opened = false;

/** Root error boundary (Expo Router calls this when a screen throws while rendering). */
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  return <AppErrorFallback onRetry={() => void retry()} />;
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
  });
  const status = useAuthStore((s) => s.status);
  const [opening, setOpening] = useState(!opened);
  const onOpened = useCallback(() => {
    opened = true;
    setOpening(false);
  }, []);
  // The saved goal picks load from AsyncStorage; wait for them so Goals never flashes empty.
  const [goalsLoaded, setGoalsLoaded] = useState(() => useGoalStore.persist.hasHydrated());
  useEffect(() => {
    const unsubscribe = useGoalStore.persist.onFinishHydration(() => setGoalsLoaded(true));
    setGoalsLoaded(useGoalStore.persist.hasHydrated());
    return unsubscribe;
  }, []);

  useEffect(() => {
    void bootstrapSession();
  }, []);

  // When a signed-in session ends (Log out, or the server refuses the refresh token), the screens of the
  // signed-in group are removed. Without this, the router has no screen left to show and the app goes blank.
  // Always land on Goals, the first screen of the signed-out flow.
  const router = useRouter();
  const previousStatus = useRef(status);
  useEffect(() => {
    if (previousStatus.current === 'signedIn' && status === 'signedOut') router.replace('/goals');
    previousStatus.current = status;
  }, [status, router]);

  const fontsReady = fontsLoaded || fontError !== null;
  const ready = fontsReady && goalsLoaded && status !== 'loading';

  useEffect(() => {
    if (fontsReady) void SplashScreen.hideAsync().catch(() => undefined);
  }, [fontsReady]);

  if (!fontsReady) return null; // native splash is still showing

  const withOpening = (screen: ReactNode) => (
    <View style={styles.root}>
      {screen}
      {opening ? <OpeningAnimation ready={ready} onDone={onOpened} /> : null}
    </View>
  );

  if (status === 'bootstrapError') {
    return withOpening(
      <AppErrorFallback
        title="Can't reach Eat2Goal"
        message="Check your internet connection, or wait a moment and try again. You are still logged in, nothing was lost."
        onRetry={() => {
          useAuthStore.getState().setStatus('loading');
          void bootstrapSession();
        }}
      />,
    );
  }

  if (status === 'loading' || !goalsLoaded) {
    return withOpening(
      <View style={styles.loading}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>,
    );
  }

  return withOpening(
    <QueryClientProvider client={queryClient}>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.page } }}>
        <Stack.Protected guard={status === 'signedOut'}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
        <Stack.Protected guard={status === 'signedIn'}>
          <Stack.Screen name="(app)" />
        </Stack.Protected>
        <Stack.Screen name="goals" />
        <Stack.Screen name="spike" />
      </Stack>
    </QueryClientProvider>,
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.primary },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.page },
});
