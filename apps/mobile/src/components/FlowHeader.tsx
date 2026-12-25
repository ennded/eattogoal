import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ArrowLeft } from 'lucide-react-native';
import { useAndroidBack } from '../lib/useAndroidBack';
import { colors, sizes, text } from '../theme/tokens';

interface FlowHeaderProps {
  /** Centre text, for example "Step 1 of 3". */
  title?: string;
  /** Also what Android back does. When missing, an empty spacer keeps the title centred (first screen of a flow). */
  onBack?: () => void;
  /** Optional progress bar under the row, 0 to 100 (mockup 02 shows 15). */
  progress?: number;
}

/** Back button (44 px round) on the left, optional centre title, spacer on the right. */
export function FlowHeader({ title, onBack, progress }: FlowHeaderProps) {
  useAndroidBack(onBack);
  return (
    <View style={styles.wrapper}>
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
      {progress !== undefined ? (
        <View style={styles.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: progress }}>
          <View style={[styles.fill, { width: `${Math.max(0, Math.min(100, progress))}%` }]} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // In development, Expo Go draws its own round tools button at the top right, over our header.
  // Extra space keeps it off the progress bar. It does not exist in a release build.
  wrapper: { gap: __DEV__ ? 44 : 12 },
  track: { height: 4, borderRadius: 4, backgroundColor: colors.line },
  fill: { height: 4, borderRadius: 4, backgroundColor: colors.primary },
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
