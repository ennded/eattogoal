import {
  calculateTargets,
  calorieRange,
  isInCalorieRange,
  macroTargets,
  mealSplit,
  proteinAddOnSchema,
  type ProteinAddOn,
  type Sex,
} from '@eat2goal/shared';
import type { IProfile, ITargets } from '../../models/Profile.js';

/** The targets with the user's calories. Protein stays the same, fat is 25% of the calories and carbs take the rest. */
export function withCalories(targets: ITargets, calories: number): ITargets {
  const base = targets.baseCalories ?? targets.calories;
  const { calcVersion, bmr, tdee, protein } = targets;
  return { calcVersion, bmr, tdee, ...macroTargets(calories, protein), ...(calories === base ? {} : { baseCalories: base }) };
}

/**
 * The targets for the answers as they are now. The user's own calorie change (for example +100) is kept only if it is
 * still within 10% and above the floor. Else it is removed, and `calorieChangeReset` tells the user.
 * undefined: an answer is missing.
 */
export function recalculateTargets(profile: IProfile): ITargets | undefined {
  const { age, sex, heightCm, weightKg, activityLevel, mainGoal } = profile;
  if (age == null || sex == null || heightCm == null || weightKg == null || activityLevel == null || mainGoal == null) return undefined;
  const { calcVersion, bmr, tdee, calories, protein, fat, carbs } = calculateTargets({
    age,
    sex: sex as Sex,
    heightCm,
    weightKg,
    activity: activityLevel as 'sitting' | 'light' | 'active' | 'very_active',
    mainGoal: mainGoal as 'lose' | 'gain' | 'build_muscle' | 'eat_healthy',
    // Only protein add-ons change the targets. Budget, quick meals and home style stay on the profile for the planner.
    addOns: (profile.addOns ?? []).filter((addOn): addOn is ProteinAddOn => proteinAddOnSchema.safeParse(addOn).success),
    indianAdjustment: false,
  });
  const fresh: ITargets = { calcVersion, bmr, tdee, calories, protein, fat, carbs };

  const old = profile.targets;
  const change = old?.baseCalories === undefined ? 0 : old.calories - old.baseCalories;
  if (change === 0) return old?.calorieChangeReset ? { ...fresh, calorieChangeReset: true } : fresh;
  const wanted = calories + change;
  return isInCalorieRange(wanted, calorieRange(calories, sex as Sex)) ? withCalories(fresh, wanted) : { ...fresh, calorieChangeReset: true };
}

/** GET /profile/targets and PUT /profile/calories. */
export function toTargetsDto(targets: ITargets, sex: string | undefined) {
  const { calcVersion, bmr, tdee, calories, protein, fat, carbs } = targets;
  return {
    targets: { calcVersion, bmr, tdee, calories, protein, fat, carbs },
    mealSplit: mealSplit({ calories, protein, fat, carbs }),
    ...(sex ? { calorieRange: calorieRange(targets.baseCalories ?? calories, sex as Sex) } : {}),
    ...(targets.calorieChangeReset ? { calorieChangeReset: true } : {}),
  };
}
