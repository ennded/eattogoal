import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { BadgeCheck, Info, TriangleAlert } from 'lucide-react-native';
import Animated, { FadeInDown, ZoomIn } from 'react-native-reanimated';
import { formatInr, type FillResult } from '../../lib/instamartService';
import { colors, fontFamily, fontSize, radius, spacing, text } from '../../theme/tokens';

export const OLD_CART_TIP = 'Cart looks old? Empty it in Swiggy, close Swiggy fully, then fill again.';

const NOT_ADDED_REASON: Record<string, string> = {
  check: 'You left it unticked',
  not_available: 'Not on Instamart',
  could_not_check: "Couldn't check it",
  matched: 'No product picked',
};

function Section({ title, children, testID }: { title: string; children: ReactNode; testID?: string }) {
  return (
    <View style={styles.card} testID={testID}>
      <Text style={styles.cardTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Row({ left, right, strong, testID }: { left: string; right: string; strong?: boolean; testID?: string }) {
  return (
    <View style={styles.row} testID={testID}>
      <Text style={[styles.rowLeft, strong && styles.strong]}>{left}</Text>
      <Text style={[styles.rowRight, strong && styles.strong]}>{right}</Text>
    </View>
  );
}

/** What Swiggy kept after the fill, the bill, and what to do next. Every number is the API's. */
export function FillResultView({ result }: { result: FillResult }) {
  const changed = result.removed.length > 0 || result.reduced.length > 0 || result.priceChanged;
  const missing = result.removed.length + result.reduced.length + result.notAdded.length;

  return (
    <View style={styles.wrap} testID="fill-result">
      <Animated.View entering={ZoomIn.duration(260)} style={styles.hero}>
        <View style={[styles.heroIcon, changed && styles.heroIconWarn]}>
          {changed ? <TriangleAlert size={34} color={colors.accentText} strokeWidth={2} /> : <BadgeCheck size={34} color={colors.primary} strokeWidth={2} />}
        </View>
        <Text style={styles.heroTitle} accessibilityRole="header">
          {changed ? 'Cart filled, with a few changes' : 'Your Swiggy cart is ready'}
        </Text>
        <Text style={[text.body, styles.center]}>{result.message}</Text>
      </Animated.View>

      <Animated.View entering={FadeInDown.duration(240)}>
        <Section title="Swiggy's bill" testID="result-bill">
          <Row left="Items" right={formatInr(result.itemsTotalInr)} />
          {result.fees.map((fee, i) => (
            <Row key={`${fee.label}-${i}`} left={fee.label} right={formatInr(fee.amountInr)} />
          ))}
          {result.fees.length === 0 && result.otherChargesInr !== null && result.otherChargesInr !== 0 ? (
            <Row left="Fees and discounts" right={formatInr(result.otherChargesInr)} />
          ) : null}
          <View style={styles.divider} />
          <Row
            left="Amount to pay"
            right={result.toPayInr === null ? 'See Swiggy' : formatInr(result.toPayInr)}
            strong
            testID="result-to-pay"
          />
          {result.toPayInr === null ? <Text style={text.small}>Swiggy did not send the final amount. You will see it in the Swiggy app.</Text> : null}
          {result.belowMinimum ? (
            <Text style={styles.warn}>{`Below Swiggy's minimum order of ${formatInr(result.minimumOrderInr)}. Swiggy may add a small-order fee.`}</Text>
          ) : null}
        </Section>
      </Animated.View>

      {result.priceChanges.length > 0 ? (
        <Section title="Prices changed" testID="result-price-changes">
          {result.priceChanges.map((p) => (
            <Row key={p.name} left={p.name} right={`${formatInr(p.previewUnitInr)} → ${formatInr(p.swiggyUnitInr)} each`} />
          ))}
        </Section>
      ) : null}

      <Section title={`Added (${result.added.length})`} testID="result-added">
        {result.added.length === 0 ? <Text style={text.small}>Nothing was added.</Text> : null}
        {result.added.map((a) => (
          <Row key={a.name} left={a.productName ?? a.name} right={`× ${a.count}`} />
        ))}
      </Section>

      {missing > 0 ? (
        <Section title={`Missing or fewer (${missing})`} testID="result-missing">
          {result.removed.map((r) => (
            <Row key={`r-${r.name}`} left={r.name} right={r.reason} />
          ))}
          {result.reduced.map((r) => (
            <Row key={`q-${r.name}`} left={r.name} right={`${r.added} of ${r.requested} added`} />
          ))}
          {result.notAdded.map((n) => (
            <Row key={`n-${n.name}`} left={n.name} right={NOT_ADDED_REASON[n.status] ?? 'Not added'} />
          ))}
          <Text style={text.small}>Buy these from another shop, or use "Find in shop" on your grocery list.</Text>
        </Section>
      ) : null}

      {result.warnings.map((w) => (
        <View key={w} style={styles.notice} accessibilityRole="alert" testID="result-warning">
          <TriangleAlert size={20} color={colors.accentText} strokeWidth={2} />
          <Text style={[text.small, styles.noticeText]}>{w}</Text>
        </View>
      ))}

      <View style={styles.tip} testID="old-cart-tip">
        <Info size={20} color={colors.primary} strokeWidth={2} />
        <Text style={[text.small, styles.noticeText]}>{OLD_CART_TIP}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 14 },
  hero: { alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.sm },
  heroIcon: { width: 76, height: 76, borderRadius: 38, backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  heroIconWarn: { backgroundColor: colors.accentTint },
  heroTitle: { fontFamily: fontFamily.extrabold, fontSize: 22, color: colors.ink, textAlign: 'center' },
  center: { textAlign: 'center' },
  card: { backgroundColor: colors.card, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, padding: spacing.md, gap: 10 },
  cardTitle: { fontFamily: fontFamily.bold, fontSize: 17, color: colors.ink },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  rowLeft: { flex: 1, fontFamily: fontFamily.regular, fontSize: fontSize.label, color: colors.inkSoft },
  rowRight: { fontFamily: fontFamily.semibold, fontSize: fontSize.label, color: colors.ink, textAlign: 'right', flexShrink: 1 },
  strong: { fontFamily: fontFamily.extrabold, fontSize: 17, color: colors.ink },
  divider: { height: 1, backgroundColor: colors.track },
  warn: { fontFamily: fontFamily.medium, fontSize: fontSize.small, lineHeight: 18, color: colors.accentText },
  notice: { flexDirection: 'row', gap: spacing.sm, backgroundColor: colors.warningTint, borderRadius: radius.card, padding: 14 },
  tip: { flexDirection: 'row', gap: spacing.sm, backgroundColor: colors.primaryTint, borderRadius: radius.card, padding: 14 },
  noticeText: { flex: 1, color: colors.ink },
});
