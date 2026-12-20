import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react-native';
import { Button } from '../../src/components/Button';
import { Screen } from '../../src/components/Screen';
import { logout } from '../../src/lib/authService';
import { resolveDestination } from '../../src/lib/profileService';
import { formatE164 } from '../../src/lib/phone';
import { useAuthStore } from '../../src/stores/authStore';
import { colors, radius, spacing, text } from '../../src/theme/tokens';

/** Placeholder home. About you (4b) and the plan come later. */
export default function HomeScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const signOut = useMutation({ mutationFn: logout });

  // Sends goals that are still waiting on the phone, then asks the server what is saved and where the
  // user should go (Goals, About you, or here). Keyed by user, so one person's answer is never reused for another.
  const check = useQuery({
    queryKey: ['destination', user?.id],
    queryFn: resolveDestination,
    retry: false,
    gcTime: 0,
  });

  useEffect(() => {
    if (check.data && check.data !== '/home') router.replace(check.data);
  }, [check.data, router]);

  const who = user?.phone ? formatE164(user.phone) : user?.googleId ? 'your Google account' : 'your account';
  const ready = check.data === '/home';

  return (
    <Screen
      footer={
        <Button
          title="Log out"
          variant="secondary"
          onPress={() => signOut.mutate()}
          loading={signOut.isPending}
          testID="logout"
        />
      }
    >
      {ready ? (
        <View style={styles.card}>
          <CheckCircle2 size={32} color={colors.success} strokeWidth={2} />
          <Text style={text.title} accessibilityRole="header">
            You're logged in
          </Text>
          <Text style={text.body}>Signed in as {who}. Your goals are saved.</Text>
        </View>
      ) : check.isError ? (
        <View style={styles.card} testID="goals-check-error">
          <Text style={text.title} accessibilityRole="header">
            Can't reach Eat2Goal
          </Text>
          <Text style={text.body}>We could not check your goals. Your picks are safe on this phone.</Text>
          <Button title="Try again" onPress={() => void check.refetch()} loading={check.isFetching} />
        </View>
      ) : (
        <View style={styles.center} testID="goals-check-loading">
          <ActivityIndicator color={colors.primary} size="large" />
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.cardLarge,
    padding: spacing.lg,
    gap: spacing.xs,
  },
  center: { paddingVertical: spacing.xxxl, alignItems: 'center' },
});
