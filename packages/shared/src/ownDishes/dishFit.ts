import { foodAllergens } from '../nutrition/allergens.js';
import type { FoodNutritionSource } from '../nutrition/computeRecipeNutrition.js';
import { mixesCurdAndPulse } from '../nutrition/curdAndPulse.js';
import { isJainExcludedFood } from '../nutrition/jainGuard.js';
import { adaptForAllergies } from '../nutrition/leaveOut.js';
import { dietFits } from '../planner/filter.js';
import { DIET_TYPE_RANK, type Allergen, type DietType, type UserDietType } from '../schemas/enums.js';
import { SEASONINGS_WITH_ONION_OR_GARLIC, SEASONING_ALLERGENS, type RecipeSeasoning } from '../schemas/seasonings.js';
import { masalaQuestionOf } from './masala.js';
import type { DishFit } from './schema.js';

export interface FitFood extends FoodNutritionSource {
  id: string;
  /** What the user sees. */
  shownName: string;
}

/** The reasons, for one masala question each. A mix that is in there for sure wins from one that may be. */
function causes(seasonings: readonly RecipeSeasoning[]): DishFit['allergies'][number]['masala'] {
  const found = new Map<ReturnType<typeof masalaQuestionOf>, 'yes' | 'unsure'>();
  for (const { id, sure } of seasonings) {
    const question = masalaQuestionOf(id);
    if (sure || !found.has(question)) found.set(question, sure ? 'yes' : 'unsure');
  }
  return [...found].map(([question, answer]) => ({ question, answer }));
}

/**
 * May this user eat the dish? The same rules as the planner (`adaptForAllergies`, `dietFits`, "I avoid"), but with the food
 * or the masala answer that causes each problem, so the app can say what to change.
 */
export function dishFit(
  dish: { foods: readonly FitFood[]; seasonings: readonly RecipeSeasoning[]; dietType: DietType; jainSafe: boolean },
  user: { allergens: readonly Allergen[]; dietType: UserDietType | undefined; avoidFoodIds: readonly string[] },
): DishFit {
  const { foods, seasonings } = dish;
  const names = (wrong: (food: FitFood) => boolean) => foods.filter(wrong).map((f) => f.shownName);
  const adapted = adaptForAllergies({ foodAllergens: foods.flatMap(foodAllergens), seasonings: [...seasonings], steps: [] }, user.allergens);
  const allergies = user.allergens
    .filter((allergen) => adapted.allergens.includes(allergen))
    .map((allergen) => ({
      allergen,
      foods: names((food) => foodAllergens(food).includes(allergen)),
      masala: causes(seasonings.filter((s) => (SEASONING_ALLERGENS[s.id] as readonly Allergen[]).includes(allergen))),
    }));

  const { dietType } = user;
  const isJain = dietType === 'jain';
  const maxRank = dietType === undefined ? DIET_TYPE_RANK.nonveg : DIET_TYPE_RANK[isJain ? 'veg' : dietType];
  const diet =
    dietType === undefined || dietFits(dish, { dietType })
      ? null
      : {
          dietType,
          foods: names((food) => DIET_TYPE_RANK[food.dietType] > maxRank || (isJain && (!food.jainSafe || isJainExcludedFood(food.name)))),
          masala: isJain ? causes(seasonings.filter((s) => SEASONINGS_WITH_ONION_OR_GARLIC.includes(s.id))) : [],
          curdWithPulse: isJain && mixesCurdAndPulse([...foods]),
        };
  const avoided = names((food) => user.avoidFoodIds.includes(food.id));
  return { blocked: allergies.length > 0 || diet !== null || avoided.length > 0, leaveOut: adapted.leaveOut, allergies, diet, avoided };
}
