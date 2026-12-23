import { Linking } from 'react-native';
import { SHOPS, openShop, shopUrl, type Shop } from '../src/lib/shopLinks';

const shop = (id: Shop['id']) => SHOPS.find((s) => s.id === id)!;

afterEach(() => jest.restoreAllMocks());

describe('shop links', () => {
  it('has Blinkit, Zepto and BigBasket, all on https', () => {
    expect(SHOPS.map((s) => s.name)).toEqual(['Blinkit', 'Zepto', 'BigBasket']);
    for (const s of SHOPS) {
      expect(s.homeUrl).toMatch(/^https:\/\//);
      if (s.searchUrl) expect(s.searchUrl).toMatch(/^https:\/\//);
    }
  });

  it('builds the search link of each shop with only the item name, URL-encoded', () => {
    expect(shopUrl(shop('blinkit'), 'Toor dal')).toBe('https://blinkit.com/s/?q=Toor%20dal');
    expect(shopUrl(shop('zepto'), 'Toor dal')).toBe('https://www.zepto.com/search?query=Toor%20dal');
    expect(shopUrl(shop('bigbasket'), 'Toor dal')).toBe('https://www.bigbasket.com/ps/?q=Toor%20dal');
    // Characters that would change the link are encoded.
    expect(shopUrl(shop('blinkit'), ' Dal & rice#1 ')).toBe('https://blinkit.com/s/?q=Dal%20%26%20rice%231');
  });

  it('opens the home page when a shop has no search link, or the name is empty', () => {
    expect(shopUrl({ ...shop('zepto'), searchUrl: null }, 'Toor dal')).toBe('https://www.zepto.com/');
    expect(shopUrl(shop('blinkit'), '  ')).toBe('https://blinkit.com/');
  });

  it('openShop reports whether the phone could open the link', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('No app'));
    await expect(openShop(shop('zepto'), 'Paneer')).resolves.toBe(true);
    expect(open).toHaveBeenCalledWith('https://www.zepto.com/search?query=Paneer');
    await expect(openShop(shop('zepto'), 'Paneer')).resolves.toBe(false);
  });
});
