import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ExternalLink } from 'lucide-react-native';
import { SHOPS, openShop, type Shop } from '../../lib/shopLinks';
import { colors, fontFamily, fontSize, radius, spacing, text } from '../../theme/tokens';
import { PressableScale } from '../PressableScale';
import { Sheet } from './Sheet';

interface ShopSheetProps {
  /** The only thing sent to the shop. */
  itemName: string;
  onClose: () => void;
}

/** "Find in shop" (mockup 20, "Or open item links in"): opens the shop's search for this item. */
export function ShopSheet({ itemName, onClose }: ShopSheetProps) {
  const [failed, setFailed] = useState<Shop | null>(null);
  const [opening, setOpening] = useState(false);

  const open = async (shop: Shop) => {
    if (opening) return;
    setOpening(true);
    setFailed(null);
    const opened = await openShop(shop, itemName);
    setOpening(false);
    if (opened) onClose();
    else setFailed(shop);
  };

  return (
    <Sheet title="Find in shop" subtitle={`Search for "${itemName}" in your grocery app.`} onClose={onClose} testID="shop-sheet">
      <View style={styles.list}>
        {SHOPS.map((shop) => (
          <PressableScale
            key={shop.id}
            onPress={() => void open(shop)}
            disabled={opening}
            accessibilityRole="link"
            accessibilityLabel={`Open ${itemName} in ${shop.name}`}
            style={styles.shop}
            testID={`shop-${shop.id}`}
          >
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{shop.badge}</Text>
            </View>
            <View style={styles.body}>
              <Text style={styles.name}>{shop.name}</Text>
              <Text style={text.small}>{shop.searchUrl ? 'Opens the search for this item' : 'Opens the home page'}</Text>
            </View>
            <ExternalLink size={20} color={colors.inkSoft} strokeWidth={2} />
          </PressableScale>
        ))}
      </View>
      {failed ? (
        <Text style={text.error} accessibilityRole="alert" testID="shop-error">
          {`We couldn't open ${failed.name}. Check that your phone has a web browser, then try again.`}
        </Text>
      ) : null}
      <Text style={styles.note}>Nothing is ordered here. You choose and pay in the shop's app.</Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.xs },
  shop: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.card,
    backgroundColor: colors.card,
  },
  badge: { width: 40, height: 40, borderRadius: radius.input, backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontFamily: fontFamily.extrabold, fontSize: fontSize.label, color: colors.primary },
  body: { flex: 1, gap: 2 },
  name: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
  note: { fontFamily: fontFamily.medium, fontSize: fontSize.caption, color: colors.inkSoft, textAlign: 'center' },
});
