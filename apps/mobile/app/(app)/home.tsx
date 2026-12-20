import { StyleSheet, Text, View } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react-native';
import { Button } from '../../src/components/Button';
import { Screen } from '../../src/components/Screen';
import { logout } from '../../src/lib/authService';
import { formatE164 } from '../../src/lib/phone';
import { useAuthStore } from '../../src/stores/authStore';
import { colors, radius, spacing, text } from '../../src/theme/tokens';

/** Placeholder home. Goals (step 4) and the plan come later. */
export default function HomeScreen() {
  const user = useAuthStore((s) => s.user);
  const signOut = useMutation({ mutationFn: logout });

  const who = user?.phone ? formatE164(user.phone) : user?.googleId ? 'your Google account' : 'your account';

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
      <View style={styles.card}>
        <CheckCircle2 size={32} color={colors.success} strokeWidth={2} />
        <Text style={text.title} accessibilityRole="header">
          You're logged in
        </Text>
        <Text style={text.body}>Signed in as {who}.</Text>
      </View>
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
});
