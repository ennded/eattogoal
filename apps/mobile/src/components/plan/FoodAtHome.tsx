import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { Check, Minus, Pencil, Plus } from 'lucide-react-native';
import type { PantryEstimateResponse, PantryStaple } from '@eat2goal/shared';
import { ApiError } from '../../lib/api';
import { confirmPantry, describeSaveError, fetchEstimate, formatGrams, setPantryAmounts } from '../../lib/groceryService';
import { describePlanError, shouldRetry } from '../../lib/planService';
import { MIN_STAPLE_GRAMS, changedAmounts, checkRows, fetchStaples, fewerGrams, moreGrams, savedAmounts, type CheckRow, type StapleAmounts } from '../../lib/staples';
import { useAuthStore } from '../../stores/authStore';
import { colors, fontFamily, fontSize, radius, sizes, spacing, text } from '../../theme/tokens';
import { BackHeader } from '../BackHeader';
import { BlockSkeleton } from '../BlockSkeleton';
import { Button } from '../Button';
import { PressableScale } from '../PressableScale';
import { Screen } from '../Screen';
import { PantrySheet } from '../grocery/PantrySheet';
import { PlanNotice } from './PlanNotice';

interface FoodAtHomeProps {
  /** Before the first plan: "Skip" is offered, and both ways go on to the plan. */
  firstPlan?: boolean;
  /** Called after saving. Before the first plan also when there was nothing to save. */
  onDone: () => void;
  /** Before the first plan, and while an estimate waits for a check. Nothing is saved. `unchecked`: the grocery list may be wrong. */
  onSkip?: (unchecked: boolean) => void;
  onBack: () => void;
}

/** The food at home. When meals were eaten since the last check, it asks if the estimate is right. */
export function FoodAtHome(props: FoodAtHomeProps) {
  const userId = useAuthStore((s) => s.user?.id);
  // Loaded once for each visit: a newer estimate must not change the amounts while the user checks them.
  const estimate = useQuery({ queryKey: ['home-estimate', userId], queryFn: fetchEstimate, retry: shouldRetry, gcTime: 0, staleTime: Infinity });
  const { onBack, onSkip } = props;
  if (estimate.data?.due) return <CheckHome key={estimate.data.asOf} {...props} estimate={estimate.data} onReload={() => void estimate.refetch()} />;
  if (estimate.data) return <StaplesHome {...props} />;
  return (
    <Screen
      header={<BackHeader title="Food at home" onBack={onBack} />}
      gap={12}
      paddingTop={spacing.xs}
      footer={
        estimate.isError ? (
          <>
            <Button title="Try again" onPress={() => void estimate.refetch()} loading={estimate.isFetching} testID="home-retry" />
            {onSkip ? <Button title="Skip" variant="secondary" onPress={() => onSkip(true)} testID="home-skip" /> : null}
          </>
        ) : undefined
      }
    >
      {estimate.isError ? (
        <PlanNotice problem={{ ...describePlanError(estimate.error, 'load'), title: "We couldn't load this list" }} />
      ) : (
        <BlockSkeleton blocks={Array.from({ length: 6 }, () => sizes.field)} label="Loading" testID="home-loading" />
      )}
    </Screen>
  );
}

const tick = () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);

/** "Is this still right?": filled with the estimate. Saved only when the user confirms it. */
function CheckHome({ firstPlan = false, onDone, onSkip, onBack, estimate, onReload }: FoodAtHomeProps & { estimate: PantryEstimateResponse; onReload: () => void }) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id);
  // The usual foods, to add one the estimate does not have. Without them the estimate can still be checked.
  const staples = useQuery({ queryKey: ['staples', userId], queryFn: fetchStaples, retry: shouldRetry, gcTime: 0 });
  const { home, others, fridge } = checkRows(estimate, staples.data?.items ?? []);
  const [amounts, setAmounts] = useState<StapleAmounts>(() => Object.fromEntries(estimate.items.map((i) => [i.foodId, i.grams])));
  /** Foods with an amount the user typed: not a guess any more. */
  const [typed, setTyped] = useState<ReadonlySet<string>>(new Set());
  const [typing, setTyping] = useState<CheckRow | null>(null);
  const lock = useRef(false);
  const save = useMutation({
    mutationFn: () => confirmPantry(estimate.asOf, Object.entries(amounts).filter(([, grams]) => grams > 0).map(([foodId, grams]) => ({ foodId, grams }))),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['grocery', userId] });
      onDone();
    },
    onSettled: () => {
      lock.current = false;
    },
  });
  const changedElsewhere = save.error instanceof ApiError && save.error.code === 'PANTRY_CHANGED';
  const set = (foodId: string, grams: number) => {
    tick();
    save.reset();
    setAmounts((now) => ({ ...now, [foodId]: grams }));
  };
  const submit = () => {
    if (lock.current) return;
    lock.current = true;
    save.mutate();
  };
  const rowsOf = (rows: CheckRow[]) =>
    rows.map((row) => (
      <CheckFoodRow
        key={row.foodId}
        row={row}
        grams={amounts[row.foodId] ?? 0}
        about={row.guess && !typed.has(row.foodId)}
        disabled={save.isPending}
        onChange={(grams) => set(row.foodId, grams)}
        onType={() => setTyping(row)}
      />
    ));

  return (
    <View style={styles.flex}>
      <Screen
        header={<BackHeader title="Food at home" onBack={() => !save.isPending && onBack()} />}
        gap={12}
        paddingTop={spacing.xs}
        footer={
          <>
            {changedElsewhere ? (
              <Button title="Load again" onPress={onReload} testID="home-reload" />
            ) : (
              <Button title={firstPlan ? 'Save and build my week' : 'Save'} onPress={submit} loading={save.isPending} testID="home-save" />
            )}
            {onSkip ? <Button title="Skip" variant="secondary" onPress={() => onSkip(true)} disabled={save.isPending} testID="home-skip" /> : null}
          </>
        }
      >
        <Text style={styles.title} accessibilityRole="header">
          Is this still right?
        </Text>
        <Text style={text.body}>This should be left at home. Change an amount, or tap a food to remove it.</Text>
        {estimate.items.some((i) => i.bought) || fridge.length > 0 ? (
          <Text style={text.small} testID="home-guess">
            {'"About" is our guess from your grocery list. We do not know what you really bought.'}
          </Text>
        ) : null}
        {save.error ? <PlanNotice problem={describeSaveError(save.error)} /> : null}
        {home.length > 0 ? rowsOf(home) : <Text style={text.small}>We think nothing is left from your last list.</Text>}
        {fridge.length > 0 ? (
          <>
            <Text style={styles.section} accessibilityRole="header">
              Still in your fridge?
            </Text>
            <Text style={text.small}>Tap only what you still have and what is still good.</Text>
            {rowsOf(fridge)}
          </>
        ) : null}
        {estimate.notCounted.length > 0 ? (
          <Text style={text.small} testID="home-not-counted">{`Not counted, because it spoils: ${estimate.notCounted.join(', ')}.`}</Text>
        ) : null}
        {others.length > 0 ? (
          <>
            <Text style={styles.section} accessibilityRole="header">
              Anything else at home?
            </Text>
            {rowsOf(others)}
          </>
        ) : null}
      </Screen>
      {typing ? (
        <PantrySheet
          line={{ name: typing.label, pantryGrams: amounts[typing.foodId] ?? 0 }}
          pending={false}
          error={null}
          onSave={(grams) => {
            set(typing.foodId, grams);
            setTyped((now) => new Set([...now, typing.foodId]));
            setTyping(null);
          }}
          onClose={() => setTyping(null)}
        />
      ) : null}
    </View>
  );
}

interface CheckFoodRowProps {
  row: CheckRow;
  grams: number;
  /** The amount is our guess. */
  about: boolean;
  disabled: boolean;
  onChange: (grams: number) => void;
  onType: () => void;
}

/** One food: a tap marks or removes it, the pencil opens the amount. */
function CheckFoodRow({ row: { label, tapGrams }, grams, about, disabled, onChange, onType }: CheckFoodRowProps) {
  const on = grams > 0;
  const words = on ? `${label} ${about ? 'about ' : ''}${formatGrams(grams)}` : label;
  return (
    <View style={[styles.row, on && styles.rowOn]} testID={`staple-row-${label}`}>
      <PressableScale
        onPress={() => onChange(on ? 0 : tapGrams)}
        disabled={disabled}
        accessibilityRole="checkbox"
        accessibilityLabel={words}
        accessibilityState={{ checked: on, disabled }}
        style={styles.food}
        testID={`staple-${label}`}
      >
        <View style={[styles.box, on && styles.boxOn]}>{on ? <Check size={16} color={colors.white} strokeWidth={3} /> : null}</View>
        <Text style={styles.name}>{words}</Text>
      </PressableScale>
      {on ? (
        <PressableScale onPress={onType} disabled={disabled} accessibilityRole="button" accessibilityLabel={`Change amount of ${label}`} style={styles.step} testID={`staple-${label}-edit`}>
          <Pencil size={18} color={colors.ink} strokeWidth={2.5} />
        </PressableScale>
      ) : null}
    </View>
  );
}

/** "What do you have at home?": one tap marks a food with one shop pack, and the amount can be changed right there. */
function StaplesHome({ firstPlan = false, onDone, onSkip, onBack }: FoodAtHomeProps) {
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
    tick();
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
          {firstPlan && onSkip ? <Button title="Skip" variant="secondary" onPress={() => onSkip(false)} disabled={save.isPending} testID="home-skip" /> : null}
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
  flex: { flex: 1 },
  section: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink, marginTop: spacing.xs },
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
