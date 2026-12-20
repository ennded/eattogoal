import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Check } from 'lucide-react-native';
import { colors, fontFamily, radius } from '../theme/tokens';

function tapFeedback() {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

interface ChoiceProps {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID?: string;
}

/** Square-ish option tile (gender, mockup 07): 72 px high, check mark above the label when selected. */
export function ChoiceTile({ label, selected, onPress, testID }: ChoiceProps) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={() => {
        tapFeedback();
        onPress();
      }}
      style={({ pressed }) => [styles.tile, selected ? styles.on : styles.off, pressed && styles.pressed]}
    >
      {selected ? <Check size={20} color={colors.primary} strokeWidth={2} /> : null}
      <Text style={[styles.tileText, selected ? styles.tileTextOn : styles.tileTextOff]}>{label}</Text>
    </Pressable>
  );
}

interface ChoiceRowProps extends ChoiceProps {
  description: string;
  icon: ReactNode;
}

/** Full-width option row (activity level, mockup 09): icon, title, description, check circle. */
export function ChoiceRow({ label, description, icon, selected, onPress, testID }: ChoiceRowProps) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={description}
      accessibilityState={{ selected }}
      onPress={() => {
        tapFeedback();
        onPress();
      }}
      style={({ pressed }) => [styles.row, selected ? styles.rowOn : styles.rowOff, pressed && styles.pressed]}
    >
      <View>{icon}</View>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{label}</Text>
        <Text style={[styles.rowDesc, { color: selected ? colors.ink : colors.inkSoft }]}>{description}</Text>
      </View>
      {selected ? (
        <View style={styles.check}>
          <Check size={15} color={colors.white} strokeWidth={3} />
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.85 },
  tile: {
    flex: 1,
    height: 72,
    borderRadius: radius.card,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 6,
  },
  on: { backgroundColor: colors.primaryTint, borderWidth: 2, borderColor: colors.primary },
  off: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
  tileText: { fontSize: 15, textAlign: 'center' },
  tileTextOn: { fontFamily: fontFamily.bold, color: colors.primary },
  tileTextOff: { fontFamily: fontFamily.semibold, color: colors.ink },
  row: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: radius.card },
  rowOn: { backgroundColor: colors.primaryTint, borderWidth: 2, borderColor: colors.primary, paddingHorizontal: 13, paddingVertical: 9 },
  rowOff: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 14, paddingVertical: 10 },
  rowText: { flex: 1 },
  rowTitle: { fontFamily: fontFamily.bold, fontSize: 15, color: colors.ink },
  rowDesc: { fontFamily: fontFamily.regular, fontSize: 13 },
  check: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
