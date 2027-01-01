import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { CalendarDays, CircleAlert, CircleCheck, ShoppingBasket, WifiOff } from 'lucide-react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';
import type { CurrentPlanResponse, GroceryLineResponse } from '@eat2goal/shared';
import { Button } from '../../../src/components/Button';
import { CenterMessage } from '../../../src/components/CenterMessage';
import { Screen } from '../../../src/components/Screen';
import { TabTitle } from '../../../src/components/TabTitle';
import { Toast } from '../../../src/components/Toast';
import { AtHomeRow, GroceryRow } from '../../../src/components/grocery/GroceryRow';
import { GrocerySkeleton } from '../../../src/components/grocery/GrocerySkeleton';
import { ESTIMATE_NOTE, GrocerySummary } from '../../../src/components/grocery/GrocerySummary';
import { PriceNotes } from '../../../src/components/grocery/PriceNotes';
import { PantrySheet, type PantryDraft } from '../../../src/components/grocery/PantrySheet';
import { ShopSheet } from '../../../src/components/grocery/ShopSheet';
import { BudgetCard } from '../../../src/components/plan/BudgetCard';
import { BudgetSheet } from '../../../src/components/plan/BudgetSheet';
import { GroceryCompareCard } from '../../../src/components/plan/GroceryCompareCard';
import { MakingWeek } from '../../../src/components/plan/MakingWeek';
import { PlanNotice } from '../../../src/components/plan/PlanNotice';
import { RemakeSheet } from '../../../src/components/plan/RemakeSheet';
import { formatRs } from '../../../src/lib/budgetRules';
import {
  describeGroceryError,
  fetchGroceryList,
  formatGrams,
  listForText,
  overOnlyByPacks,
  setPantryAmount,
  topCostIds,
  unpricedText,
} from '../../../src/lib/groceryService';
import { deleteDraft, describePlanError, fetchCurrentPlan, redirectForPlanError, shouldRetry } from '../../../src/lib/planService';
import { fetchInstamartStatus } from '../../../src/lib/instamartService';
import { fetchProfile } from '../../../src/lib/profileService';
import { useBuildPlan } from '../../../src/lib/useBuildPlan';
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
  // The budget. If it does not load, the plain total is shown instead of the budget card.
  const profile = useQuery({ queryKey: ['profile', userId], queryFn: fetchProfile, enabled: Boolean(list.data), retry: shouldRetry });
  // Swiggy cart fill. null: off on the server (INSTAMART_ENABLED). If this fails, the button stays hidden.
  const instamart = useQuery({ queryKey: ['instamart', userId], queryFn: fetchInstamartStatus, enabled: Boolean(list.data), retry: shouldRetry });

  const goToPlan = () => router.navigate('/plan');
  // Loads the plan again, then its list: if the plan is the same one, its list would otherwise stay failed.
  const reload = async () => {
    await current.refetch();
    await queryClient.invalidateQueries({ queryKey: ['grocery', userId] });
  };
  const build = useBuildPlan(plan, {}, (next) => {
    queryClient.setQueryData(planKey, next);
    goToPlan();
  });

  // Budget and new plan: the same sheets as on the Plan tab. A new plan waits as a draft, this list stays.
  const [budgetOpen, setBudgetOpen] = useState(false);
  const [remake, setRemake] = useState<null | 'new' | 'cheaper'>(null);
  const discard = useMutation({
    mutationFn: deleteDraft,
    onSuccess: async () => {
      queryClient.setQueryData<CurrentPlanResponse | null>(planKey, (now) => (now ? { ...now, pendingDraft: undefined } : now));
      setToast('Your approved plan is kept');
      await queryClient.invalidateQueries({ queryKey: planKey });
    },
  });
  const askRemake = (kind: 'new' | 'cheaper') => {
    discard.reset();
    setRemake(kind);
  };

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

  if (build.isPending) {
    return (
      <Screen edges={EDGES}>
        <TabTitle>{TITLE}</TabTitle>
        <MakingWeek />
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
    else if (problem.fix === 'rebuild') footer = <Button title={build.isError ? 'Try again' : 'Build a new plan'} onPress={() => build.mutate()} testID="grocery-build" />;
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
  const busy = save.isPending || discard.isPending;
  const budget = profile.isError ? undefined : profile.data?.weeklyBudgetInr;
  const householdSize = profile.data?.householdSize;
  const draft = plan.pendingDraft;
  const foodCost = plan.summary.estimatedGroceryCostInr;
  const isOver = budget != null && budget > 0 && Math.round(data.totalCostInr) > budget;
  const topIds = isOver ? topCostIds(data.items) : [];
  const unpriced = unpricedText(data.unpricedCount);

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

        {budget != null && budget > 0 ? (
          <BudgetCard
            label="Estimated grocery total"
            costInr={data.totalCostInr}
            prices={data.prices}
            budgetInr={budget}
            disabled={busy}
            onChange={() => setBudgetOpen(true)}
            onCheaper={draft ? undefined : () => askRemake('cheaper')}
            note={
              overOnlyByPacks(data, foodCost, budget)
                ? `Your plan's food cost, about ${formatRs(Math.round(foodCost))}, is within budget. The grocery total is higher because shops sell full packs.`
                : "Shops sell full packs, so this can differ from your plan's food cost."
            }
          >
            <Text style={text.small}>{listForText(plan.days.length, data)}</Text>
            {unpriced ? (
              <Text style={text.small} testID="unpriced-note">
                {unpriced}
              </Text>
            ) : null}
            {data.prices ? <PriceNotes prices={data.prices} /> : data.hasEstimates ? <Text style={styles.estimateNote}>{ESTIMATE_NOTE}</Text> : null}
          </BudgetCard>
        ) : profile.isPending ? null : (
          // Only when there is no budget to show, so it never flashes before the budget card.
          <GrocerySummary list={data} days={plan.days.length} />
        )}

        {discard.error ? (
          <PlanNotice problem={{ ...describePlanError(discard.error, 'load'), title: "We couldn't remove the new plan" }} />
        ) : null}
        {draft ? (
          <GroceryCompareCard
            planId={plan.id}
            draftId={draft.id}
            intro="A new plan is waiting as a draft. This grocery list changes only when you approve it."
          >
            <Button title="Check new plan" variant="secondary" onPress={goToPlan} disabled={busy} testID="grocery-check-new" />
            <Button
              title="Keep my old plan"
              variant="secondary"
              onPress={() => discard.mutate(draft.id)}
              loading={discard.isPending}
              disabled={busy}
              testID="grocery-keep-old"
            />
          </GroceryCompareCard>
        ) : null}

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
            {topIds.length > 0 ? (
              <Text style={text.small} testID="top-cost-note">
                {topIds.length === 1
                  ? 'The marked item adds the most to your total. If you have some at home, tap "I have this".'
                  : 'The marked items add the most to your total. If you have some at home, tap "I have this".'}
              </Text>
            ) : null}
            {toBuy.map((line) => (
              <GroceryRow
                key={line.foodId}
                line={line}
                onHave={() => openHave(line)}
                onShop={() => setShopLine(line)}
                disabled={busy}
                topCost={topIds.includes(line.foodId)}
              />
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

      {budgetOpen && budget != null && householdSize != null ? (
        <BudgetSheet
          budgetInr={budget}
          householdSize={householdSize}
          treatMealsPerWeek={profile.data?.treatMealsPerWeek ?? 0}
          onSaved={(saved) => {
            queryClient.setQueryData(['profile', userId], saved);
            setBudgetOpen(false);
            setToast('Budget saved');
            askRemake('new');
          }}
          onClose={() => setBudgetOpen(false)}
        />
      ) : null}
      {remake ? (
        <RemakeSheet
          current={plan}
          cheaper={remake === 'cheaper'}
          onDone={() => {
            setRemake(null);
            setToast('New plan ready. Your list stays until you approve it.');
            successHaptic();
          }}
          onClose={() => setRemake(null)}
        />
      ) : null}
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
  estimateNote: { fontFamily: fontFamily.regular, fontSize: fontSize.caption, color: colors.inkSoft },
  disclaimer: { fontFamily: fontFamily.regular, fontSize: fontSize.caption, color: colors.inkSoft, textAlign: 'center' },
});
