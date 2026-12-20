import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Stack, useRouter, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/plus-jakarta-sans';
import { AppErrorFallback } from '../src/components/AppErrorFallback';
import { bootstrapSession } from '../src/lib/authService';
import { useAuthStore } from '../src/stores/authStore';
import { useGoalStore } from '../src/stores/goalStore';
import { colors } from '../src/theme/tokens';

// Keep the native splash (brand green, "Eat2Goal") up until fonts and the silent login check are done.
void SplashScreen.preventAutoHideAsync().catch(() => undefined);

const queryClient = new QueryClient({
  defaultOptions: { mutations: { retry: false }, queries: { retry: 1, refetchOnWindowFocus: false } },
});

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
    if (ready) void SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);

  if (!fontsReady) return null; // native splash is still showing

  if (status === 'bootstrapError') {
    return (
      <AppErrorFallback
        title="Can't reach Eat2Goal"
        message="Check your internet connection. You are still logged in, nothing was lost."
        onRetry={() => {
          useAuthStore.getState().setStatus('loading');
          void bootstrapSession();
        }}
      />
    );
  }

  if (status === 'loading' || !goalsLoaded) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }

  return (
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
    </QueryClientProvider>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.page },
});
