import type { MainSideId, MealType, Region } from '@eat2goal/shared';

// What each home recipe is eaten with. Only a curry, dal or sabzi gets a side, and four egg, paneer and usal
// dishes that are also eaten with bread at breakfast.

/** One dish, whatever its state says. This wins over every other rule here. */
export const SIDE_FOR_DISH: Record<string, MainSideId> = {
  // Decided by the owner.
  Rajma: 'rice',
  'Moong Dal Tadka': 'rice',
  'Aloo Chokha': 'roti',
  'Moongachi Usali': 'poli',
};

/** Also a breakfast, with its roti or poli. `pairMeal` never gives these dal or curd. */
export const BREAD_BREAKFASTS = ['Anda Bhurji', 'Akuri', 'Paneer Bhurji', 'Moong or Matki Usal', 'Tofu Bhurji'];

/** Full meals, bread and rice dishes. They are never given a side. */
export const FULL_MEALS = [
  'Varan Bhaat', 'Masale Bhat', 'Thayir Sadam', 'Bisi Bele Bath', 'Chitranna', 'Ven Pongal', 'Bajre ki Khichdi', 'Tehri', 'Besan ki Masala Roti', 'Dal Peethi', 'Masala Oats', 'Quinoa Upma', 'Avocado Paratha',
];
/** Salads: a snack here, because a snack is one small dish. */
export const SALADS = ['Khamang Kakdi', 'Kosambari', 'Moong Sprouts Salad'];
/** Bread that is a side, not a dish of its own. */
export const SIDE_BREADS = ['Jowar Bhakri', 'Bajra Bhakri'];

/** Maharashtra eats all three, so each dish has its own. */
const MAHARASHTRA: Record<string, MainSideId> = {
  'Batatyachi Bhaji': 'poli', 'Vangi Batatyacha Rassa': 'bhakri', 'Gavran Kombdi Rassa': 'bhakri', 'Moong or Matki Usal': 'poli', 'Kadhi (Takachi Kadhi)': 'rice',
  Pithla: 'bhakri', Zunka: 'bhakri', 'Chawli Usal': 'poli', 'Akkha Masoor': 'bhakri', 'Masoor Palak': 'rice', 'Bharli Vangi': 'bhakri',
  'Dhobli Mirchi Peeth Perun': 'poli', 'Dodkyachi Bhaji': 'poli', 'Tomato Bhaji': 'poli',
};

/** Rice in the states that otherwise eat roti: kadhi and thin dals. */
const RICE_IN_ROTI_STATES = ['Gatte ki Kadhi', 'Rajasthani Kadhi', 'Gujarati Kadhi', 'Gujarati Dal'];

const ROTI_STATES = ['Punjab', 'Haryana', 'Rajasthan', 'Gujarat', 'Madhya Pradesh', 'Chhattisgarh', 'Uttar Pradesh', 'Uttarakhand', 'Delhi', 'Himachal Pradesh', 'All India (common)', 'Modern foods'];
const RICE_REGIONS = ['South', 'East', 'North-East'];
const RICE_STATES = ['Goa', 'Jammu and Kashmir'];

interface Dish {
  localName: string;
  state: string;
  region: string;
  meals: string[];
}

/** The side of a dish, or undefined when it is eaten by itself. Throws for a state without a rule: nothing is guessed. */
export function sideFor({ localName, state, region, meals }: Dish): MainSideId | undefined {
  if (FULL_MEALS.includes(localName) || SALADS.includes(localName) || !meals.some((m) => /^(lunch|dinner)/.test(m))) return undefined;
  const own = SIDE_FOR_DISH[localName];
  if (own) return own;
  if (state === 'Maharashtra') {
    const side = MAHARASHTRA[localName];
    if (!side) throw new Error(`${localName}: choose bhakri, poli or rice for this dish`);
    return side;
  }
  if (RICE_REGIONS.includes(region) || RICE_STATES.includes(state) || RICE_IN_ROTI_STATES.includes(localName)) return 'rice';
  if (ROTI_STATES.includes(state)) return 'roti';
  throw new Error(`${localName}: no side rule for ${state}`);
}

/** When the dish is planned. A dish with a side is for lunch and dinner only, except the `BREAD_BREAKFASTS`. */
export function mealTypesFor(dish: Dish): MealType[] {
  if (SALADS.includes(dish.localName)) return ['snack'];
  const written = (['breakfast', 'lunch', 'snack', 'dinner'] as const).filter((slot) => dish.meals.some((m) => m.startsWith(slot)));
  if (!sideFor(dish)) return written;
  return written.filter((slot) => slot === 'lunch' || slot === 'dinner' || (slot === 'breakfast' && BREAD_BREAKFASTS.includes(dish.localName)));
}

/**
 * The regions the app knows, so the dish scores for the right users. A user cannot pick Pan-Indian, Punjabi,
 * Gujarati or Bengali any more, but some have it saved, so the dishes that had such a region keep it.
 */
export function regionsFor({ state, region }: Pick<Dish, 'state' | 'region'>): Region[] {
  if (state === 'Maharashtra') return ['maharashtrian'];
  if (region === 'South') return ['south_indian'];
  if (state === 'Punjab') return ['north_indian', 'punjabi'];
  if (state === 'Rajasthan') return ['north_indian', 'west_indian'];
  if (state === 'Gujarat') return ['west_indian', 'gujarati'];
  if (state === 'Goa') return ['west_indian', 'pan_indian'];
  if (state === 'West Bengal') return ['east_indian', 'bengali'];
  if (region === 'East' || region === 'North-East') return ['east_indian', 'pan_indian'];
  if (region === 'North' || region === 'Central') return ['north_indian'];
  return ['pan_indian'];
}
