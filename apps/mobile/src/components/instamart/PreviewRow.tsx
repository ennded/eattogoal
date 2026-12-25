import { StyleSheet, Text, View } from 'react-native';
import { Check, CircleCheck, Clock, TriangleAlert } from 'lucide-react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';
import { amountText, formatInr, isTickable, type PreviewLine } from '../../lib/instamartService';
import { colors, fontFamily, fontSize, radius, sizes, spacing, text } from '../../theme/tokens';
import { PressableScale } from '../PressableScale';

// "Please check" has no badge: its section title and its reason already say it.
const BADGE: Partial<Record<PreviewLine['status'], { label: string; bg: string; ink: string }>> = {
  matched: { label: 'Will be added', bg: colors.primaryTint, ink: colors.proteinText },
  not_available: { label: 'Not on Instamart', bg: colors.dangerTint, ink: colors.danger },
  could_not_check: { label: "Couldn't check", bg: colors.track, ink: colors.inkSoft },
};

/** What Swiggy product was picked, as "Aashirvaad Atta · 1 kg × 2". One pack has no "× 1". */
function productText(line: PreviewLine): string | null {
  const c = line.choice;
  if (!c) return null;
  const name = c.productName ?? line.name;
  const pack = c.packLabel ? ` · ${c.packLabel}` : '';
  return `${name}${pack}${c.count > 1 ? ` × ${c.count}` : ''}`;
}

/** One grocery item in the cart preview. "Please check" items can be ticked; they start unticked. */
export function PreviewRow({ line, ticked, onToggle, disabled }: { line: PreviewLine; ticked: boolean; onToggle: () => void; disabled?: boolean }) {
  const badge = BADGE[line.status];
  const tickable = isTickable(line);
  const product = productText(line);
  const amount = amountText(line);
  const price = line.choice?.totalInr;
  const willAdd = line.status === 'matched' || (tickable && ticked);

  const body = (
    <>
      {tickable ? (
        <View style={[styles.box, ticked && styles.boxOn]} testID={`tick-${line.foodId}`}>
          {ticked ? (
            <Animated.View entering={ZoomIn.duration(160)}>
              <Check size={16} color={colors.white} strokeWidth={3} />
            </Animated.View>
          ) : null}
        </View>
      ) : null}
      <View style={styles.body}>
        <View style={styles.top}>
          <Text style={styles.name} numberOfLines={2}>
            {line.name}
          </Text>
          {price !== undefined && line.status !== 'not_available' ? (
            <Text style={[styles.price, !willAdd && styles.priceOff]}>{formatInr(price)}</Text>
          ) : null}
        </View>
        {product ? <Text style={styles.product}>{product}</Text> : null}
        <View style={styles.amount}>
          {amount.tone === 'good' ? <CircleCheck size={16} color={colors.primary} strokeWidth={2.5} /> : null}
          {amount.tone === 'short' ? <TriangleAlert size={16} color={colors.accentText} strokeWidth={2.5} /> : null}
          <Text style={[styles.amountText, amount.tone === 'good' && styles.good, amount.tone === 'short' && styles.short]}>{amount.text}</Text>
        </View>
        {amount.tip ? (
          <View style={styles.amount}>
            <Clock size={16} color={colors.inkSoft} strokeWidth={2} />
            <Text style={styles.amountText}>{amount.tip}</Text>
          </View>
        ) : null}
        {line.choice?.smallVariety ? <Text style={text.small}>Small variety</Text> : null}
        {badge ? (
          <View style={[styles.badge, { backgroundColor: badge.bg }]}>
            <Text style={[styles.badgeText, { color: badge.ink }]}>{badge.label}</Text>
          </View>
        ) : null}
        {line.notes.map((note) => (
          <Text key={note} style={styles.note}>
            {note}
          </Text>
        ))}
      </View>
    </>
  );

  if (!tickable) {
    return (
      <View style={styles.row} testID={`line-${line.foodId}`}>
        {body}
      </View>
    );
  }
  return (
    <PressableScale
      onPress={onToggle}
      disabled={disabled}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: ticked, disabled }}
      accessibilityLabel={`Add ${line.name} anyway`}
      accessibilityHint={[amount.text, amount.tip, ...line.notes].filter(Boolean).join('. ')}
      style={[styles.row, ticked && styles.rowOn]}
      testID={`line-${line.foodId}`}
    >
      {body}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: spacing.sm,
    minHeight: sizes.touch,
    padding: 14,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
  },
  rowOn: { borderColor: colors.primary },
  box: {
    width: 26,
    height: 26,
    marginTop: 2,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  body: { flex: 1, gap: 4 },
  top: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.xs },
  name: { flex: 1, fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
  price: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
  priceOff: { color: colors.muted, textDecorationLine: 'line-through' },
  product: { fontFamily: fontFamily.medium, fontSize: fontSize.small, color: colors.ink },
  amount: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  amountText: { flex: 1, fontFamily: fontFamily.medium, fontSize: fontSize.small, lineHeight: 18, color: colors.inkSoft },
  good: { color: colors.proteinText },
  short: { color: colors.accentText },
  badge: { alignSelf: 'flex-start', borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 3 },
  badgeText: { fontFamily: fontFamily.semibold, fontSize: fontSize.caption },
  note: { fontFamily: fontFamily.regular, fontSize: fontSize.small, lineHeight: 18, color: colors.accentText },
});
