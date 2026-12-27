import type { FoodCategory } from '../schemas/enums.js';

interface NamedFood {
  name: string;
  category?: FoodCategory;
}

const CURD = /\bcurd\b|\bdahi\b|yogh?urt|buttermilk|\bchaas\b|\btaak\b/i;
const PULSE =
  /\bdals?\b|\bdhal\b|lentil|moong|masoor|toor|\btur\b|arhar|urad|chana|chickpea|chole|besan|gram flour|rajma|kidney bean|chawli|lobia|cowpea|\bpeas?\b|\bmatar\b|\bsoya?\b|soya?bean|tofu/i;

export const isCurdFood = ({ name }: NamedFood): boolean => CURD.test(name);

/** Dals, besan, whole pulses, peas, soya and tofu. The name is checked too, because tofu or besan may be in another category. */
export const isPulseFood = ({ name, category }: NamedFood): boolean => category === 'pulse' || PULSE.test(name);

/** Curd together with dal, besan or soya. Many Jains do not eat this, so such a dish is never Jain-safe. */
export function mixesCurdAndPulse(foods: readonly NamedFood[]): boolean {
  return foods.some(isCurdFood) && foods.some(isPulseFood);
}
