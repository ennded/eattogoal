import { StyleSheet, Text, View } from 'react-native';
import { BadgeCheck } from 'lucide-react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';
import { formatInr, type SwiggyOrder } from '../../lib/instamartService';
import { colors, fontFamily, fontSize, radius, spacing, text } from '../../theme/tokens';

/** Swiggy took the order. The message is Swiggy's or the API's. */
export function OrderPlaced({ order }: { order: SwiggyOrder }) {
  const rows = [
    [order.orderNumbers.length > 1 ? 'Order numbers' : 'Order number', order.orderNumbers.join(', ')],
    ['Total', order.amountInr === null ? 'See Swiggy' : formatInr(order.amountInr)],
    ['Payment', order.payment === 'cash' ? 'Cash when it arrives' : 'Paid with UPI'],
  ] as const;
  return (
    <View style={styles.wrap} testID="order-placed">
      <Animated.View entering={ZoomIn.duration(260)} style={styles.icon}>
        <BadgeCheck size={40} color={colors.primary} strokeWidth={2} />
      </Animated.View>
      <Text style={styles.title} accessibilityRole="header">
        Order placed
      </Text>
      <Text style={[text.body, styles.center]}>{order.message}</Text>
      <View style={styles.card}>
        {rows.map(([label, value]) => (
          <View key={label} style={styles.row}>
            <Text style={styles.left}>{label}</Text>
            <Text style={styles.right} selectable>
              {value}
            </Text>
          </View>
        ))}
      </View>
      <Text style={[text.small, styles.center]}>{order.cancelHelp}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: spacing.sm, paddingTop: spacing.xl },
  icon: { width: 84, height: 84, borderRadius: 42, backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: fontFamily.extrabold, fontSize: 24, color: colors.ink, textAlign: 'center' },
  center: { textAlign: 'center' },
  card: { alignSelf: 'stretch', backgroundColor: colors.card, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, padding: spacing.md, gap: 10 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  left: { fontFamily: fontFamily.regular, fontSize: fontSize.label, color: colors.inkSoft },
  right: { flex: 1, fontFamily: fontFamily.semibold, fontSize: fontSize.label, color: colors.ink, textAlign: 'right' },
});
