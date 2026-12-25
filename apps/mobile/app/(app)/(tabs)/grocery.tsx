import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { CalendarDays, CircleAlert, CircleCheck, ShoppingBasket, WifiOff } from 'lucide-react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';
import type { GroceryLineResponse } from '@eat2goal/shared';
import { Button } from '../../../src/components/Button';
import { CenterMessage } from '../../../src/components/CenterMessage';
import { Screen } from '../../../src/components/Screen';
import { TabTitle } from '../../../src/components/TabTitle';
import { Toast } from '../../../src/components/Toast';
import { AtHomeRow, GroceryRow } from '../../../src/components/grocery/GroceryRow';
import { GrocerySkeleton } from '../../../src/components/grocery/GrocerySkeleton';
import { GrocerySummary } from '../../../src/components/grocery/GrocerySummary';
import { PantrySheet, type PantryDraft } from '../../../src/components/grocery/PantrySheet';
import { ShopSheet } from '../../../src/components/grocery/ShopSheet';
import { PlanNotice } from '../../../src/components/plan/PlanNotice';
import { describeGroceryError, fetchGroceryList, formatGrams, setPantryAmount } from '../../../src/lib/groceryService';
import { buildPlan, describePlanError, fetchCurrentPlan, redirectForPlanError, shouldRetry } from '../../../src/lib/planService';
import { fetchInstamartStatus } from '../../../src/lib/instamartService';
import { fetchProfile } from '../../../src/lib/profileService';
import { useAuthStore } from '../../../src/stores/authStore';
import { colors, fontFamily, fontSize, radius, spacing, text } from '../../../src/theme/tokens';

const EDGES = ['top', 'left', 'right'] as const;
const ICON = { size: 40, color: colors.primary, strokeWidth: 2 } as const;
const TITLE = 'Grocery list';

const successHaptic = () => {
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
};

/** The grocery list of the approved plan (mockup 19): what to buy, what is at home, where to find it. */
export default function GroceryScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id);
  const planKey = ['plan', userId];

  // The same plan query as the Plan tab, so an approval there shows here at once.
  const current = useQuery({ queryKey: planKey, queryFn: fetchCurrentPlan, retry: shouldRetry });
  const plan = current.data;
  const approved = plan?.status === 'approved';
  const list = useQuery({
    queryKey: ['grocery', userId, plan?.id],
    queryFn: () => fetchGroceryList(plan!.id),
    enabled: approved,
    retry: shouldRetry,
  });
  // Only for the budget line. If it fails, only that line is hidden.
  const profile = useQuery({ queryKey: ['profile', userId], queryFn: fetchProfile, enabled: Boolean(list.data), retry: shouldRetry });
  // Swiggy cart fill. null: off on the server (INSTAMART_ENABLED). If this fails, the button stays hidden.
  const instamart = useQuery({ queryKey: ['instamart', userId], queryFn: fetchInstamartStatus, enabled: Boolean(list.data), retry: shouldRetry });

  const goToPlan = () => router.navigate('/plan');
  // Loads the plan again, then its list: if the plan is the same one, its list would otherwise stay failed.
  const reload = async () => {
    await current.refetch();
    await queryClient.invalidateQueries({ queryKey: ['grocery', userId] });
  };
  const build = useMutation({
    mutationFn: buildPlan,
    onSuccess: (next) => {
      queryClient.setQueryData(planKey, next);
      goToPlan();
    },
  });

  // "I have this" sheet and "Find in shop" sheet.
  const [haveLine, setHaveLine] = useState<GroceryLineResponse | null>(null);
  // Amounts typed but not saved, per food. Closing the sheet keeps them; saving removes them.
  const [drafts, setDrafts] = useState<Record<string, PantryDraft | undefined>>({});
  const [shopLine, setShopLine] = useState<GroceryLineResponse | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const hideToast = useCallback(() => setToast(null), []);
  // Set before mutate, so a second tap in the same frame sends nothing.
  const saveLock = useRef(false);
  const save = useMutation({
    mutationFn: ({ line, grams }: { line: GroceryLineResponse; grams: number }) => setPantryAmount(line.foodId, grams),
    onSuccess: async (_pantry, { line, grams }) => {
      successHaptic();
      setHaveLine(null);
      setDrafts((all) => ({ ...all, [line.foodId]: undefined }));
      setToast(grams > 0 ? `Saved: ${formatGrams(grams)} of ${line.name} at home` : `${line.name} taken off your list at home`);
      await queryClient.invalidateQueries({ queryKey: ['grocery', userId] });
    },
    onSettled: () => {
      saveLock.current = false;
    },
  });
  const openHave = (line: GroceryLineResponse) => {
    if (save.isPending) return;
    save.reset();
    setHaveLine(line);
  };
  const sendSave = (grams: number) => {
    if (!haveLine || saveLock.current) return;
    saveLock.current = true;
    save.mutate({ line: haveLine, grams });
  };
  // The sheet stays open while saving, so a failure can be shown with the typed amount.
  const closeHave = () => {
    if (!save.isPending) setHaveLine(null);
  };

  const redirect =
    redirectForPlanError(current.isFetching ? null : current.error, 'load') ??
    redirectForPlanError(list.isFetching ? null : list.error, 'load') ??
    redirectForPlanError(build.error, 'build');
  useEffect(() => {
    if (redirect) router.replace(redirect);
  }, [redirect, router]);

  if (redirect || current.isPending || (approved && list.isPending)) {
    return (
      <Screen edges={EDGES} gap={14}>
        <TabTitle>{TITLE}</TabTitle>
        <GrocerySkeleton />
      </Screen>
    );
  }

  const planButton = <Button title="Go to Plan" onPress={goToPlan} testID="grocery-go-plan" />;

  // The plan did not load, so there is nothing to show yet.
  if (plan === undefined) {
    const problem = describePlanError(current.error, 'load');
    return (
      <Screen edges={EDGES} footer={<Button title="Try again" onPress={() => void current.refetch()} loading={current.isFetching} testID="grocery-retry" />}>
        <TabTitle>{TITLE}</TabTitle>
        <CenterMessage icon={problem.offline ? <WifiOff {...ICON} /> : <CircleAlert {...ICON} />} title={problem.title} message={problem.message} />
      </Screen>
    );
  }

  if (plan === null || plan.status === 'draft') {
    return (
      <Screen edges={EDGES} footer={planButton}>
        <TabTitle>{TITLE}</TabTitle>
        <CenterMessage
          icon={plan ? <CalendarDays {...ICON} /> : <ShoppingBasket {...ICON} />}
          title={plan ? 'Approve your plan first' : 'No plan yet'}
          message={
            plan
              ? 'Your grocery list is made from the plan you approve. Check your meals, then tap Approve plan.'
              : 'Build and approve a week plan. Your grocery list is made from it.'
          }
        />
      </Screen>
    );
  }

  // The list did not load.
  if (!list.data) {
    const problem = describeGroceryError(list.error);
    let footer = <Button title="Try again" onPress={() => void list.refetch()} loading={list.isFetching} testID="grocery-retry" />;
    if (problem.fix === 'approve') footer = planButton;
    else if (problem.fix === 'rebuild') footer = <Button title="Build a new plan" onPress={() => build.mutate()} loading={build.isPending} testID="grocery-build" />;
    else if (problem.fix === 'reload') footer = <Button title="Reload" onPress={() => void reload()} loading={current.isFetching || list.isFetching} testID="grocery-reload" />;
    return (
      <Screen edges={EDGES} footer={footer}>
        <TabTitle>{TITLE}</TabTitle>
        {build.error ? <PlanNotice problem={describePlanError(build.error, 'build')} /> : null}
        <CenterMessage icon={problem.offline ? <WifiOff {...ICON} /> : <CircleAlert {...ICON} />} title={problem.title} message={problem.message} />
      </Screen>
    );
  }

  const data = list.data;
  const toBuy = data.items.filter((line) => line.toBuyGrams > 0);
  const atHome = data.items.filter((line) => line.toBuyGrams <= 0);
  const busy = save.isPending;

  // The one main button: fill the Swiggy Instamart cart. Hidden when the feature is off or nothing is left to buy.
  const footer =
    instamart.data && toBuy.length > 0 ? (
      <Button title="Fill my Swiggy cart" onPress={() => router.push('/instamart')} disabled={busy} testID="grocery-instamart" />
    ) : undefined;

  return (
    <View style={styles.flex}>
      <Screen edges={EDGES} gap={14} footer={footer}>
        <TabTitle>{TITLE}</TabTitle>

        {list.error ? (
          <PlanNotice problem={{ ...describeGroceryError(list.error), title: "We couldn't refresh your list" }}>
            <Button title="Try again" variant="secondary" onPress={() => void list.refetch()} loading={list.isFetching} testID="grocery-refresh" />
          </PlanNotice>
        ) : null}

        <GrocerySummary list={data} budgetInr={profile.isError ? undefined : profile.data?.weeklyBudgetInr} days={plan.days.length} />

        {toBuy.length === 0 ? (
          <Animated.View entering={FadeIn.duration(200)} style={styles.done} testID="grocery-done">
            <CircleCheck size={28} color={colors.success} strokeWidth={2} />
            <View style={styles.doneText}>
              <Text style={styles.doneTitle}>Nothing left to buy</Text>
              <Text style={text.small}>You have everything for this plan at home.</Text>
            </View>
          </Animated.View>
        ) : (
          <Animated.View layout={LinearTransition.duration(220)} style={styles.section}>
            <View style={styles.sectionHead}>
              <Text style={styles.sectionTitle}>To buy</Text>
              <Text style={text.smallBold}>{toBuy.length === 1 ? '1 item' : `${toBuy.length} items`}</Text>
            </View>
            {toBuy.map((line) => (
              <GroceryRow key={line.foodId} line={line} onHave={() => openHave(line)} onShop={() => setShopLine(line)} disabled={busy} />
            ))}
          </Animated.View>
        )}

        {atHome.length > 0 ? (
          <Animated.View layout={LinearTransition.duration(220)} style={styles.section} testID="grocery-at-home">
            <Text style={styles.sectionTitle}>Already at home</Text>
            {atHome.map((line) => (
              <AtHomeRow key={line.foodId} line={line} onHave={() => openHave(line)} disabled={busy} />
            ))}
          </Animated.View>
        ) : null}

        <Text style={styles.disclaimer}>Nothing is ordered from this list. You always check and pay in your grocery app.</Text>
      </Screen>

      {toast ? <Toast message={toast} bottom={spacing.md} onHide={hideToast} /> : null}

      {haveLine ? (
        <PantrySheet
          line={haveLine}
          pending={save.isPending}
          error={save.error}
          draft={drafts[haveLine.foodId]}
          onDraft={(draft) => setDrafts((all) => ({ ...all, [haveLine.foodId]: draft }))}
          onSave={sendSave}
          onClose={closeHave}
        />
      ) : null}
      {shopLine ? <ShopSheet itemName={shopLine.itemName ?? shopLine.name} onClose={() => setShopLine(null)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  section: { gap: 10 },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  sectionTitle: { fontFamily: fontFamily.bold, fontSize: 17, color: colors.ink },
  done: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.primaryTint, borderRadius: radius.card, padding: spacing.md },
  doneText: { flex: 1, gap: 2 },
  doneTitle: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
  disclaimer: { fontFamily: fontFamily.regular, fontSize: fontSize.caption, color: colors.inkSoft, textAlign: 'center' },
});
