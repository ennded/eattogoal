import { Pressable, StyleSheet, Text } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Check } from 'lucide-react-native';
import { colors, fontFamily, radius } from '../theme/tokens';

interface ChipProps {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID?: string;
}

/** Pill chip (mockup 10): 36 px high, green with a check when selected. The tap area is 44 px high. */
export function Chip({ label, selected, onPress, testID }: ChipProps) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      hitSlop={{ top: 4, bottom: 4 }}
      onPress={() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
        onPress();
      }}
      style={[styles.chip, selected ? styles.on : styles.off]}
    >
      {selected ? <Check size={16} color={colors.white} strokeWidth={2.5} /> : null}
      <Text style={[styles.text, { color: selected ? colors.white : colors.ink }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  on: { backgroundColor: colors.primary },
  off: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
  text: { fontFamily: fontFamily.semibold, fontSize: 14 },
});
