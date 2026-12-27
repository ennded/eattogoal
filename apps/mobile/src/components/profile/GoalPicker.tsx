import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Clock, Dumbbell, Egg, IndianRupee, Info, Salad, TrendingDown, TrendingUp, UtensilsCrossed } from 'lucide-react-native';
import type { AddOnCard, MainGoalCard } from '@eat2goal/shared';
import { isBlockedByOpposite, isMainGoal, type AnyGoalCard, type GoalPicks } from '../../lib/goalRules';
import { colors, goalTints, radius, spacing, text } from '../../theme/tokens';
import { GoalCard } from '../GoalCard';

const ICON_SIZE = 22;

interface CardInfo {
  id: AnyGoalCard;
  label: string;
  description: string;
  icon: (color: string) => ReactNode;
}

const CARDS: CardInfo[] = [
  { id: 'lose', label: 'Lose weight', description: 'Slow, steady fat loss', icon: (c) => <TrendingDown size={ICON_SIZE} color={c} strokeWidth={2} /> },
  { id: 'gain', label: 'Gain weight', description: 'Healthy weight gain', icon: (c) => <TrendingUp size={ICON_SIZE} color={c} strokeWidth={2} /> },
  { id: 'build_muscle', label: 'Build muscle', description: 'More strength from food', icon: (c) => <Dumbbell size={ICON_SIZE} color={c} strokeWidth={2} /> },
  { id: 'eat_healthy', label: 'Eat healthy', description: 'Balanced everyday meals', icon: (c) => <Salad size={ICON_SIZE} color={c} strokeWidth={2} /> },
  { id: 'more_protein', label: 'More protein', description: 'Hit your protein daily', icon: (c) => <Egg size={ICON_SIZE} color={c} strokeWidth={2} /> },
  { id: 'budget', label: 'Eat on a budget', description: 'Good food, less spend', icon: (c) => <IndianRupee size={ICON_SIZE} color={c} strokeWidth={2} /> },
  { id: 'quick_meals', label: 'Quick meals', description: 'Ready in 20 minutes', icon: (c) => <Clock size={ICON_SIZE} color={c} strokeWidth={2} /> },
  { id: 'home_style', label: 'Home-style food', description: 'Like ghar ka khana', icon: (c) => <UtensilsCrossed size={ICON_SIZE} color={c} strokeWidth={2} /> },
];

export const GOAL_LABELS: Record<string, string> = Object.fromEntries(CARDS.map((c) => [c.id, c.label]));

// Shown locked: version 1 does not support these conditions (CLAUDE.md out-of-scope rule).
const COMING_SOON = ['Diabetes-friendly', 'Cholesterol care', 'PCOS care'];

function pairs<T>(items: T[]): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  return rows;
}

/** The goal cards. The same on the first screen and in Profile. */
export function GoalPicker({ picks, onToggle }: { picks: GoalPicks; onToggle: (id: AnyGoalCard) => void }) {
  const { mainGoal, addOns } = picks;
  const oppositeActive = (mainGoal === 'lose' || mainGoal === 'gain') && CARDS.some((c) => isBlockedByOpposite(c.id, picks));
  const blockedBy = mainGoal ? GOAL_LABELS[mainGoal] : '';
  return (
    <>
      <View style={styles.grid}>
        {pairs(CARDS).map((row) => (
          <View key={row[0]!.id} style={styles.row}>
            {row.map((card) => {
              const selected = isMainGoal(card.id) ? mainGoal === card.id : addOns.includes(card.id as AddOnCard);
              const blocked = isBlockedByOpposite(card.id, picks);
              const tint = goalTints[card.id];
              return (
                <GoalCard
                  key={card.id}
                  testID={`goal-${card.id}`}
                  label={card.label}
                  description={blocked ? `Not with ${blockedBy}` : card.description}
                  tint={tint}
                  icon={card.icon(tint.ink)}
                  state={blocked ? 'disabled' : selected ? 'selected' : 'idle'}
                  isMain={selected && mainGoal === (card.id as MainGoalCard)}
                  onPress={() => onToggle(card.id)}
                />
              );
            })}
          </View>
        ))}
      </View>

      {oppositeActive ? (
        <View style={styles.info} testID="opposite-info">
          <Info size={20} color={colors.primary} strokeWidth={2} />
          <Text style={styles.infoText}>
            Lose weight and Gain weight pull in opposite directions, so you can pick only one. Tap {blockedBy} again to
            change.
          </Text>
        </View>
      ) : (
        <View style={styles.lockedRow}>
          {COMING_SOON.map((label) => (
            <GoalCard
              key={label}
              testID={`locked-${label}`}
              label={label}
              description="Coming soon"
              tint={goalTints.locked}
              icon={null}
              state="locked"
            />
          ))}
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  grid: { gap: 10 },
  row: { flexDirection: 'row', gap: 10 },
  lockedRow: { flexDirection: 'row', gap: spacing.xs },
  info: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.card,
    paddingVertical: spacing.sm,
    paddingHorizontal: 14,
  },
  infoText: { flex: 1, fontFamily: text.body.fontFamily, fontSize: 13, lineHeight: 19, color: colors.ink },
});
