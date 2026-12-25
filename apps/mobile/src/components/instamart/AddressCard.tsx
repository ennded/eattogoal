import { StyleSheet, Text, View } from 'react-native';
import { MapPin } from 'lucide-react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';
import type { InstamartAddress } from '../../lib/instamartService';
import { colors, fontFamily, fontSize, radius, sizes, spacing, text } from '../../theme/tokens';
import { PressableScale } from '../PressableScale';

/** One Swiggy delivery address, picked like a radio button. */
export function AddressCard({ address, selected, onPress, disabled }: { address: InstamartAddress; selected: boolean; onPress: () => void; disabled?: boolean }) {
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled }}
      accessibilityLabel={`${address.label}, ${address.addressLine}`}
      style={[styles.card, selected && styles.selected]}
      testID={`address-${address.id}`}
    >
      <View style={[styles.icon, selected && styles.iconSelected]}>
        <MapPin size={20} color={selected ? colors.white : colors.primary} strokeWidth={2} />
      </View>
      <View style={styles.body}>
        <Text style={styles.label}>{address.label}</Text>
        <Text style={text.small} numberOfLines={2}>
          {address.addressLine}
        </Text>
      </View>
      <View style={[styles.radio, selected && styles.radioOn]}>
        {selected ? <Animated.View entering={ZoomIn.duration(180)} style={styles.dot} /> : null}
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: sizes.touchLarge + 16,
    padding: spacing.md,
    borderRadius: radius.card,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.card,
  },
  selected: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
  icon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center' },
  iconSelected: { backgroundColor: colors.primary },
  body: { flex: 1, gap: 2 },
  label: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: colors.primary },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
});
