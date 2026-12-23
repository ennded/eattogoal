// Where "Find in shop" sends the user. The only thing sent to a shop is the item name, in the search link.
//
// Checked on 2026-12-22 in Chrome with "toor dal":
// - Blinkit: the search page shows "Showing results for toor dal".
// - Zepto: zeptonow.com now moves to zepto.com, so zepto.com is used directly. The search box gets the item,
//   but a browser that is not logged in to Zepto is asked to log in before results show (the Zepto app is fine).
// - BigBasket: the search page shows the results.
// If a shop stops supporting search links, set its `searchUrl` to null: its home page opens instead.

import { Linking } from 'react-native';

export type ShopId = 'blinkit' | 'zepto' | 'bigbasket';

export interface Shop {
  id: ShopId;
  name: string;
  /** The short letters on the shop's badge (mockup 20). */
  badge: string;
  homeUrl: string;
  /** The item name is added to the end, URL-encoded. null: no working search link, the home page opens. */
  searchUrl: string | null;
}

export const SHOPS: readonly Shop[] = [
  { id: 'blinkit', name: 'Blinkit', badge: 'B', homeUrl: 'https://blinkit.com/', searchUrl: 'https://blinkit.com/s/?q=' },
  { id: 'zepto', name: 'Zepto', badge: 'Z', homeUrl: 'https://www.zepto.com/', searchUrl: 'https://www.zepto.com/search?query=' },
  { id: 'bigbasket', name: 'BigBasket', badge: 'BB', homeUrl: 'https://www.bigbasket.com/', searchUrl: 'https://www.bigbasket.com/ps/?q=' },
];

/** The https link that opens the shop's search for this item, or its home page when it has no search link. */
export function shopUrl(shop: Shop, itemName: string): string {
  const term = itemName.trim();
  return shop.searchUrl && term ? `${shop.searchUrl}${encodeURIComponent(term)}` : shop.homeUrl;
}

/** Opens the shop's link in its app or the browser. False when the phone could not open it. */
export async function openShop(shop: Shop, itemName: string): Promise<boolean> {
  try {
    await Linking.openURL(shopUrl(shop, itemName));
    return true;
  } catch {
    return false;
  }
}
