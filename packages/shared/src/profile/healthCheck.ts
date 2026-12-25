import { z } from 'zod';
import type { Sex } from '../nutrition/schema.js';

/**
 * One yes/no for the whole list below. PRIVACY: we never ask for, send or save which condition it is.
 * Strict, so a client that still sends single conditions is refused.
 */
export const healthCheckSchema = z.strictObject({ anyApply: z.boolean() });
export type HealthCheck = z.infer<typeof healthCheckSchema>;

/** Returns true if none of the medical exclusions are present. */
export function isEligible(answers: HealthCheck): boolean {
  return !answers.anyApply;
}

const CONDITIONS = [
  { key: 'pregnant_or_breastfeeding', label: 'Pregnant or breastfeeding', hiddenForMale: true },
  { key: 'pcos', label: 'PCOS', hiddenForMale: true },
  { key: 'kidney_or_liver', label: 'Kidney or liver disease', hiddenForMale: false },
  { key: 'diabetes_or_insulin', label: 'Diabetes, or using insulin', hiddenForMale: false },
  { key: 'high_cholesterol', label: 'High cholesterol', hiddenForMale: false },
  { key: 'eating_disorder', label: 'Eating disorder, now or in the past', hiddenForMale: false },
] as const;

export interface HealthCondition {
  key: (typeof CONDITIONS)[number]['key'];
  label: string;
}

/**
 * The conditions to list on the health check. Only "male" hides pregnancy, breastfeeding and PCOS.
 * Everyone else, and anyone whose gender is not known, sees the full list: showing too much is safer than too little.
 */
export function healthConditionsFor(sex: Sex | null | undefined): HealthCondition[] {
  return CONDITIONS.filter((c) => sex !== 'male' || !c.hiddenForMale).map(({ key, label }) => ({ key, label }));
}
