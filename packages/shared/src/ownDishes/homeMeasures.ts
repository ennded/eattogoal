import { z } from 'zod';

// Kitchen amounts for the user's own dishes. Only with a weight that has a source: never guess one.

/** Smallest things first, then cups and spoons. "small", "medium" and "large" are one piece of that size. */
export const HOME_UNITS = ['piece', 'small', 'medium', 'large', 'clove', 'floret', 'bunch', 'cup', 'tbsp', 'tsp'] as const;
export type HomeUnit = (typeof HOME_UNITS)[number];
export const amountUnitSchema = z.enum(['g', ...HOME_UNITS]);
export type AmountUnit = z.infer<typeof amountUnitSchema>;

/**
 * Raw grams of one measure, from USDA FoodData Central. The same numbers are in apps/api/data/usdaWeights.json, with the
 * USDA ids, and a test there keeps the two equal. Left out on purpose: our own kitchen estimates, and weights of a food
 * that is only close (whole beans for a split dal). Those foods are entered in grams.
 */
export const HOME_MEASURES: Readonly<Record<string, Partial<Record<HomeUnit, number>>>> = {
  Onion: { small: 70, medium: 110, large: 150, cup: 160, tbsp: 10 },
  Shallots: { tbsp: 10 },
  Potato: { small: 170, cup: 150 },
  Tomato: { small: 91, medium: 123, large: 182, cup: 180 },
  'Tomato Puree': { cup: 250 },
  Garlic: { clove: 3, tsp: 2.8 },
  Ginger: { tsp: 2 },
  Brinjal: { cup: 82 },
  Spinach: { bunch: 340, cup: 30 },
  Cabbage: { small: 714, medium: 908, large: 1248, cup: 89 },
  Cauliflower: { floret: 13, cup: 107 },
  Carrot: { small: 50, medium: 61, large: 72, cup: 128 },
  Capsicum: { small: 74, medium: 119, large: 164, cup: 149 },
  Cucumber: { small: 158, medium: 201, large: 280, cup: 133 },
  'Green Beans': { cup: 100 },
  'Green Peas': { cup: 145 },
  Okra: { cup: 100 },
  'Bottle Gourd': { cup: 116 },
  Drumstick: { cup: 100 },
  'Knol Khol': { cup: 135 },
  'Amaranth Leaves': { cup: 28 },
  'Mint Leaves': { tbsp: 5.7 },
  'Sweet Corn': { small: 73, medium: 102, large: 143 },
  'Lemon Juice': { piece: 48, cup: 244 },
  Tamarind: { cup: 120 },
  Coconut: { cup: 80 },
  'Coconut Milk': { cup: 226, tbsp: 15 },
  Rice: { cup: 185 },
  Poha: { cup: 120 },
  'Rice Flour': { cup: 158 },
  'Wheat Flour (Atta)': { cup: 120 },
  'Besan (Gram Flour)': { cup: 92 },
  'Jowar Flour': { cup: 121 },
  'Moong (Whole Green)': { cup: 207 },
  'Moong Sprouts': { cup: 104 },
  'Masoor (Whole)': { cup: 192 },
  'Urad (Whole Black)': { cup: 207 },
  'Chickpeas (Chana)': { cup: 200 },
  Rajma: { cup: 184 },
  Chawli: { cup: 167 },
  Peanuts: { cup: 146 },
  Cashews: { piece: 1.6, cup: 137, tbsp: 8.6 },
  'Poppy Seeds': { tbsp: 8.8, tsp: 2.8 },
  Sugar: { cup: 200, tsp: 4.2 },
  'Sunflower Oil': { cup: 218, tbsp: 13.6, tsp: 4.5 },
  'Mustard Oil': { cup: 218, tbsp: 14, tsp: 4.5 },
  'Peanut Oil': { cup: 216, tbsp: 13.5, tsp: 4.5 },
  'Sesame Oil': { cup: 218, tbsp: 13.6, tsp: 4.5 },
  'Coconut Oil': { cup: 218, tbsp: 13.6, tsp: 4.5 },
  Ghee: { cup: 205, tbsp: 12.8 },
  Butter: { cup: 227, tbsp: 14.2 },
  Milk: { cup: 244 },
  Curd: { cup: 245 },
  Cream: { cup: 240, tbsp: 15 },
  Egg: { piece: 50, small: 38, medium: 44, large: 50 },
  Oats: { cup: 80 },
  Banana: { small: 101, medium: 118, large: 136, cup: 150 },
  Avocado: { piece: 201, cup: 150 },
  Quinoa: { cup: 170 },
  'Peanut Butter': { tbsp: 16, cup: 258 },
  Almonds: { piece: 1.2, cup: 143 },
  Walnuts: { cup: 100 },
  Pistachios: { piece: 0.7, cup: 123 },
  'Flax Seed Powder': { tbsp: 7, tsp: 2.5 },
  Dates: { piece: 7.1, cup: 147 },
  'Whole Wheat Bread': { piece: 32 },
  'Olive Oil': { tsp: 4.5, tbsp: 13.5, cup: 216 },
  'Orange Juice': { cup: 248 },
  'Apple Juice': { cup: 248 },
};

export interface HomeMeasure {
  unit: HomeUnit;
  grams: number;
}

/** What one food can be measured in, next to grams. Empty: grams only. `foodName` is the name in the Food table. */
export function homeMeasuresOf(foodName: string): HomeMeasure[] {
  const known = Object.hasOwn(HOME_MEASURES, foodName) ? HOME_MEASURES[foodName]! : {};
  return HOME_UNITS.flatMap((unit) => (known[unit] === undefined ? [] : [{ unit, grams: known[unit] }]));
}

/** Raw grams of an amount. null: there is no source for this measure of this food. */
export function amountToGrams(amount: number, unit: AmountUnit, foodName: string): number | null {
  if (!(amount > 0)) return null;
  if (unit === 'g') return amount;
  const measure = homeMeasuresOf(foodName).find((m) => m.unit === unit);
  return measure ? amount * measure.grams : null;
}
