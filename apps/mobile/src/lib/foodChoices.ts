import type { Allergen, RegionChoice, UserDietType } from '@eat2goal/shared';

/** The regions a user can pick. Someone who saved another one before keeps it until they pick again. */
export const REGIONS: Array<{ value: RegionChoice; label: string }> = [
  { value: 'north_indian', label: 'North Indian' },
  { value: 'south_indian', label: 'South Indian' },
  { value: 'maharashtrian', label: 'Maharashtrian' },
  { value: 'west_indian', label: 'West' },
  { value: 'east_indian', label: 'East & North-East' },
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

/** "Does not fit your Jain diet": the diet names inside a sentence. */
const DIET_IN_TEXT: Record<UserDietType, string> = { vegan: 'vegan', jain: 'Jain', veg: 'vegetarian', egg: 'eggetarian', nonveg: 'non-vegetarian' };
export const dietAlertText = (dietType: UserDietType) => `Does not fit your ${DIET_IN_TEXT[dietType]} diet`;

/** ['milk', 'soy'] -> "Milk, Soy" */
export const allergenText = (allergens: readonly Allergen[]) => allergens.map((a) => ALLERGEN_LABELS[a]).join(', ');
