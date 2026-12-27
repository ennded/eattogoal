import type { Allergen, RegionChoice } from '@eat2goal/shared';

/** The regions a user can pick. Someone who saved another one before keeps it until they pick again. */
export const REGIONS: Array<{ value: RegionChoice; label: string }> = [
  { value: 'north_indian', label: 'North Indian' },
  { value: 'south_indian', label: 'South Indian' },
  { value: 'maharashtrian', label: 'Maharashtrian' },
];

export const ALLERGEN_LABELS: Record<Allergen, string> = {
  milk: 'Milk',
  egg: 'Egg',
  peanut: 'Peanut',
  tree_nut: 'Tree nuts',
  soy: 'Soy',
  gluten: 'Gluten',
  sesame: 'Sesame',
  fish: 'Fish',
  shellfish: 'Shellfish',
  mustard: 'Mustard',
};

/** ['milk', 'soy'] -> "Milk, Soy" */
export const allergenText = (allergens: readonly Allergen[]) => allergens.map((a) => ALLERGEN_LABELS[a]).join(', ');
