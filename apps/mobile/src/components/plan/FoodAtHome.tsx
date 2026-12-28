import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { Check, Minus, Plus } from 'lucide-react-native';
import type { PantryStaple } from '@eat2goal/shared';
import { describeSaveError, formatGrams, setPantryAmounts } from '../../lib/groceryService';
import { describePlanError, shouldRetry } from '../../lib/planService';
import { MIN_STAPLE_GRAMS, changedAmounts, fetchStaples, fewerGrams, moreGrams, savedAmounts, type StapleAmounts } from '../../lib/staples';
import { useAuthStore } from '../../stores/authStore';
import { colors, fontFamily, fontSize, radius, sizes, spacing, text } from '../../theme/tokens';
import { BackHeader } from '../BackHeader';
import { BlockSkeleton } from '../BlockSkeleton';
import { Button } from '../Button';
import { PressableScale } from '../PressableScale';
import { Screen } from '../Screen';
import { PlanNotice } from './PlanNotice';

interface FoodAtHomeProps {
  /** Before the first plan: "Skip" is offered, and both ways go on to the plan. */
  firstPlan?: boolean;
  /** Called after saving. Before the first plan also when there was nothing to save. */
  onDone: () => void;
  /** Only before the first plan. */
  onSkip?: () => void;
  onBack: () => void;
}

/** "What do you have at home?": one tap marks a food with one shop pack, and the amount can be changed right there. */
export function FoodAtHome({ firstPlan = false, onDone, onSkip, onBack }: FoodAtHomeProps) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id);
  // Always fresh: the Grocery tab changes the same amounts.
  const staples = useQuery({ queryKey: ['staples', userId], queryFn: fetchStaples, retry: shouldRetry, gcTime: 0 });
  /** null: the user changed nothing yet, so the saved amounts are shown. */
  const [edited, setEdited] = useState<StapleAmounts | null>(null);
  const items = staples.data?.items ?? [];
  const amounts = edited ?? savedAmounts(items);
  const lock = useRef(false);
  const save = useMutation({
    mutationFn: () => setPantryAmounts(changedAmounts(items, amounts)),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['grocery', userId] });
      onDone();
    },
    onSettled: () => {
      lock.current = false;
    },
  });
  const set = (foodId: string, grams: number) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    save.reset();
    setEdited({ ...amounts, [foodId]: grams });
  };
  const submit = () => {
    if (lock.current) return;
    if (changedAmounts(items, amounts).length === 0) return firstPlan ? onDone() : onBack();
    lock.current = true;
    save.mutate();
  };

  const failed = !staples.data && staples.isError;
  return (
    <Screen
      header={<BackHeader title="Food at home" onBack={() => !save.isPending && onBack()} />}
      gap={12}
      paddingTop={spacing.xs}
      footer={
        <>
          {failed ? (
            <Button title="Try again" onPress={() => void staples.refetch()} loading={staples.isFetching} testID="home-retry" />
          ) : (
            <Button title={firstPlan ? 'Save and build my week' : 'Save'} onPress={submit} loading={save.isPending} disabled={!staples.data} testID="home-save" />
          )}
          {firstPlan && onSkip ? <Button title="Skip" variant="secondary" onPress={onSkip} disabled={save.isPending} testID="home-skip" /> : null}
        </>
      }
    >
      <Text style={styles.title} accessibilityRole="header">
        What do you have at home?
      </Text>
      <Text style={text.body}>Tap what you have. We take it off your grocery list. Change the amount if it is not right.</Text>
      {failed ? <PlanNotice problem={{ ...describePlanError(staples.error, 'load'), title: "We couldn't load this list" }} /> : null}
      {save.error ? <PlanNotice problem={describeSaveError(save.error)} /> : null}
      {staples.isPending ? <BlockSkeleton blocks={Array.from({ length: 6 }, () => sizes.field)} label="Loading" testID="home-loading" /> : null}
      {items.map((item) => (
        <StapleRow key={item.foodId} item={item} grams={amounts[item.foodId] ?? 0} disabled={save.isPending} onChange={(grams) => set(item.foodId, grams)} />
      ))}
    </Screen>
  );
}

function StapleRow({ item, grams, disabled, onChange }: { item: PantryStaple; grams: number; disabled: boolean; onChange: (grams: number) => void }) {
  const on = grams > 0;
  const { label, packGrams } = item;
  return (
    <View style={[styles.row, on && styles.rowOn]} testID={`staple-row-${label}`}>
      <PressableScale
        onPress={() => onChange(on ? 0 : packGrams)}
        disabled={disabled}
        accessibilityRole="checkbox"
        accessibilityLabel={on ? `${label} ${formatGrams(grams)}` : label}
        accessibilityState={{ checked: on, disabled }}
        style={styles.food}
        testID={`staple-${label}`}
      >
        <View style={[styles.box, on && styles.boxOn]}>{on ? <Check size={16} color={colors.white} strokeWidth={3} /> : null}</View>
        <Text style={styles.name}>{on ? `${label} ${formatGrams(grams)}` : label}</Text>
      </PressableScale>
      {on ? (
        <>
          <PressableScale
            onPress={() => onChange(fewerGrams(grams))}
            disabled={disabled || grams <= MIN_STAPLE_GRAMS}
            accessibilityRole="button"
            accessibilityLabel={`Less ${label}`}
            style={[styles.step, grams <= MIN_STAPLE_GRAMS && styles.stepOff]}
            testID={`staple-${label}-minus`}
          >
            <Minus size={18} color={colors.ink} strokeWidth={2.5} />
          </PressableScale>
          <PressableScale onPress={() => onChange(moreGrams(grams))} disabled={disabled} accessibilityRole="button" accessibilityLabel={`More ${label}`} style={styles.step} testID={`staple-${label}-plus`}>
            <Plus size={18} color={colors.ink} strokeWidth={2.5} />
          </PressableScale>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: fontFamily.extrabold, fontSize: fontSize.screenTitle, color: colors.ink },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: sizes.field, paddingHorizontal: spacing.sm, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.card },
  rowOn: { backgroundColor: colors.primaryTint, borderColor: colors.primary },
  food: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: sizes.field },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  name: { flexShrink: 1, fontFamily: fontFamily.semibold, fontSize: fontSize.body, color: colors.ink },
  step: { width: sizes.touch, height: sizes.touch, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  stepOff: { opacity: 0.45 },
});
