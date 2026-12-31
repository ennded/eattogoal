/**
 * Jain safety guard. A food whose NAME matches this list can never be Jain-safe,
 * even if somebody set its `jainSafe` flag to true by mistake.
 *
 * The list: onion (also shallots, spring onions, leeks and chives), garlic, potato, sweet potato, carrot, beetroot, radish, ginger,
 * turmeric root, yam, arbi, mushroom, brinjal (many seeds), honey. Each entry also has common Indian names.
 */
interface JainRule {
  label: string;
  /** The food name matches this: it is a root vegetable or an onion/garlic. */
  match: RegExp;
  /** ...unless it also matches this (for example dry ginger, or nigella "onion seed"). */
  except?: RegExp;
}

export const JAIN_EXCLUDED_FOODS: readonly JainRule[] = [
  { label: 'onion', match: /\bonions?\b|\bpyaaz\b|\bpyaz\b|\bkanda\b|\bshallots?\b|\bscallions?\b|\bleeks?\b|\bchives?\b/, except: /onion seeds?|kalonji|nigella/ },
  { label: 'garlic', match: /\bgarlic\b|\blehsun\b|\blahsun\b|\blasun\b/ },
  { label: 'potato', match: /\bpotato(es)?\b|\baloo\b|\balu\b/ },
  { label: 'sweet potato', match: /sweet potato(es)?|\bshakarkand(i)?\b/ },
  { label: 'carrot', match: /\bcarrots?\b|\bgajar\b/ },
  { label: 'beetroot', match: /\bbeetroots?\b|\bbeets?\b|\bchukandar\b/ },
  { label: 'radish', match: /\bradish(es)?\b|\bmooli\b|\bdaikon\b/ },
  // Fresh ginger is out. Dry ginger (sonth) is allowed in Jain food.
  { label: 'ginger', match: /\bginger\b|\badrak\b|\baadrak\b/, except: /\bdry\b|\bdried\b|\bsonth\b|\bsaunth\b/ },
  // Fresh turmeric root only. Plain turmeric (haldi powder) is a normal Jain spice.
  { label: 'turmeric root', match: /fresh turmeric|raw turmeric|turmeric root|\bkachi haldi\b|\bamba haldi\b/ },
  { label: 'yam', match: /\byam\b|\bsuran\b|\bjimikand\b|elephant foot/ },
  { label: 'arbi', match: /\barbi\b|\barvi\b|\bcolocasia\b|\btaro\b/ },
  { label: 'mushroom', match: /\bmushrooms?\b|\bkhumb(i)?\b/ },
  { label: 'brinjal', match: /\bbrinjals?\b|\bbaingans?\b|\bbaigans?\b|\bvangi\b|\beggplants?\b|\baubergines?\b|\bbegun\b|\bvankaya\b|\bkathirikk?ai\b/ },
  { label: 'honey', match: /\bhoney\b|\bshahad\b/ },
];

/** The rule a food name breaks (for example 'onion'), or null when the name is fine. */
export function jainExclusionFor(foodName: string): string | null {
  const name = foodName.toLowerCase();
  for (const rule of JAIN_EXCLUDED_FOODS) {
    if (rule.match.test(name) && !(rule.except && rule.except.test(name))) return rule.label;
  }
  return null;
}

/** True when the food name is on the list (onion, garlic, a root vegetable, brinjal), so it can never be Jain-safe. */
export function isJainExcludedFood(foodName: string): boolean {
  return jainExclusionFor(foodName) !== null;
}
