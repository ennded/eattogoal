/**
 * Unit conversion. Inside the app every food amount is in grams; ml are only for packs sold by volume.
 * densityGPerMl is the food's grams in 1 ml (milk 1.03, mustard oil 0.921).
 */

/** An egg is counted as about 50 g (raw, without shell weight differences). */
export const GRAMS_PER_EGG = 50;

function checkDensity(densityGPerMl: number): void {
  if (!(densityGPerMl > 0)) throw new RangeError('densityGPerMl must be above 0');
}

/** 1000 g milk / 1.03 = 970.9 ml. */
export function gramsToMl(grams: number, densityGPerMl: number): number {
  checkDensity(densityGPerMl);
  return Math.round((grams / densityGPerMl) * 10) / 10;
}

/** 500 ml milk x 1.03 = 515 g. */
export function mlToGrams(ml: number, densityGPerMl: number): number {
  checkDensity(densityGPerMl);
  return Math.round(ml * densityGPerMl * 10) / 10;
}
