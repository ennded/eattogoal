import { z } from 'zod';
import type { Allergen } from '../schemas/enums.js';
import { SEASONING_ALLERGENS, type RecipeSeasonings, type SeasoningId } from '../schemas/seasonings.js';
import { allergensFromName, seasoningAllergens } from './allergens.js';

/**
 * Tempering the cook adds separately, so a dish can be made without it. A ready-made mix (sambar powder, chaat masala,
 * goda masala) is not here: nobody can take the hing or mustard out of it.
 */
export const LEAVE_OUT = { hing: 'hing', mustard_seeds: 'mustard seeds' } as const satisfies Partial<Record<SeasoningId, string>>;
export type LeaveOutId = keyof typeof LEAVE_OUT;
export const leaveOutIdSchema = z.enum(Object.keys(LEAVE_OUT) as [LeaveOutId, ...LeaveOutId[]]);
export const LEAVE_OUT_IDS: readonly LeaveOutId[] = leaveOutIdSchema.options;

/** "Make this without hing and mustard seeds". Every screen uses this text. */
export const leaveOutText = (ids: readonly LeaveOutId[]): string => `Make this without ${ids.map((id) => LEAVE_OUT[id]).join(' and ')}`;

const NAMES: Record<LeaveOutId, string> = {
  hing: '(?:hing|heeng|asafoetida|asafetida)(?: powder)?(?: \\((?:hing|heeng|asafoetida|asafetida)\\))?',
  mustard_seeds: '(?:(?:whole|black|brown|yellow) )?(?:mustard seeds?|rai|mohri)(?: \\((?:rai|mohri|mustard seeds?)\\))?',
};
const AMOUNT =
  '(?:(?:the|some|a little) |(?:a |one |half a )?(?:small |big |generous )?(?:pinch(?:es)?|dash|teaspoon|tablespoon)(?: of)? |[\\d¼½¾⅓./-]+ ?(?:tsp|tbsp|teaspoons?|tablespoons?|g|pinch(?:es)?)?(?: of)? )?';
/** Words that start a new action, so "hing and let it sizzle" is not a list of two ingredients. */
const ACTION = '(?:let|allow|wait|cook|fry|saut[eé]|stir|mix|when|once|then|heat|add|put|pour|serve|cover|turn|simmer|roast|remove|lower|sprinkle|leave|temper|toss|boil|grind)\\b';
const ADDING = '(?:add|put|sprinkle|drop|stir|mix|fry|saut[eé]|roast|splutter|crackle|temper|season|finish|toss|heat|use)(?: in| on| over| with)?';
const POPPING = /splutter|crackl|sizzl|\bpop/i;
const OTHER_TEMPERING = /cumin|jeera|curry leaves|chill?i|fennel|fenugreek|methi|urad|chana dal|\bseeds?\b/i;
/** Bread is wheat unless the step says otherwise. */
const BREAD = /\b(?:roti|chapati|phulka|poli|paratha|naan|kulcha|puri|poori|pav|bread)s?\b/i;

/** What the cooking steps say is in the dish. Only gluten and mustard: the two allergies a dish can be changed for. */
function allergensFromSteps(steps: readonly string[]): Allergen[] {
  const text = steps.join(' ');
  const found = allergensFromName(text).filter((a) => a === 'gluten' || a === 'mustard');
  if (/\brai\b|\bmohri\b/i.test(text)) found.push('mustard');
  if (BREAD.test(text)) found.push('gluten');
  return [...new Set(found)];
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** One sentence without the item. '' when nothing is left of it. */
function sentenceWithout(sentence: string, name: string): string {
  const item = `${AMOUNT}\\b${name}`;
  const rx = (source: string) => new RegExp(source, 'gi');
  const end = /[.!?]$/.exec(sentence)?.[0] ?? '';
  const text = sentence
    .slice(0, sentence.length - end.length)
    // "When the mustard seeds splutter, add ..."
    .replace(rx(`^(?:when|once|after|as soon as) ${item}(?! and| or|,)[^,]*, `), '')
    // "cumin, hing and chilli", "cumin and hing"
    .replace(rx(`(?:,| and|, and| or) ${item}(?=,| and| or| to| in| into| on| over| until| till| for| with|$)`), '')
    // "hing and cumin", "hing, cumin and chilli"
    .replace(rx(`${item}(?: and| or|,) (?!${ACTION}|they\\b|it\\b)`), '')
    // Only the item was added: the whole action goes, with "and let them splutter".
    .replace(rx(`(?:^|, (?:and |then )*| and (?:then )?| then )${ADDING} ${item}(?:(?: and)? (?:let|allow|wait)[^,;]*| (?:until|till|to|for|in|into|on|over)\\b[^,;]*?(?=,| and |$))?`), '')
    .replace(/^(?:,? ?(?:and |then )+|, )/i, '')
    .trim();
  return text === '' ? '' : capital(text) + end;
}

/**
 * The cooking steps without these items. null: a step cannot be changed with certainty, so the dish must not be offered.
 */
export function stepsWithout(steps: readonly string[], ids: readonly LeaveOutId[]): string[] | null {
  const result: string[] = [];
  for (const step of steps) {
    let sentences = step.trim().split(/(?<=[.!?])\s+/);
    let changed = false;
    for (const id of ids) {
      const mention = new RegExp(`\\b${NAMES[id]}`, 'i');
      sentences = sentences.flatMap((sentence) => {
        if (!mention.test(sentence)) return [sentence];
        changed = true;
        const next = sentenceWithout(sentence, NAMES[id]);
        return next === '' ? [] : [next];
      });
    }
    if (!changed) {
      result.push(step);
      continue;
    }
    // "Let them splutter." has no meaning when nothing else in the step can splutter.
    if (!OTHER_TEMPERING.test(sentences.join(' '))) sentences = sentences.filter((s) => !(/^(?:let|allow|wait)\b/i.test(s) && POPPING.test(s)));
    const text = sentences.join(' ');
    const left = ids.some((id) => new RegExp(`\\b${NAMES[id]}`, 'i').test(text));
    const broken = /\b(?:and|with|of|the|a|some|add|then|or)\s*(?:[.,;!?]|$)|,\s*,|\(\s*\)|\b(?:(?:add|with|of) (?:let|allow|wait)|(?:add|and|with|of) (?:and|to|until|till))\b/i.test(text);
    if (left || broken || (POPPING.test(text) && !OTHER_TEMPERING.test(text))) return null;
    if (text !== '') result.push(text);
  }
  return steps.length > 0 && result.length === 0 ? null : result;
}

export interface AdaptInput {
  /** Allergens of the ingredients themselves, from the Food table and the food names. */
  foodAllergens: readonly Allergen[];
  seasonings: RecipeSeasonings;
  steps: readonly string[];
}

export interface AdaptedDish {
  /** What to leave out for this user. Empty: the dish is made as it is, or it cannot be made safe. */
  leaveOut: LeaveOutId[];
  /** The allergens that stay after leaving that out. The dish is safe only when none of the user's allergies is here. */
  allergens: Allergen[];
  steps: string[];
}

/**
 * Can this dish be made safe for these allergies by leaving out hing or whole mustard seeds? Only when that is the ONLY
 * source of the allergen. With atta, rava, mustard oil or a ready-made mix in the dish, or when the masala is not
 * recorded, the allergen stays and the dish stays blocked.
 */
export function adaptForAllergies({ foodAllergens, seasonings, steps }: AdaptInput, allergies: readonly Allergen[]): AdaptedDish {
  const all = seasoningAllergens(seasonings);
  const asIs: AdaptedDish = {
    leaveOut: [],
    allergens: [...new Set([...foodAllergens, ...all.contains, ...all.mayContain, ...allergensFromSteps(steps)])].sort(),
    steps: [...steps],
  };
  if (seasonings === null) return asIs;
  const leaveOut = LEAVE_OUT_IDS.filter((id) => seasonings.some((s) => s.id === id) && SEASONING_ALLERGENS[id].some((a) => allergies.includes(a)));
  if (leaveOut.length === 0) return asIs;

  const rest = seasoningAllergens(seasonings.filter((s) => !(leaveOut as SeasoningId[]).includes(s.id)));
  const changedSteps = stepsWithout(steps, leaveOut);
  if (changedSteps === null) return asIs;
  const allergens = [...new Set([...foodAllergens, ...rest.contains, ...rest.mayContain, ...allergensFromSteps(changedSteps)])].sort();
  // Leaving it out must make the dish safe. If another source stays, nothing is promised.
  if (allergens.some((a) => allergies.includes(a))) return asIs;
  return { leaveOut, allergens, steps: changedSteps };
}
