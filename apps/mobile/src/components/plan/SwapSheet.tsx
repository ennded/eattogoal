import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import type { MealType, PlanMealResponse } from '@eat2goal/shared';
import { formatNumber } from '../../lib/format';
import type { PlanProblem, SwapErrorKind } from '../../lib/planService';
import { colors, fontFamily, fontSize, radius, sizes, spacing, text } from '../../theme/tokens';
import { Button } from '../Button';
import { PressableScale } from '../PressableScale';
import { AllergyNote } from './AllergyNote';
import { PlanNotice } from './PlanNotice';
import { SLOTS } from './MealCard';

interface SwapSheetProps {
  slot: MealType;
  meal: PlanMealResponse;
  pending: boolean;
  /** The last error, shown in the sheet. Null before the first try. */
  problem: PlanProblem | null;
  errorKind: SwapErrorKind | null;
  onSwap: () => void;
  onRetry: () => void;
  onClose: () => void;
}

/** Swap meal (mockup 17): the current meal and one button. The server picks the new dish. Mounted only while open. */
export function SwapSheet({ slot, meal, pending, problem, errorKind, onSwap, onRetry, onClose }: SwapSheetProps) {
  const insets = useSafeAreaInsets();
  const { label, Icon, tint } = SLOTS[slot];
  const lower = label.toLowerCase();

  // One main button: Close when the answer would be the same, Try again after a failure, else Swap.
  let button = <Button title="Swap this meal" onPress={onSwap} loading={pending} testID="swap-confirm" />;
  if (errorKind === 'final') button = <Button title="Close" onPress={onClose} testID="swap-close" />;
  else if (errorKind === 'retry') button = <Button title="Try again" onPress={onRetry} loading={pending} testID="swap-retry" />;

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" testID="swap-backdrop" />
        <Animated.View
          entering={SlideInDown.duration(260)}
          style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.xs }]}
          accessibilityViewIsModal
          testID="swap-sheet"
        >
          <View style={styles.handle} />
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={styles.title} accessibilityRole="header">{`Swap ${lower}`}</Text>
              <Text style={text.small}>{`Now: ${meal.name}, ${meal.homeMeasure}`}</Text>
            </View>
            <PressableScale onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={styles.close} testID="swap-x">
              <X size={20} color={colors.ink} strokeWidth={2} />
            </PressableScale>
          </View>

          <View style={styles.meal}>
            <View style={[styles.tile, { backgroundColor: tint.bg }]}>
              <Icon size={24} color={tint.ink} strokeWidth={2} />
            </View>
            <View style={styles.mealBody}>
              <Text style={styles.mealName}>{meal.name}</Text>
              <Text style={text.small}>{meal.homeMeasure}</Text>
              <AllergyNote leaveOut={meal.leaveOut} allergyAlert={meal.allergyAlert} dietAlert={meal.dietAlert} testID="swap-allergy" />
              <Text style={styles.numbers}>
                {`${formatNumber(meal.kcal)} kcal  `}
                <Text style={styles.protein}>{`${formatNumber(meal.protein)} g protein`}</Text>
              </Text>
            </View>
          </View>

          {problem ? (
            <PlanNotice problem={problem} />
          ) : (
            <Text style={text.small}>
              {`We'll pick another ${lower} that fits your targets, budget and food habits. Your day totals update right away.`}
            </Text>
          )}

          {button}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(20,32,26,0.45)' },
  sheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 10,
    paddingHorizontal: sizes.screenPadding,
    gap: spacing.md,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 4, backgroundColor: colors.line },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  headerText: { flex: 1, gap: 2 },
  title: { fontFamily: fontFamily.bold, fontSize: 20, color: colors.ink },
  close: {
    width: sizes.touchLarge,
    height: sizes.touchLarge,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  meal: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.card,
    backgroundColor: colors.page,
  },
  tile: { width: 56, height: 56, borderRadius: radius.input, alignItems: 'center', justifyContent: 'center' },
  mealBody: { flex: 1, gap: 2 },
  mealName: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
  numbers: { fontFamily: fontFamily.semibold, fontSize: fontSize.small, color: colors.ink },
  protein: { color: colors.proteinText },
});
