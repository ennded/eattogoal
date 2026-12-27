import { LARGE_WEEKLY_CHANGE_KG, bodySchema } from '@eat2goal/shared';

/** "71.5" or "71,5" to 71.5. Undefined: not a weight we can use. The limits are the ones of About you. */
export function parseKg(typed: string): number | undefined {
  const words = typed.trim().replace(',', '.');
  if (!/^\d{2,3}(\.\d?)?$/.test(words)) return undefined;
  const parsed = bodySchema.shape.weightKg.safeParse(Number(words));
  return parsed.success ? parsed.data : undefined;
}

export const formatKg = (kg: number) => String(Math.round(kg * 10) / 10);

/** More than 2 kg from the last weight is often a typing mistake, so we ask once. */
export const isBigChange = (before: number | null | undefined, after: number) => before != null && Math.abs(after - before) > LARGE_WEEKLY_CHANGE_KG;
