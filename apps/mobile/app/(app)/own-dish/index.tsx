import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, CircleAlert, Pencil, Soup, Trash2, WifiOff } from 'lucide-react-native';
import type { OwnDishList } from '@eat2goal/shared';
import { BackHeader } from '../../../src/components/BackHeader';
import { BlockSkeleton } from '../../../src/components/BlockSkeleton';
import { Button } from '../../../src/components/Button';
import { CenterMessage } from '../../../src/components/CenterMessage';
import { DeleteDish } from '../../../src/components/ownDish/DeleteDish';
import { InfoCard } from '../../../src/components/plan/InfoCard';
import { SLOTS } from '../../../src/components/plan/MealCard';
import { PlanNotice } from '../../../src/components/plan/PlanNotice';
import { PressableScale } from '../../../src/components/PressableScale';
import { Screen } from '../../../src/components/Screen';
import { formatNumber } from '../../../src/lib/format';
import { describeOwnDishError, fetchOwnDishes } from '../../../src/lib/ownDishService';
import { redirectForPlanError, shouldRetry } from '../../../src/lib/planService';
import { useAuthStore } from '../../../src/stores/authStore';
import { colors, fontFamily, fontSize, radius, sizes, spacing, text } from '../../../src/theme/tokens';

const ICON = { size: 40, color: colors.primary, strokeWidth: 2 } as const;
type Dish = OwnDishList['dishes'][number];

/** "My dishes": the user's own dishes, to open, edit, delete or plan. */
export default function MyDishesScreen() {
  const router = useRouter();
  const { saved } = useLocalSearchParams<{ saved?: string }>();
  const userId = useAuthStore((s) => s.user?.id);
  const list = useQuery({ queryKey: ['ownDishes', userId], queryFn: fetchOwnDishes, retry: shouldRetry });
  const [deleting, setDeleting] = useState<Dish | null>(null);
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/profile'));
  const redirect = redirectForPlanError(list.error, 'load');
  useEffect(() => {
    if (redirect) router.replace(redirect);
  }, [redirect, router]);

  const header = <BackHeader title="My dishes" onBack={goBack} />;
  const problem = list.isError ? describeOwnDishError(list.error, 'load') : null;
  if (redirect || (!list.data && !problem)) {
    return (
      <Screen header={header} gap={14}>
        <BlockSkeleton blocks={[104, 104, 104]} label="Loading your dishes" testID="own-loading" />
      </Screen>
    );
  }
  if (!list.data) {
    return (
      <Screen header={header} footer={<Button title="Try again" onPress={() => void list.refetch()} loading={list.isFetching} testID="own-retry" />}>
        <CenterMessage icon={problem!.offline ? <WifiOff {...ICON} /> : <CircleAlert {...ICON} />} title={problem!.title} message={problem!.message} />
      </Screen>
    );
  }

  const { dishes, max } = list.data;
  const full = dishes.length >= max;
  const justSaved = dishes.find((dish) => dish.id === saved);
  return (
    <Screen header={header} gap={14} footer={<Button title="Make a new dish" onPress={() => router.push('/own-dish/edit')} disabled={full} testID="own-new" />}>
      {problem ? (
        <PlanNotice problem={problem}>
          <Button title="Try again" variant="secondary" onPress={() => void list.refetch()} loading={list.isFetching} testID="own-retry" />
        </PlanNotice>
      ) : null}
      {justSaved ? (
        <InfoCard title={`${justSaved.name} is saved`} lines={['Only you can see it.']} testID="own-saved">
          <Button title="Add to my plan" variant="secondary" onPress={() => router.push({ pathname: '/own-dish/plan', params: { id: justSaved.id } })} testID="own-saved-plan" />
        </InfoCard>
      ) : null}
      {full ? <Text style={text.body} testID="own-full">{`You have ${max} dishes. Delete one to make a new one.`}</Text> : null}
      {dishes.length === 0 ? (
        <CenterMessage icon={<Soup {...ICON} />} title="No dishes yet" message="Save a dish you cook at home, such as palak paratha with sambar. We work out its calories, protein and cost." />
      ) : (
        dishes.map((dish) => (
          <View key={dish.id} style={styles.card}>
            <PressableScale onPress={() => router.push({ pathname: '/recipe/[id]', params: { id: dish.id } })} accessibilityRole="button" accessibilityLabel={`Open ${dish.name}`} style={styles.open} testID={`own-open-${dish.id}`}>
              <View style={styles.body}>
                <Text style={styles.name}>{dish.name}</Text>
                <Text style={text.small}>{`${formatNumber(dish.nutrition.kcal)} kcal, ${formatNumber(dish.nutrition.protein)} g protein · ${dish.mealTypes.map((slot) => SLOTS[slot].label).join(', ')}`}</Text>
                {dish.blocked ? <Text style={styles.red}>Does not fit your diet, allergies or foods you avoid</Text> : null}
              </View>
              <ChevronRight size={20} color={colors.inkSoft} strokeWidth={2} />
            </PressableScale>
            <View style={styles.actions}>
              <PressableScale onPress={() => router.push({ pathname: '/own-dish/edit', params: { id: dish.id } })} accessibilityRole="button" accessibilityLabel={`Edit ${dish.name}`} style={styles.action} testID={`own-edit-${dish.id}`}>
                <Pencil size={18} color={colors.primary} strokeWidth={2} />
                <Text style={styles.actionText}>Edit</Text>
              </PressableScale>
              <PressableScale onPress={() => setDeleting(dish)} accessibilityRole="button" accessibilityLabel={`Delete ${dish.name}`} style={styles.action} testID={`own-delete-${dish.id}`}>
                <Trash2 size={18} color={colors.danger} strokeWidth={2} />
                <Text style={[styles.actionText, { color: colors.danger }]}>Delete</Text>
              </PressableScale>
            </View>
          </View>
        ))
      )}
      {deleting ? <DeleteDish dish={deleting} onDeleted={() => setDeleting(null)} onClose={() => setDeleting(null)} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.card },
  open: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: sizes.touchLarge, padding: spacing.md },
  body: { flex: 1, gap: 4 },
  name: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
  red: { fontFamily: fontFamily.bold, fontSize: fontSize.small, color: colors.danger },
  actions: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: colors.track },
  action: { flex: 1, minHeight: sizes.touchLarge, flexDirection: 'row', gap: spacing.xs, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontFamily: fontFamily.semibold, fontSize: fontSize.label, color: colors.primary },
});
