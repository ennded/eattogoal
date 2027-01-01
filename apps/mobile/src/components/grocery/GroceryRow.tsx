import { StyleSheet, Text, View } from 'react-native';
import { CircleCheck, House, Search } from 'lucide-react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import type { GroceryLineResponse } from '@eat2goal/shared';
import { formatRs } from '../../lib/budgetRules';
import { formatGrams, lastsBeyondWeek, packsText } from '../../lib/groceryService';
import { colors, fontFamily, fontSize, radius, sizes, spacing, text } from '../../theme/tokens';
import { PressableScale } from '../PressableScale';

interface GroceryRowProps {
  line: GroceryLineResponse;
  onHave: () => void;
  onShop: () => void;
  disabled: boolean;
  /** Over budget: one of the items that add the most to the total. */
  topCost?: boolean;
}

/** The cost of a line: "Rs 180", or "No price yet". */
function Cost({ line }: { line: GroceryLineResponse }) {
  if (line.costInr === null) return <Text style={styles.noPrice}>No price yet</Text>;
  return <Text style={styles.cost}>{formatRs(Math.round(line.costInr))}</Text>;
}

function SmallButton({ title, Icon, onPress, disabled, testID }: { title: string; Icon: typeof Search; onPress: () => void; disabled: boolean; testID: string }) {
  return (
    <PressableScale onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={title} style={styles.smallButton} testID={testID}>
      <Icon size={18} color={colors.primary} strokeWidth={2} />
      <Text style={styles.smallButtonText}>{title}</Text>
    </PressableScale>
  );
}

/** One food to buy: amount, packs, cost, and the "I have this" and "Find in shop" buttons. */
export function GroceryRow({ line, onHave, onShop, disabled, topCost = false }: GroceryRowProps) {
  const packs = packsText(line);
  return (
    <Animated.View layout={LinearTransition.duration(220)} entering={FadeIn.duration(200)} exiting={FadeOut.duration(160)} style={styles.card} testID={`grocery-row-${line.foodId}`}>
      <View style={styles.top}>
        <View style={styles.body}>
          <Text style={styles.name}>{line.name}</Text>
          <Text style={text.small}>{`Need ${formatGrams(line.neededGrams)}${line.pantryGrams > 0 ? `, ${formatGrams(line.pantryGrams)} at home` : ''}`}</Text>
          <Text style={styles.packs}>{packs ? `Buy ${packs}` : `Buy about ${formatGrams(line.toBuyGrams)}`}</Text>
          {topCost ? (
            <View style={[styles.estimate, styles.topCost]} testID="top-cost">
              <Text style={styles.estimateText}>Adds most cost</Text>
            </View>
          ) : null}
          {topCost && lastsBeyondWeek(line) ? (
            <Text style={text.small} testID="big-pack">
              This pack will last beyond this week
            </Text>
          ) : null}
        </View>
        <View style={styles.right}>
          <Cost line={line} />
          {line.isEstimate ? (
            <View style={styles.estimate} testID="estimate-label">
              <Text style={styles.estimateText}>Estimate</Text>
            </View>
          ) : line.isOldPrice ? (
            <View style={styles.estimate} testID="old-price-label">
              <Text style={styles.estimateText}>Old price</Text>
            </View>
          ) : null}
        </View>
      </View>
      <View style={styles.actions}>
        <SmallButton title="I have this" Icon={House} onPress={onHave} disabled={disabled} testID={`have-${line.foodId}`} />
        <SmallButton title="Find in shop" Icon={Search} onPress={onShop} disabled={disabled} testID={`find-${line.foodId}`} />
      </View>
    </Animated.View>
  );
}

/** A food fully covered at home. Tap to change the amount. */
export function AtHomeRow({ line, onHave, disabled }: Omit<GroceryRowProps, 'onShop' | 'topCost'>) {
  return (
    <Animated.View layout={LinearTransition.duration(220)} entering={FadeIn.duration(200)} exiting={FadeOut.duration(160)} testID={`home-row-${line.foodId}`}>
      <PressableScale
        onPress={onHave}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={`${line.name}, ${formatGrams(line.pantryGrams)} at home. Change amount`}
        style={styles.homeRow}
        testID={`have-${line.foodId}`}
      >
        <CircleCheck size={22} color={colors.success} strokeWidth={2} />
        <View style={styles.body}>
          <Text style={styles.homeName}>{line.name}</Text>
          <Text style={text.small}>{`${formatGrams(line.pantryGrams)} at home, need ${formatGrams(line.neededGrams)}`}</Text>
        </View>
        <Text style={styles.change}>Change</Text>
      </PressableScale>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, padding: 14, gap: spacing.sm },
  top: { flexDirection: 'row', gap: spacing.sm },
  body: { flex: 1, gap: 2 },
  name: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
  packs: { fontFamily: fontFamily.semibold, fontSize: fontSize.small, color: colors.ink },
  right: { alignItems: 'flex-end', gap: spacing.xxs },
  cost: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
  noPrice: { fontFamily: fontFamily.semibold, fontSize: fontSize.small, color: colors.inkSoft },
  estimate: { backgroundColor: colors.accentTint, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  topCost: { alignSelf: 'flex-start', marginTop: spacing.xxs },
  estimateText: { fontFamily: fontFamily.bold, fontSize: fontSize.caption, color: colors.accentText },
  actions: { flexDirection: 'row', gap: spacing.xs },
  smallButton: {
    flex: 1,
    minHeight: sizes.touchLarge,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
  },
  smallButtonText: { fontFamily: fontFamily.bold, fontSize: fontSize.label, color: colors.ink },
  homeRow: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.card,
    backgroundColor: colors.primaryTint,
  },
  homeName: { fontFamily: fontFamily.semibold, fontSize: fontSize.body, color: colors.ink },
  change: { fontFamily: fontFamily.bold, fontSize: fontSize.label, color: colors.primary },
});
