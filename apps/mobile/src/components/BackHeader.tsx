import { StyleSheet, Text, View } from 'react-native';
import { ArrowLeft } from 'lucide-react-native';
import { useAndroidBack } from '../lib/useAndroidBack';
import { colors, fontFamily, fontSize, radius, sizes } from '../theme/tokens';
import { PressableScale } from './PressableScale';

/** A 48 px round Back button with the screen's name next to it. Android back does the same. */
export function BackHeader({ title, onBack }: { title: string; onBack: () => void }) {
  useAndroidBack(onBack);
  return (
    <View style={styles.row}>
      <PressableScale accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.back} testID="back">
        <ArrowLeft size={22} color={colors.ink} strokeWidth={2} />
      </PressableScale>
      <Text style={styles.title} accessibilityRole="header" numberOfLines={1}>
        {title}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  back: {
    width: sizes.touchLarge,
    height: sizes.touchLarge,
    borderRadius: radius.pill,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { flex: 1, fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
});
