import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ArrowLeft } from 'lucide-react-native';
import { colors, sizes, text } from '../theme/tokens';

interface FlowHeaderProps {
  /** Centre text, for example "Step 1 of 3". */
  title?: string;
  /** When missing, an empty spacer keeps the title centred (first screen of a flow). */
  onBack?: () => void;
}

/** Back button (44 px round) on the left, optional centre title, spacer on the right. */
export function FlowHeader({ title, onBack }: FlowHeaderProps) {
  return (
    <View style={styles.row}>
      {onBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={onBack}
          hitSlop={8}
          style={({ pressed }) => [styles.back, pressed && styles.pressed]}
        >
          <ArrowLeft size={22} color={colors.ink} strokeWidth={2} />
        </Pressable>
      ) : (
        <View style={styles.spacer} />
      )}
      <Text style={text.smallBold}>{title ?? ''}</Text>
      <View style={styles.spacer} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  back: {
    width: sizes.touch,
    height: sizes.touch,
    borderRadius: sizes.touch / 2,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { backgroundColor: colors.primaryTint },
  spacer: { width: sizes.touch },
});
