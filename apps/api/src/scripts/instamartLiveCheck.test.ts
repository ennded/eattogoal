import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MockInstamartClient } from '../services/instamart/mockClient.js';
import type { InstamartProduct } from '../services/instamart/types.js';
import {
  DEBUG_FOODS,
  debugLines,
  formatCounts,
  formatLine,
  parseOptions,
  runLiveCheck,
  sampleItems,
  SAMPLE_PLAN,
  type FoodRow,
  type GroceryRow,
} from './instamartLiveCheck.js';

const read = <T>(name: string) =>
  JSON.parse(readFileSync(new URL(`../../data/${name}.json`, import.meta.url), 'utf-8')) as T[];
const foods = read<FoodRow>('foods');
const groceries = read<GroceryRow>('groceryItems');
const parse = (...argv: string[]) => parseOptions(argv, foods, groceries);

describe('options', () => {
  it('--items: our foods use their real name and category; others are searched as typed', () => {
    const options = parse('--items', 'paneer:400, Curd:800g ,dragon fruit:250');
    expect(options.items.map((i) => [i.name, i.category, i.toBuyGrams])).toEqual([
      ['Paneer', 'dairy', 400],
      ['Curd', 'dairy', 800],
      ['dragon fruit', 'other', 250],
    ]);
    expect(options.notes).toEqual([
      '"dragon fruit" is not in our food data: searched as typed, no category rules.',
    ]);
    expect(options.previewOnly).toBe(false);
  });

  it('rejects bad input with a plain message', () => {
    expect(() => parse('--items', 'paneer')).toThrow(/name:grams/);
    expect(() => parse('--items', 'paneer:0')).toThrow(/grams must be/);
    expect(() => parse('--items', '')).toThrow(/empty/);
    expect(() => parse('--items', 'a:1', '--sample')).toThrow(/not both/);
    expect(() => parse('--diet', 'keto')).toThrow(/--diet must be one of/);
    expect(() => parse('--allergy', 'milk,gluten,dust')).toThrow(/Unknown allergy: dust/);
    expect(() => parse('--order')).toThrow();
  });

  it('--diet, --allergy and --preview-only', () => {
    const options = parse('--diet', 'Jain', '--allergy', 'milk, peanut,milk', '--preview-only');
    expect(options.user).toEqual({ dietType: 'jain', allergens: ['milk', 'peanut'] });
    expect(options.previewOnly).toBe(true);
    expect(options.items.map((i) => i.name)).toEqual(['Toor Dal', 'Rice']);
  });

  it('--sample: 12 real foods with real pack grams, and says which were swapped for the closest', () => {
    const options = parse('--sample');
    expect(options.items).toHaveLength(12);
    expect(options.items.map((i) => [i.name, i.toBuyGrams])).toEqual([
      ['Onion', 1000],
      ['Banana', 500],
      ['Paneer', 200],
      ['Curd', 400],
      ['Milk', 1000],
      ['Egg', 600],
      ['Chicken Breast', 500],
      ['Wheat Flour (Atta)', 1000],
      ['Rice', 1000],
      ['Mustard Oil', 1000],
      ['Sugar', 1000],
      ['Toor Dal', 1000],
    ]);
    expect(options.notes).toEqual([
      'Sample oats: no oats in our food data; Rice is the closest grain.',
      'Sample spice: no spice in our food data; Sugar is the closest pantry item.',
    ]);
    // Every sample food really is in our data.
    for (const { food } of SAMPLE_PLAN) expect(foods.some((f) => f.name === food)).toBe(true);
    expect(() => sampleItems([], groceries)).toThrow(/not in foods.json/);
  });
});

describe('printing', () => {
  it('each line shows need, product, packs, price and the result with its reason; then the counts', () => {
    const matched = {
      foodId: 'p',
      name: 'Paneer',
      toBuyGrams: 400,
      status: 'matched' as const,
      notes: [],
      choice: {
        productId: 'x',
        spinId: 's',
        skuId: 'k',
        productName: 'Fresh Paneer',
        packLabel: '200 g',
        packGrams: 200,
        count: 2,
        unitPriceInr: 90,
        totalInr: 180,
      },
    };
    expect(formatLine(matched)).toEqual([
      '   Paneer, need 400 g',
      '      2 x Fresh Paneer (200 g) @ Rs 90.00 = Rs 180.00',
      '      matched',
    ]);
    const check = {
      ...matched,
      status: 'check' as const,
      notes: ['Swiggy does not say if this is veg. Check the pack.'],
    };
    expect(formatLine(check)[2]).toBe(
      '      please check: Swiggy does not say if this is veg. Check the pack.',
    );
    const missing = {
      foodId: 'o',
      name: 'Oats',
      toBuyGrams: 500,
      status: 'not_available' as const,
      notes: ['Not available on Instamart.'],
    };
    expect(formatLine(missing).slice(1)).toEqual([
      '      no product',
      '      not available: Not available on Instamart.',
    ]);
    expect(formatCounts([matched, check, missing, { ...missing, status: 'could_not_check' }])).toBe(
      'matched 1, please check 1, not available 1, could not check 1',
    );
  });
});

describe('--debug', () => {
  it('prints raw names, pack sizes and stock for Curd and Egg only, never tokens or addresses', async () => {
    expect(parse('--sample', '--debug').debug).toBe(true);
    expect(parse().debug).toBe(false);
    const lines = debugLines('Curd', 'Curd', [
      {
        productId: 'p1',
        displayName: 'Masti Dahi',
        inStock: true,
        isAvail: false,
        variations: [
          {
            spinId: 's',
            skuId: 'k',
            quantityDescription: '400 g',
            displayName: 'Masti Dahi 400 g',
            mrp: 40,
            offerPrice: 38,
            isInStockAndAvailable: false,
          },
        ],
      },
    ]);
    expect(lines).toEqual([
      '   [debug] Curd: search "Curd" returned 1 product(s)',
      '   [debug]   Masti Dahi | inStock=true isAvail=false',
      '   [debug]     - Masti Dahi 400 g | "400 g" | available=false | veg=(none) | Rs 38',
    ]);
    expect(DEBUG_FOODS).toEqual(['curd', 'egg']);
  });
});

describe('runLiveCheck with the mock Swiggy', () => {
  const product = (
    name: string,
    extra: Partial<InstamartProduct['variations'][number]> = {},
  ): InstamartProduct => ({
    productId: `p-${name}`,
    displayName: name,
    inStock: true,
    isAvail: true,
    variations: [
      {
        spinId: `spin-${name}`,
        skuId: `sku-${name}`,
        quantityDescription: '1 kg',
        displayName: name,
        mrp: 120,
        offerPrice: 100,
        isInStockAndAvailable: true,
        vegClassifier: 'VEG',
        ...extra,
      },
    ],
  });

  async function setup(answers: string[]) {
    const mock = new MockInstamartClient();
    mock.searchFallback = (query) => [product(query)];
    // Log in to the mock the way the script does with Swiggy (PKCE).
    const redirectUri = 'http://localhost:8765/callback';
    const clientId = await mock.register(redirectUri);
    const verifier = 'v'.repeat(43);
    const codeChallenge = createHash('sha256').update(verifier).digest('base64url');
    const { code } = mock.approve(
      mock.authorizeUrl({ clientId, redirectUri, state: 's', codeChallenge }),
      'acct',
    );
    const { accessToken } = await mock.exchangeCode({
      clientId,
      redirectUri,
      code,
      codeVerifier: verifier,
    });
    const out: string[] = [];
    const io = { ask: async () => answers.shift() ?? '', log: (line: string) => out.push(line) };
    return { mock, token: accessToken, io, out };
  }
  const tools = (mock: MockInstamartClient) => mock.calls.map((c) => c.name);

  it('--debug logs the raw results of Curd and Egg searches, and nothing about the token or address', async () => {
    const { mock, token, io, out } = await setup(['1']);
    await runLiveCheck(
      parse('--items', 'curd:400,egg:600,onion:1000', '--debug', '--preview-only'),
      mock,
      token,
      io,
    );
    const debug = out.filter((l) => l.includes('[debug]'));
    expect(debug.some((l) => l.includes('Curd: search "Curd"'))).toBe(true);
    expect(debug.some((l) => l.includes('Egg: search "Egg"'))).toBe(true);
    expect(debug.some((l) => l.includes('Onion'))).toBe(false);
    const all = out.join('\n');
    expect(all).not.toContain(token);
    expect(debug.join('\n')).not.toMatch(/addr-home|Mock Street/);
  });

  it('--preview-only never reads or changes the cart', async () => {
    const { mock, token, io, out } = await setup(['1']);
    await runLiveCheck(
      parse('--items', 'paneer:400,onion:1000', '--preview-only'),
      mock,
      token,
      io,
    );
    expect(tools(mock)).not.toContain('get_cart');
    expect(tools(mock)).not.toContain('update_cart');
    expect(out.join('\n')).toContain(
      'matched 2, please check 0, not available 0, could not check 0',
    );
    expect(out.at(-1)).toMatch(/Preview only/);
  });

  it('uses the diet and allergy rules, and shows failed searches as "could not check"', async () => {
    const { mock, token, io, out } = await setup(['1']);
    mock.failNext('search_products', 'unavailable');
    await runLiveCheck(
      parse(
        '--items',
        'toor dal:500,onion:1000,paneer:400',
        '--diet',
        'jain',
        '--allergy',
        'milk',
        '--preview-only',
      ),
      mock,
      token,
      io,
    );
    const text = out.join('\n');
    expect(text).toContain('could not check: Search failed');
    expect(text).toMatch(/Onion, need 1000 g\n {6}no product\n {6}not available/);
    // The first search (Toor Dal) fails; Jain rules exclude onion; the milk allergy excludes paneer.
    expect(text).toContain('Toor Dal, need 500 g');
    expect(text).toMatch(
      /Paneer, need 400 g\n {6}no product\n {6}not available: Only products that do not fit/,
    );
    expect(text).toContain('matched 0, please check 0, not available 2, could not check 1');
    // Only item names were searched.
    expect(
      mock.calls
        .filter((c) => c.name === 'search_products')
        .map((c) => c.args.query)
        .sort(),
    ).toEqual(['Onion', 'Paneer', 'Toor Dal']);
  });

  it('without "yes" the cart is not changed; with "yes" it is filled once; never orders', async () => {
    const first = await setup(['1', 'no']);
    await runLiveCheck(parse('--items', 'paneer:400'), first.mock, first.token, first.io);
    expect(tools(first.mock)).toContain('get_cart');
    expect(tools(first.mock)).not.toContain('update_cart');
    expect(first.out.join('\n')).toContain('WARNING: filling REPLACES your whole Instamart cart');

    const second = await setup(['1', 'yes']);
    await runLiveCheck(parse('--items', 'paneer:400'), second.mock, second.token, second.io);
    expect(tools(second.mock).filter((n) => n === 'update_cart')).toHaveLength(1);
    expect(tools(second.mock).some((n) => /checkout|order|pay/.test(n))).toBe(false);
    expect(second.out.at(-1)).toMatch(/Nothing was ordered/);
  });
});
