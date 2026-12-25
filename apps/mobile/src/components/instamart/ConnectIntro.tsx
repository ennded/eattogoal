import { StyleSheet, Text, View } from 'react-native';
import { Check, ShoppingCart } from 'lucide-react-native';
import { colors, fontFamily, radius, spacing, text } from '../../theme/tokens';

// Must stay true: with ordering off, the API only allows the address, search and cart tools (swiggyClient.ts).
const PROMISES = [
  'We add items to your cart, only after you confirm',
  'We never place an order or pay',
  'We never see your Swiggy login code',
];
const ORDER_PROMISES = [
  'We add items to your cart, only after you confirm',
  'We order only after you see the bill and choose how to pay',
  'We never see your Swiggy login code, card or UPI PIN',
];

/** Shown before Swiggy's own login page opens, so its orange page and long permissions list are no surprise. */
export function ConnectIntro({ canOrder = false }: { canOrder?: boolean }) {
  return (
    <View style={styles.wrap} testID="connect-intro">
      <View style={styles.circle}>
        <ShoppingCart size={34} color={colors.primary} strokeWidth={2} />
      </View>
      <View style={styles.heading}>
        <Text style={text.title} accessibilityRole="header">
          Connect your Swiggy account
        </Text>
        <Text style={text.body}>Next, Swiggy's own page opens and asks for your mobile number.</Text>
      </View>

      <View style={styles.card}>
        {(canOrder ? ORDER_PROMISES : PROMISES).map((promise) => (
          <View key={promise} style={styles.row}>
            <View style={styles.tick}>
              <Check size={15} color={colors.white} strokeWidth={3} />
            </View>
            <Text style={styles.promise}>{promise}</Text>
          </View>
        ))}
      </View>

      <Text style={text.small}>
        {canOrder
          ? "Swiggy's page shows a longer list of permissions. Eat2Goal only uses your saved addresses, product search, your cart, and your orders and payments status."
          : "Swiggy's page shows a longer list of permissions. Eat2Goal only uses your saved addresses, product search and your cart."}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 20, paddingTop: spacing.md },
  circle: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center' },
  heading: { gap: 8 },
  card: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.card, padding: 16, gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tick: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  promise: { flex: 1, fontFamily: fontFamily.semibold, fontSize: 15, lineHeight: 21, color: colors.ink },
});
