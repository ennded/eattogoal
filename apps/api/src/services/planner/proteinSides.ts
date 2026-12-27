import {
  DIET_TYPE_RANK,
  computeRecipeNutrition,
  type Allergen,
  type DietType,
  type FoodNutritionSource,
  type ProteinSide,
} from '@eat2goal/shared';
import { PortionMeasureModel } from '../../models/PortionMeasure.js';
import { computeCostPerServing } from '../../routes/admin/recipeComputation.js';

interface SideDefinition {
  foodName: string;
  label: string;
  /** One serving: a portion measure from the database, or a fixed weight. */
  serving: { measure: string } | { grams: number };
  /** Safety net: these always hold, even if the Food row was typed in wrongly. */
  minDietType: DietType;
  allergen: Allergen;
}

const SIDES: SideDefinition[] = [
  { foodName: 'Curd', label: '1 katori curd', serving: { measure: '1 katori' }, minDietType: 'veg', allergen: 'milk' },
  // Milk weighs about 1 g per ml
  { foodName: 'Milk', label: '1 cup milk', serving: { measure: '1 cup' }, minDietType: 'veg', allergen: 'milk' },
  // 2 eggs of 50 g
  { foodName: 'Egg', label: '2 eggs', serving: { grams: 100 }, minDietType: 'egg', allergen: 'egg' },
];

export const SIDE_FOOD_NAMES = SIDES.map((side) => side.foodName);

/**
 * The simple protein sides the planner may add. Numbers come from the Food, PortionMeasure and GroceryItem tables.
 * Who may eat them is decided by `sideFits` in the planner, with the same diet and allergy rules as recipes.
 */
export async function loadProteinSides(foods: Array<FoodNutritionSource & { id: string; displayName?: string }>): Promise<ProteinSide[]> {
  const measureNames = SIDES.flatMap((side) => ('measure' in side.serving ? [side.serving.measure] : []));
  const measures = await PortionMeasureModel.find({ name: { $in: measureNames } }).lean();
  const sides: ProteinSide[] = [];
  for (const { foodName, label, serving, minDietType, allergen } of SIDES) {
    const food = foods.find((f) => f.name === foodName);
    const measure = 'measure' in serving ? measures.find((m) => m.name === serving.measure) : undefined;
    const grams = 'grams' in serving ? serving.grams : (measure?.grams ?? measure?.ml);
    if (!food || !grams) continue; // not in the database: leave this side out

    const ingredients = [{ foodId: food.id, rawGrams: grams }];
    const computed = computeRecipeNutrition({ ingredients }, { [food.id]: food });
    sides.push({
      id: food.id,
      name: food.displayName ?? food.name,
      dietType: DIET_TYPE_RANK[computed.dietType] >= DIET_TYPE_RANK[minDietType] ? computed.dietType : minDietType,
      jainSafe: computed.jainSafe,
      allergens: [...new Set([...computed.allergens, allergen])],
      foodIds: [food.id],
      rawGrams: grams,
      nutrition: { kcal: computed.kcal, protein: computed.protein, carbs: computed.carbs, fat: computed.fat },
      costPerServing: await computeCostPerServing(ingredients),
      homeMeasure: label,
    });
  }
  return sides;
}
