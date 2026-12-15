import { z } from 'zod';

export const healthCheckSchema = z.object({
  isPregnant: z.boolean(),
  isBreastfeeding: z.boolean(),
  hasKidneyDisease: z.boolean(),
  hasLiverDisease: z.boolean(),
  hasDiabetesType1: z.boolean(),
  hasDiabetesType2: z.boolean(),
  usesInsulin: z.boolean(),
  hasHighCholesterol: z.boolean(),
  hasPcos: z.boolean(),
  hasEatingDisorder: z.boolean(),
});
export type HealthCheck = z.infer<typeof healthCheckSchema>;

/** Returns true if none of the medical exclusions are present. */
export function isEligible(answers: HealthCheck): boolean {
  return !(
    answers.isPregnant ||
    answers.isBreastfeeding ||
    answers.hasKidneyDisease ||
    answers.hasLiverDisease ||
    answers.hasDiabetesType1 ||
    answers.hasDiabetesType2 ||
    answers.usesInsulin ||
    answers.hasHighCholesterol ||
    answers.hasPcos ||
    answers.hasEatingDisorder
  );
}
