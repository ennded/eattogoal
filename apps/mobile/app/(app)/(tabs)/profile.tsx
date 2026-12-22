import { StyleSheet, Text, View } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { Button } from '../../../src/components/Button';
import { Screen } from '../../../src/components/Screen';
import { TabTitle } from '../../../src/components/TabTitle';
import { logout } from '../../../src/lib/authService';
import { formatE164 } from '../../../src/lib/phone';
import { useAuthStore } from '../../../src/stores/authStore';
import { colors, radius, spacing, text } from '../../../src/theme/tokens';

/** Placeholder: who is signed in, and Log out. */
export default function ProfileScreen() {
  const user = useAuthStore((s) => s.user);
  const signOut = useMutation({ mutationFn: logout });
  const who = user?.phone ? formatE164(user.phone) : user?.googleId ? 'your Google account' : 'your account';

  return (
    <Screen
      edges={['top', 'left', 'right']}
      footer={
        <Button title="Log out" variant="secondary" onPress={() => signOut.mutate()} loading={signOut.isPending} testID="logout" />
      }
    >
      <TabTitle>Profile</TabTitle>
      <View style={styles.card}>
        <Text style={text.label}>{`Signed in as ${who}`}</Text>
        <Text style={text.small}>Editing your answers and settings is coming soon.</Text>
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
    gap: spacing.xxs,
  },
});
