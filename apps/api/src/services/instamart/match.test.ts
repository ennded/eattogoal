import { describe, expect, it } from 'vitest';
import { gramsToMl } from '@eat2goal/shared';
import {
  extraTypeWords,
  isSmallVariety,
  packGramsFor,
  searchAndMatch,
  mapWithLimit,
  matchLine,
  nameMatches,
  parsePackSize,
  vegKind,
  type MatchFood,
  type MatchUser,
} from './match.js';
import type { InstamartProduct, InstamartVariation } from './types.js';

let n = 0;
function product(
  name: string,
  variations: Partial<InstamartVariation>[],
  extra: Partial<InstamartProduct> = {},
): InstamartProduct {
  n += 1;
  return {
    productId: `p${n}`,
    displayName: name,
    inStock: true,
    isAvail: true,
    ...extra,
    variations: variations.map((v, i) => ({
      spinId: `spin-${n}-${i}`,
      skuId: `sku-${n}-${i}`,
      quantityDescription: '1 kg',
      displayName: name,
      mrp: 100,
      offerPrice: 100,
      isInStockAndAvailable: true,
      vegClassifier: 'VEG',
      ...v,
    })),
  };
}

const toorDal: MatchFood = {
  foodId: 'f1',
  name: 'Toor Dal',
  localNames: ['Arhar Dal'],
  category: 'pulse',
  toBuyGrams: 1400,
};
const veg: MatchUser = { dietType: 'veg', allergens: [] };

describe('parsePackSize', () => {
  it('reads the total size of one listed pack', () => {
    expect(parsePackSize('1 kg')).toEqual({ amount: 1000, unit: 'g' });
    expect(parsePackSize('500g')).toEqual({ amount: 500, unit: 'g' });
    expect(parsePackSize('1.5 Kg')).toEqual({ amount: 1500, unit: 'g' });
    expect(parsePackSize('910 g x 2')).toEqual({ amount: 1820, unit: 'g' });
    expect(parsePackSize('2 x 500 g')).toEqual({ amount: 1000, unit: 'g' });
    expect(parsePackSize('2 x 500 ml')).toEqual({ amount: 1000, unit: 'ml' });
    expect(parsePackSize('500 g (Pack of 2)')).toEqual({ amount: 1000, unit: 'g' });
    expect(parsePackSize('1 L')).toEqual({ amount: 1000, unit: 'ml' });
    expect(parsePackSize('200 ml')).toEqual({ amount: 200, unit: 'ml' });
    expect(parsePackSize('6 pieces')).toEqual({ amount: 6, unit: 'piece' });
    expect(parsePackSize('1 dozen')).toEqual({ amount: 12, unit: 'piece' });
    expect(parsePackSize('Pack of 6')).toEqual({ amount: 6, unit: 'piece' });
    expect(parsePackSize('1 Bunch')).toEqual({ amount: 1, unit: 'bunch' });
    expect(parsePackSize('2 bunches')).toEqual({ amount: 2, unit: 'bunch' });
    expect(parsePackSize('1 bunch (250 g)')).toEqual({ amount: 250, unit: 'g' });
    expect(parsePackSize('1 box')).toBeNull();
  });

  it('converts packs to grams: density for ml, 50 g per egg, other pieces unknown', () => {
    const milk = { category: 'dairy' as const, densityGPerMl: 1.03 };
    expect(packGramsFor(milk, '500 ml')).toEqual({ grams: 515 });
    // The same USDA weight as on the admin Prices page, also when an older weight is saved
    expect(packGramsFor({ name: 'Mustard Oil', category: 'fat_oil' as const, densityGPerMl: 0.91 }, '1 L')).toEqual({ grams: 921 });
    expect(packGramsFor({ category: 'fat_oil' as const }, '1 L')).toEqual({
      grams: 1000,
      note: 'Sold by volume, so the weight is a guess.',
    });
    expect(packGramsFor({ category: 'egg' as const }, '12 pieces')).toEqual({ grams: 600 });
    expect(packGramsFor({ category: 'egg' as const }, '30 Eggs')).toEqual({ grams: 1500 });
    expect(packGramsFor({ category: 'fruit' as const }, '4 Pieces').grams).toBeNull();
    const banana = { category: 'fruit' as const, gramsPerPiece: 100 };
    expect(packGramsFor(banana, '4 Pieces')).toEqual({ grams: 400, approx: true });
    expect(packGramsFor(banana, '4 Pieces', true)).toEqual({ grams: 240, approx: true });
    expect(packGramsFor(banana, '500 g')).toEqual({ grams: 500 });
    const spinach = { category: 'vegetable' as const, gramsPerBunch: 250 };
    expect(packGramsFor(spinach, '1 Bunch')).toEqual({ grams: 250, approx: true });
    expect(packGramsFor(spinach, '2 Pieces').grams).toBeNull();
  });
});

describe('pack choice', () => {
  const need = (name: string, toBuyGrams: number, extra: Partial<MatchFood> = {}): MatchFood => ({
    foodId: name,
    name,
    localNames: [],
    category: 'grain',
    toBuyGrams,
    ...extra,
  });
  const anyone: MatchUser = { dietType: 'nonveg', allergens: [] };

  it('"910 g x 2" is one 1820 g pack: a 1000 g need buys 1 when it is the only product', () => {
    const line = matchLine(
      need('Sugar', 1000),
      [product('Sugar', [{ quantityDescription: '910 g x 2', offerPrice: 120 }])],
      anyone,
    );
    expect(line).toMatchObject({
      status: 'matched',
      choice: { packGrams: 1820, count: 1, totalInr: 120 },
    });
  });

  it('400 g need with only 200 g packs buys 2', () => {
    const line = matchLine(
      need('Paneer', 400, { category: 'dairy' }),
      [product('Paneer', [{ quantityDescription: '200 g', offerPrice: 90 }])],
      anyone,
    );
    expect(line).toMatchObject({ status: 'matched', choice: { count: 2, totalInr: 180 } });
  });

  it('500 g need with only a 450 g pack buys 1, "please check", 50 g short', () => {
    const line = matchLine(
      need('Rice', 500),
      [product('Rice', [{ quantityDescription: '450 g', offerPrice: 60 }])],
      anyone,
    );
    expect(line).toMatchObject({
      status: 'check',
      choice: { count: 1, totalGrams: 450, shortGrams: 50, approxWeight: false },
      notes: [],
    });
  });

  it('1000 g milk is about 971 ml, and "2 x 500 ml" covers it with no warning', () => {
    expect(gramsToMl(1000, 1.03)).toBeCloseTo(971, 0);
    const milk = need('Milk', 1000, { category: 'dairy', densityGPerMl: 1.03 });
    const line = matchLine(
      milk,
      [product('Milk', [{ quantityDescription: '2 x 500 ml', offerPrice: 64 }])],
      anyone,
    );
    expect(line).toMatchObject({
      status: 'matched',
      notes: [],
      choice: { count: 1, packGrams: 1031 },
    });
    // Two single 500 ml packs also cover it.
    const singles = matchLine(
      milk,
      [product('Milk', [{ quantityDescription: '500 ml', offerPrice: 33 }])],
      anyone,
    );
    expect(singles).toMatchObject({ status: 'matched', notes: [], choice: { count: 2 } });
  });

  it('a slightly larger, much cheaper pack beats many small packs', () => {
    const line = matchLine(
      need('Atta', 1000),
      [
        product('Atta', [{ quantityDescription: '200 g', offerPrice: 50 }]),
        product('Atta', [{ quantityDescription: '1.1 kg', offerPrice: 140 }]),
      ],
      anyone,
    );
    expect(line.choice).toMatchObject({ packGrams: 1100, count: 1, totalInr: 140 });
  });

  it('covering within 15% of the smallest covering amount competes on price; far bigger does not', () => {
    const line = matchLine(
      need('Rice', 1000),
      [
        product('Rice', [{ quantityDescription: '1 kg', offerPrice: 100 }]),
        product('Rice', [{ quantityDescription: '1.4 kg', offerPrice: 90 }]),
      ],
      anyone,
    );
    expect(line.choice).toMatchObject({ packGrams: 1000, totalInr: 100 });
  });

  it('buys at most 6 packs of one product', () => {
    const line = matchLine(
      need('Rice', 2000),
      [product('Rice', [{ quantityDescription: '200 g', offerPrice: 20 }])],
      anyone,
    );
    expect(line).toMatchObject({
      status: 'not_available',
      notes: ['No pack size covers 2000 g within 6 packs.'],
    });
  });

  it('eggs in pieces are 50 g each; pieces with no known weight stay "please check"', () => {
    const eggs = matchLine(
      need('Egg', 600, { category: 'egg', localNames: ['Eggs'] }),
      [product('Farm Fresh Eggs', [{ quantityDescription: '6 pieces', offerPrice: 48 }])],
      anyone,
    );
    expect(eggs).toMatchObject({ status: 'matched', choice: { packGrams: 300, count: 2 } });
    const bananas = matchLine(
      need('Banana', 500, { category: 'fruit' }),
      [product('Banana', [{ quantityDescription: '4 Pieces', offerPrice: 40 }])],
      anyone,
    );
    expect(bananas.status).toBe('check');
    expect(bananas.notes[0]).toMatch(/does not show the weight/);
    expect(bananas.choice?.totalGrams).toBeUndefined();
  });

  it('pieces with an estimated weight are added, and say how much is extra', () => {
    const banana = need('Banana', 120, { category: 'fruit', gramsPerPiece: 100 });
    const line = matchLine(
      banana,
      [product('Baby Banana (Keli)', [{ quantityDescription: '4 Pieces', offerPrice: 25 }])],
      anyone,
    );
    // Small pieces: 4 x 100 g x 0.6 = 240 g.
    expect(line).toMatchObject({
      status: 'matched',
      notes: [],
      choice: { count: 1, totalGrams: 240, extraGrams: 120, approxWeight: true, smallVariety: true },
    });
    expect(line.choice?.shortGrams).toBeUndefined();
  });

  it('buys 2 when 1 piece is too small, and takes a normal size before a small one', () => {
    const cauliflower = need('Cauliflower', 420, { category: 'vegetable', gramsPerPiece: 500 });
    const small = product('Small Cauliflower (Chhota Phulkobi)', [
      { quantityDescription: '1 Piece', offerPrice: 21 },
    ]);
    expect(matchLine(cauliflower, [small], anyone)).toMatchObject({
      status: 'matched',
      choice: { count: 2, totalInr: 42, totalGrams: 600, extraGrams: 180 },
    });
    const normal = product('Cauliflower', [{ quantityDescription: '1 Piece', offerPrice: 45 }]);
    expect(matchLine(cauliflower, [small, normal], anyone).choice).toMatchObject({
      productName: 'Cauliflower',
      count: 1,
      smallVariety: false,
    });
  });

  it('an estimated weight that is a little short is "please check", with the shortage', () => {
    const line = matchLine(
      need('Spinach', 270, { category: 'vegetable', gramsPerBunch: 250 }),
      [product('Spinach (Palak)', [{ quantityDescription: '1 Bunch', offerPrice: 25, maxQuantity: 1 }])],
      anyone,
    );
    expect(line).toMatchObject({ status: 'check', notes: [], choice: { totalGrams: 250, shortGrams: 20 } });
  });

  it('an allergy or unclear veg mark still needs a check, even when the amount is enough', () => {
    const line = matchLine(
      need('Banana', 120, { category: 'fruit', gramsPerPiece: 100 }),
      [product('Banana', [{ quantityDescription: '2 Pieces', vegClassifier: undefined }])],
      { dietType: 'veg', allergens: [] },
    );
    expect(line).toMatchObject({ status: 'check', choice: { totalGrams: 200, extraGrams: 80 } });
  });

  it('only fresh food has small varieties', () => {
    const fresh = { name: 'Potato', localNames: [], category: 'vegetable' as const };
    expect(isSmallVariety(fresh, 'Baby Potato')).toBe(true);
    expect(isSmallVariety(fresh, 'Potato')).toBe(false);
    expect(isSmallVariety({ ...fresh, name: 'Baby Corn' }, 'Baby Corn')).toBe(false);
    expect(isSmallVariety({ ...fresh, name: 'Rice', category: 'grain' }, 'Baby Rice Cereal')).toBe(false);
  });

  it('out-of-stock products and products that break diet or allergy rules are never chosen', () => {
    const paneer = need('Paneer', 200, { category: 'dairy' });
    const products = [
      product('Paneer', [
        { quantityDescription: '200 g', offerPrice: 50, isInStockAndAvailable: false },
      ]),
      product('Paneer', [
        { quantityDescription: '200 g', offerPrice: 60, vegClassifier: 'NONVEG' },
      ]),
      product('Paneer', [{ quantityDescription: '200 g', offerPrice: 90 }]),
    ];
    expect(matchLine(paneer, products, { dietType: 'veg', allergens: [] }).choice).toMatchObject({
      unitPriceInr: 90,
    });
    expect(matchLine(paneer, products, { dietType: 'veg', allergens: ['milk'] }).status).toBe(
      'not_available',
    );
  });

  it('"baby" is a type word', () => {
    expect(extraTypeWords({ name: 'Potato', localNames: [] }, 'Baby Potato')).toEqual(['baby']);
  });
});

describe('searchAndMatch', () => {
  const curd: MatchFood = {
    foodId: 'c',
    name: 'Curd',
    localNames: ['Dahi'],
    category: 'dairy',
    toBuyGrams: 400,
  };
  const anyone: MatchUser = { dietType: 'nonveg', allergens: [] };

  it('searches other names only when the first search has no valid match', async () => {
    const queries: string[] = [];
    const found = await searchAndMatch(curd, anyone, async (q) => {
      queries.push(q);
      return [product('Fresh Curd', [{ quantityDescription: '400 g' }])];
    });
    expect(found.status).toBe('matched');
    expect(queries).toEqual(['Curd']);

    queries.length = 0;
    const viaDahi = await searchAndMatch(curd, anyone, async (q) => {
      queries.push(q);
      return q === 'Dahi'
        ? [product('Masti Dahi', [{ quantityDescription: '400 g' }])]
        : [product('Curd Rice Mix Instant', [{ isInStockAndAvailable: false }])];
    });
    expect(queries).toEqual(['Curd', 'Dahi']);
    expect(viaDahi).toMatchObject({ status: 'matched', choice: { productName: 'Masti Dahi' } });
  });

  it('other-name results still go through the diet and allergy checks', async () => {
    const line = await searchAndMatch(curd, { dietType: 'vegan', allergens: [] }, async (q) =>
      q === 'Dahi' ? [product('Masti Dahi', [{}])] : [],
    );
    expect(line.status).toBe('not_available');
  });

  it('a failed first search throws; a failed other-name search throws only if nothing else matched', async () => {
    await expect(
      searchAndMatch(curd, anyone, async () => Promise.reject(new Error('down'))),
    ).rejects.toThrow('down');
    await expect(
      searchAndMatch(curd, anyone, async (q) =>
        q === 'Dahi' ? Promise.reject(new Error('down')) : [],
      ),
    ).rejects.toThrow('down');
  });
});

describe('names and veg field', () => {
  it('matches the food name or a local name, word by word', () => {
    expect(nameMatches(toorDal, 'Tata Sampann Unpolished Toor Dal')).toBe(true);
    expect(nameMatches(toorDal, 'Organic Arhar Dal')).toBe(true);
    expect(nameMatches(toorDal, 'Moong Dal')).toBe(false);
  });

  it('treats anything not clearly veg, egg or non-veg as unknown', () => {
    expect([
      vegKind('VEG'),
      vegKind('Non-Veg'),
      vegKind('egg'),
      vegKind(undefined),
      vegKind('V'),
    ]).toEqual(['veg', 'nonveg', 'egg', 'unknown', 'unknown']);
  });
});

describe('matchLine', () => {
  it('picks the cheapest in-stock packs that cover the amount', () => {
    const line = matchLine(
      toorDal,
      [
        product('Brand A Toor Dal', [
          { quantityDescription: '1 kg', offerPrice: 150 },
          { quantityDescription: '500 g', offerPrice: 70 },
        ]),
        product('Brand B Toor Dal', [{ quantityDescription: '2 kg', offerPrice: 260 }]),
      ],
      veg,
    );
    // 1,400 g: 3 x 500 g = Rs 210 beats 2 x 1 kg = Rs 300 and 1 x 2 kg = Rs 260.
    expect(line.status).toBe('matched');
    expect(line.choice).toMatchObject({
      packGrams: 500,
      count: 3,
      totalInr: 210,
      unitPriceInr: 70,
    });
    expect(line.notes).toEqual([]);
  });

  it('skips out-of-stock products and says so when nothing else is left', () => {
    const line = matchLine(
      toorDal,
      [
        product('Toor Dal', [{ isInStockAndAvailable: false }]),
        product('Toor Dal', [{}], { inStock: false }),
      ],
      veg,
    );
    expect(line).toMatchObject({ status: 'not_available', notes: ['Out of stock right now.'] });
    expect(matchLine(toorDal, [], veg)).toMatchObject({
      status: 'not_available',
      notes: ['Not available on Instamart.'],
    });
  });

  it('skips a product that would need more packs than Swiggy allows', () => {
    const line = matchLine(
      toorDal,
      [
        product('Toor Dal', [{ quantityDescription: '200 g', offerPrice: 20, maxQuantity: 5 }]),
        product('Toor Dal', [{ offerPrice: 160 }]),
      ],
      veg,
    );
    expect(line.choice).toMatchObject({ count: 2, unitPriceInr: 160 });
  });

  it('prefers a sure product to a cheaper one that needs a check', () => {
    const line = matchLine(
      toorDal,
      [
        product('Toor Dal Khichdi Mix', [{ offerPrice: 50 }]),
        product('Toor Dal', [{ offerPrice: 120 }]),
      ],
      veg,
    );
    expect(line).toMatchObject({ status: 'matched', choice: { unitPriceInr: 120 } });
  });

  it('only unsure products: "please check", with the reasons', () => {
    const line = matchLine(
      toorDal,
      [product('Toor Dal', [{ quantityDescription: '6 pieces', offerPrice: 90 }])],
      veg,
    );
    expect(line.status).toBe('check');
    expect(line.notes[0]).toMatch(/does not show the weight/);
    const oil = matchLine(
      { ...toorDal, name: 'Mustard Oil', localNames: [], category: 'fat_oil' },
      [product('Mustard Oil', [{ quantityDescription: '1 L' }])],
      veg,
    );
    expect(oil).toMatchObject({
      status: 'check',
      notes: ['Sold by volume, so the weight is a guess.'],
    });
    expect(oil.choice?.totalGrams).toBeUndefined();
  });

  it('a missing or unknown veg field is "please check" for veg and Jain users, not for others', () => {
    const unknown = [product('Toor Dal', [{ vegClassifier: undefined }])];
    expect(matchLine(toorDal, unknown, veg)).toMatchObject({
      status: 'check',
      notes: ['Swiggy does not say if this is veg. Check the pack.'],
    });
    expect(
      matchLine(toorDal, [product('Toor Dal', [{ vegClassifier: 'unclear' }])], {
        dietType: 'jain',
        allergens: [],
      }).status,
    ).toBe('check');
    expect(matchLine(toorDal, unknown, { dietType: 'nonveg', allergens: [] }).status).toBe(
      'matched',
    );
  });

  it('never picks a product that breaks the diet', () => {
    const paneer: MatchFood = {
      foodId: 'f2',
      name: 'Paneer',
      localNames: [],
      category: 'dairy',
      toBuyGrams: 400,
    };
    expect(
      matchLine(paneer, [product('Paneer', [{ vegClassifier: 'NONVEG' }])], veg),
    ).toMatchObject({
      status: 'not_available',
      notes: ['Only products that do not fit your diet or allergies were found.'],
    });
    expect(
      matchLine(paneer, [product('Paneer', [{}])], { dietType: 'vegan', allergens: [] }).status,
    ).toBe('not_available');
    expect(matchLine(paneer, [product('Paneer', [{ vegClassifier: 'EGG' }])], veg).status).toBe(
      'not_available',
    );
    const potato: MatchFood = {
      foodId: 'f3',
      name: 'Potato',
      localNames: [],
      category: 'vegetable',
      toBuyGrams: 500,
    };
    expect(
      matchLine(potato, [product('Potato', [{}])], { dietType: 'jain', allergens: [] }).status,
    ).toBe('not_available');
  });

  it('allergies: a product naming the allergen is never picked; packaged food is "please check"', () => {
    const milkAllergy: MatchUser = { dietType: 'veg', allergens: ['milk'] };
    const atta: MatchFood = {
      foodId: 'f4',
      name: 'Wheat Atta',
      localNames: [],
      category: 'grain',
      toBuyGrams: 1000,
    };
    expect(
      matchLine(atta, [product('Wheat Atta with Milk Solids', [{}])], milkAllergy).status,
    ).toBe('not_available');
    expect(matchLine(atta, [product('Wheat Atta', [{}])], milkAllergy)).toMatchObject({
      status: 'check',
      notes: ['Check the ingredients for your allergies.'],
    });
    const tomato: MatchFood = {
      foodId: 'f5',
      name: 'Tomato',
      localNames: [],
      category: 'vegetable',
      toBuyGrams: 500,
    };
    expect(
      matchLine(tomato, [product('Tomato', [{ quantityDescription: '500 g' }])], milkAllergy)
        .status,
    ).toBe('matched');
  });
});

describe('type words', () => {
  const rice: MatchFood = {
    foodId: 'r',
    name: 'Rice',
    localNames: ['Chawal'],
    category: 'grain',
    toBuyGrams: 1000,
  };
  const anyone: MatchUser = { dietType: 'nonveg', allergens: [] };

  it('finds type words the item does not have', () => {
    expect(extraTypeWords(rice, 'Ponni Boiled Rice')).toEqual(['boiled']);
    expect(extraTypeWords(rice, 'Daawat Ready to Eat Rice')).toEqual(['ready to eat']);
    expect(extraTypeWords(rice, 'Sona Masoori Rice')).toEqual([]);
    expect(extraTypeWords({ name: 'Brown Rice', localNames: [] }, 'Organic Brown Rice')).toEqual(
      [],
    );
  });

  it('prefers a plain match to a cheaper typed one', () => {
    const line = matchLine(
      rice,
      [
        product('Ponni Boiled Rice', [{ offerPrice: 60 }]),
        product('Basmati Rice', [{ offerPrice: 70 }]),
        product('Sona Masoori Rice', [{ offerPrice: 90 }]),
      ],
      anyone,
    );
    expect(line).toMatchObject({ status: 'matched', choice: { productName: 'Sona Masoori Rice' } });
  });

  it.each([
    'Ponni Boiled Rice',
    'Brown Rice',
    'Basmati Rice',
    'Broken Rice',
    'Flavoured Rice',
    'Instant Rice',
    'Ready to Eat Rice',
  ])('only "%s" exists: please check', (name) => {
    const line = matchLine(rice, [product(name, [{}])], anyone);
    expect(line.status).toBe('check');
    expect(line.notes[0]).toMatch(/Different type/);
  });
});

describe('mapWithLimit', () => {
  it('runs at most the limit at once and keeps the order', async () => {
    let now = 0;
    let most = 0;
    const out = await mapWithLimit([1, 2, 3, 4, 5, 6, 7], 3, async (x) => {
      now += 1;
      most = Math.max(most, now);
      await new Promise((r) => setTimeout(r, 5));
      now -= 1;
      return x * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14]);
    expect(most).toBe(3);
  });
});
