import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation } from '@tanstack/react-query';
import { ChevronRight, Target } from 'lucide-react-native';
import { Button } from '../../../src/components/Button';
import { PressableScale } from '../../../src/components/PressableScale';
import { Screen } from '../../../src/components/Screen';
import { RegionCard } from '../../../src/components/RegionCard';
import { SwiggyProfileRow } from '../../../src/components/instamart/SwiggyProfileRow';
import { TabTitle } from '../../../src/components/TabTitle';
import { logout } from '../../../src/lib/authService';
import { formatE164 } from '../../../src/lib/phone';
import { useAuthStore } from '../../../src/stores/authStore';
import { colors, fontFamily, fontSize, radius, sizes, spacing, text } from '../../../src/theme/tokens';

/** Who is signed in, the daily targets, and Log out. */
export default function ProfileScreen() {
  const router = useRouter();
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
      <PressableScale
        onPress={() => router.push('/targets')}
        accessibilityRole="button"
        accessibilityLabel="Your daily targets"
        style={styles.row}
        testID="open-targets"
      >
        <Target size={22} color={colors.primary} strokeWidth={2} />
        <View style={styles.rowText}>
          <Text style={styles.rowTitle}>Your daily targets</Text>
          <Text style={text.small}>Calories, protein, carbs and fat</Text>
        </View>
        <ChevronRight size={20} color={colors.inkSoft} strokeWidth={2} />
      </PressableScale>
      <RegionCard />
      <SwiggyProfileRow />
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
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: sizes.touchLarge + 16,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.card,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
  },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
});
