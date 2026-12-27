import { useState } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useRouter } from 'expo-router';
import { CircleAlert } from 'lucide-react-native';
import { formatNumber } from '../../lib/format';
import { dateLabel } from '../../lib/planDates';
import type { UnfitDish } from '../../lib/planService';
import type { Profile } from '../../lib/profileService';
import type { SavedChange } from '../../lib/saveProfile';
import { colors, fontFamily, fontSize, radius, spacing, text } from '../../theme/tokens';
import { Button } from '../Button';
import { Sheet } from '../grocery/Sheet';
import { PlanNotice } from '../plan/PlanNotice';
import { RemakeSheet } from '../plan/RemakeSheet';
import { LowWeightCard } from './LowWeightCard';

const MAX_DISHES = 6;

/** Is there something to tell? A new name, for example, needs no sheet. */
export const needsSheet = (saved: SavedChange, checksDishes: boolean) =>
  saved.calories !== null || saved.offerPlan || saved.unfit.length > 0 || Boolean(saved.profile.weightLossPaused) || (checksDishes && saved.plan === undefined);

function UnfitCard({ dishes }: { dishes: UnfitDish[] }) {
  const allergy = dishes.some((d) => d.allergy);
  // The unsafe ones first: they must never be hidden behind "and 3 more".
  const sorted = [...dishes].sort((a, b) => Number(b.allergy) - Number(a.allergy));
  const shown = sorted.slice(0, Math.max(MAX_DISHES, dishes.filter((d) => d.allergy).length));
  return (
    <View style={styles.unfit} testID="unfit-dishes">
      <View style={styles.row} accessibilityRole="alert">
        <CircleAlert size={22} color={colors.danger} strokeWidth={2} />
        <View style={styles.body}>
          <Text style={styles.cardTitle}>{allergy ? 'Your plan has dishes that are not safe for you' : 'Some dishes in your plan do not fit your diet'}</Text>
          <Text style={[text.small, { color: colors.ink }]}>
            {allergy ? 'Please do not eat the ones marked "allergy". Make a new plan, or swap them on the Plan tab.' : 'Make a new plan, or swap them on the Plan tab.'}
          </Text>
          {shown.map((dish) => (
            <Text key={`${dish.date}:${dish.name}`} style={styles.dish}>
              {`${dateLabel(dish.date)}: ${dish.name}${dish.allergy ? ' (allergy)' : ''}`}
            </Text>
          ))}
          {dishes.length > shown.length ? <Text style={text.small}>{`and ${dishes.length - shown.length} more`}</Text> : null}
        </View>
      </View>
    </View>
  );
}

interface SavedSheetProps {
  saved: SavedChange;
  /** Allergies or diet were edited: say so when the plan could not be checked. */
  checksDishes?: boolean;
  onCheckPlan: () => void;
  checking: boolean;
  /** The goal was changed to "Eat healthy" from the low-weight note. */
  onSwitched: (profile: Profile) => void;
  onClose: () => void;
}

/** After a save: the old and new calories, dishes that do not fit any more, and the offer of a new plan. */
export function SavedSheet({ saved, checksDishes = false, onCheckPlan, checking, onSwitched, onClose }: SavedSheetProps) {
  const router = useRouter();
  const { height } = useWindowDimensions();
  const [remake, setRemake] = useState(false);
  const { calories, plan, unfit, offerPlan, profile } = saved;

  if (remake && plan) {
    return <RemakeSheet current={plan} forAnswers onDone={() => router.navigate('/plan')} onClose={onClose} />;
  }
  const unchecked = checksDishes && plan === undefined;
  return (
    <Sheet title="Saved" onClose={onClose} testID="saved-sheet">
      <ScrollView style={{ maxHeight: height * 0.55, flexGrow: 0 }} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {calories ? (
          <View
            style={styles.calories}
            accessible
            accessibilityLabel={`Daily calories: before ${formatNumber(calories.before)}, now ${formatNumber(calories.after)}`}
            testID="calorie-change"
          >
            <Text style={text.label}>Daily calories</Text>
            <View style={styles.numbers}>
              <Text style={styles.before}>{formatNumber(calories.before)}</Text>
              <Text style={styles.before}>→</Text>
              <Text style={styles.after}>{`${formatNumber(calories.after)} kcal`}</Text>
            </View>
          </View>
        ) : null}
        {unfit.length > 0 ? <UnfitCard dishes={unfit} /> : null}
        {unchecked ? (
          <PlanNotice
            problem={{ title: 'We could not check your plan', message: 'Your answers are saved. Some dishes may not be right for you now, so check your plan before you eat from it.', offline: true }}
          >
            <Button title="Check my plan" variant="secondary" onPress={onCheckPlan} loading={checking} testID="saved-check" />
          </PlanNotice>
        ) : null}
        {profile.weightLossPaused ? <LowWeightCard addOns={profile.addOns} onSwitched={onSwitched} onDoctor={() => router.replace('/low-weight')} /> : null}
        {offerPlan ? <Text style={text.body}>Your plan was made with your old answers. Would you like a new one?</Text> : null}
      </ScrollView>
      {offerPlan ? <Button title="Make a new plan" onPress={() => setRemake(true)} testID="saved-new-plan" /> : null}
      <Button title={offerPlan ? 'Not now' : 'Done'} variant={offerPlan || profile.weightLossPaused ? 'secondary' : 'primary'} onPress={onClose} testID="saved-close" />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  content: { gap: spacing.md },
  calories: { backgroundColor: colors.page, borderRadius: radius.card, padding: spacing.md, gap: spacing.xxs },
  numbers: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: spacing.xs },
  before: { fontFamily: fontFamily.semibold, fontSize: 18, color: colors.inkSoft },
  after: { fontFamily: fontFamily.extrabold, fontSize: 26, color: colors.ink },
  unfit: { backgroundColor: colors.dangerTint, borderRadius: radius.card, padding: 14 },
  row: { flexDirection: 'row', gap: spacing.sm },
  body: { flex: 1, gap: 4 },
  cardTitle: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
  dish: { fontFamily: fontFamily.semibold, fontSize: fontSize.small, lineHeight: 20, color: colors.ink },
});
