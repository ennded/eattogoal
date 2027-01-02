import type { ComponentType } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ChevronRight, Dumbbell, HeartPulse, Scale, Soup, Target, TrendingUp, User, Users, UtensilsCrossed, type LucideProps } from 'lucide-react-native';
import { Button } from '../../../src/components/Button';
import { PressableScale } from '../../../src/components/PressableScale';
import { Screen } from '../../../src/components/Screen';
import { LegalLink, useLegalPages } from '../../../src/components/LegalLink';
import { RegionCard } from '../../../src/components/RegionCard';
import { SwiggyProfileRow } from '../../../src/components/instamart/SwiggyProfileRow';
import { TabTitle } from '../../../src/components/TabTitle';
import { GOAL_LABELS } from '../../../src/components/profile/GoalPicker';
import { RegionPlanOffer } from '../../../src/components/profile/RegionPlanOffer';
import { formatRs, peopleLabel } from '../../../src/lib/budgetRules';
import { shouldRetry } from '../../../src/lib/planService';
import { fetchProfile, type Profile } from '../../../src/lib/profileService';
import { formatKg } from '../../../src/lib/weight';
import { logout } from '../../../src/lib/authService';
import { formatE164 } from '../../../src/lib/phone';
import { useAuthStore } from '../../../src/stores/authStore';
import { colors, fontFamily, fontSize, radius, sizes, spacing, text } from '../../../src/theme/tokens';

interface Row {
  id: string;
  href: Href;
  icon: ComponentType<LucideProps>;
  title: string;
  /** What is saved now, or what is behind the row while the profile loads. */
  text: (profile: Profile | null | undefined) => string;
}

const kg = (profile: Profile | null | undefined) => (profile?.weightKg != null ? `${formatKg(profile.weightKg)} kg` : '');

const ROWS: Row[] = [
  { id: 'targets', href: '/targets', icon: Target, title: 'Your daily targets', text: () => 'Calories, protein, carbs and fat' },
  { id: 'weight', href: '/weight', icon: Scale, title: 'Weight log', text: (p) => (kg(p) ? `Last: ${kg(p)}` : p ? 'Add your weight' : 'Your weight over time') },
  { id: 'about', href: '/edit/about', icon: User, title: 'About me', text: () => 'Name, gender, age, height and weight' },
  { id: 'goal', href: '/edit/goal', icon: TrendingUp, title: 'Goal', text: (p) => (p?.mainGoal && GOAL_LABELS[p.mainGoal]) || 'What you want to reach' },
  { id: 'activity', href: '/edit/activity', icon: Dumbbell, title: 'Activity', text: () => 'Your week and your workouts' },
  { id: 'food', href: '/edit/food', icon: UtensilsCrossed, title: 'Food and allergies', text: () => 'Diet, allergies and foods to avoid' },
  { id: 'dishes', href: '/own-dish', icon: Soup, title: 'My dishes', text: () => 'Dishes you cook at home' },
  {
    id: 'people',
    href: '/edit/people',
    icon: Users,
    title: 'People and budget',
    text: (p) => (p?.householdSize != null && p.weeklyBudgetInr != null ? `${peopleLabel(p.householdSize)}, ${formatRs(p.weeklyBudgetInr)} a week` : 'Who you cook for, and your budget'),
  },
  { id: 'health', href: '/edit/health', icon: HeartPulse, title: 'Health check', text: () => 'Tell us if something changed' },
];

/** Who is signed in, every answer to look at or change, and Log out. */
export default function ProfileScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const legal = useLegalPages();
  const signOut = useMutation({ mutationFn: logout });
  // Only for the short texts: every row works without it.
  const profile = useQuery({ queryKey: ['profile', user?.id], queryFn: fetchProfile, retry: shouldRetry });
  const name = profile.data?.name;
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
        {name ? (
          <Text style={styles.name} testID="profile-name">
            {name}
          </Text>
        ) : null}
        <Text style={text.label}>{`Signed in as ${who}`}</Text>
      </View>
      {profile.isError ? (
        <View style={styles.card}>
          <Text style={text.error} accessibilityRole="alert" testID="profile-error">
            We could not load your answers. Nothing was changed.
          </Text>
          <Button title="Try again" variant="secondary" onPress={() => void profile.refetch()} loading={profile.isFetching} testID="profile-retry" />
        </View>
      ) : null}
      {ROWS.map(({ id, href, icon: Icon, title, text: describe }) => (
        <PressableScale
          key={id}
          onPress={() => router.push(href)}
          accessibilityRole="button"
          accessibilityLabel={title}
          style={styles.row}
          testID={`open-${id}`}
        >
          <Icon size={22} color={colors.primary} strokeWidth={2} />
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>{title}</Text>
            <Text style={text.small}>{describe(profile.data)}</Text>
          </View>
          <ChevronRight size={20} color={colors.inkSoft} strokeWidth={2} />
        </PressableScale>
      ))}
      <RegionCard afterSave={profile.data?.weightLossPaused ? null : <RegionPlanOffer />} />
      <SwiggyProfileRow />
      <View style={styles.legal}>
        <LegalLink page="privacy" onOpen={legal.open} row />
        <LegalLink page="terms" onOpen={legal.open} row />
      </View>
      {legal.problem}
      <Pressable
        accessibilityRole="link"
        accessibilityLabel="Delete my account"
        onPress={() => router.push('/delete-account')}
        style={styles.deleteLink}
        testID="open-delete-account"
      >
        <Text style={styles.deleteText}>Delete my account</Text>
      </Pressable>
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
  legal: { flexDirection: 'row', justifyContent: 'center', gap: spacing.lg },
  deleteLink: { minHeight: sizes.touch, alignItems: 'center', justifyContent: 'center' },
  deleteText: { fontFamily: fontFamily.semibold, fontSize: fontSize.label, color: colors.danger, textDecorationLine: 'underline' },
  name: { fontFamily: fontFamily.extrabold, fontSize: 20, color: colors.ink },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
});
