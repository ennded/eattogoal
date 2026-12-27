import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import type { PlanMealResponse } from '@eat2goal/shared';
import { formatNumber } from '../../lib/format';
import { colors, fontFamily, fontSize, radius, sizes, spacing } from '../../theme/tokens';
import { PressableScale } from '../PressableScale';
import { AllergyNote } from './AllergyNote';

interface UnfitSideProps {
  side: PlanMealResponse;
  onRemove: () => void;
  removing: boolean;
  disabled: boolean;
  testID: string;
}

/** A side, such as curd, that is not right for this user: the red warning with a Remove button next to it. */
export function UnfitSide({ side, onRemove, removing, disabled, testID }: UnfitSideProps) {
  return (
    <View style={styles.row}>
      <View style={styles.body}>
        <Text style={styles.side}>{`+ ${side.homeMeasure}: ${formatNumber(side.kcal)} kcal, ${formatNumber(side.protein)} g protein`}</Text>
        <AllergyNote allergyAlert={side.allergyAlert} dietAlert={side.dietAlert} action="remove" />
      </View>
      <PressableScale
        onPress={onRemove}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={`Remove ${side.name}`}
        accessibilityState={{ disabled, busy: removing }}
        style={[styles.button, disabled && !removing && styles.disabled]}
        testID={testID}
      >
        {removing ? <ActivityIndicator color={colors.danger} /> : <Text style={styles.label}>Remove</Text>}
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderTopWidth: 1, borderTopColor: colors.track, paddingTop: spacing.xs },
  body: { flex: 1 },
  side: { fontFamily: fontFamily.medium, fontSize: fontSize.small, color: colors.inkSoft },
  button: {
    minHeight: sizes.touch,
    minWidth: 84,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontFamily: fontFamily.bold, fontSize: fontSize.small, color: colors.danger },
  disabled: { opacity: 0.45 },
});
