import { describe, expect, it } from 'vitest';
import type { Allergen } from '../schemas/enums.js';
import type { RecipeSeasonings, SeasoningId } from '../schemas/seasonings.js';
import { shownFoodName } from '../schemas/food.js';
import { foodAllergens } from './allergens.js';
import { adaptForAllergies, leaveOutText, stepsWithout } from './leaveOut.js';

const masala = (...ids: string[]): RecipeSeasonings => ids.map((id) => ({ id: id.replace('?', '') as SeasoningId, sure: !id.endsWith('?') }));
const adapt = (allergies: Allergen[], seasonings: RecipeSeasonings, foods: Allergen[] = [], steps: string[] = []) =>
  adaptForAllergies({ foodAllergens: foods, seasonings, steps }, allergies);

describe('a dish made without hing or mustard seeds', () => {
  it('is safe when that is the only source, also when nobody is sure it is in the dish', () => {
    expect(adapt(['gluten'], masala('hing', 'mustard_seeds'))).toMatchObject({ leaveOut: ['hing'], allergens: ['mustard'] });
    expect(adapt(['gluten'], masala('hing?'))).toMatchObject({ leaveOut: ['hing'], allergens: [] });
    expect(adapt(['mustard'], masala('hing', 'mustard_seeds'))).toMatchObject({ leaveOut: ['mustard_seeds'], allergens: ['gluten'] });
    expect(adapt(['gluten', 'mustard'], masala('hing', 'mustard_seeds'))).toMatchObject({ leaveOut: ['hing', 'mustard_seeds'], allergens: [] });
  });

  it('leaves out nothing for a user without that allergy', () => {
    expect(adapt([], masala('hing', 'mustard_seeds'))).toMatchObject({ leaveOut: [], allergens: ['gluten', 'mustard'] });
    expect(adapt(['milk', 'soy'], masala('hing', 'mustard_seeds')).leaveOut).toEqual([]);
  });

  it.each<[string, Allergen, RecipeSeasonings, Allergen[]]>([
    ['atta, rava or oats', 'gluten', masala('hing'), ['gluten']],
    ['sambar powder', 'gluten', masala('hing', 'sambar_powder'), []],
    ['chaat masala that may be there', 'gluten', masala('hing', 'chaat_masala?'), []],
    ['goda masala', 'gluten', masala('hing', 'goda_masala'), []],
    ['mustard oil', 'mustard', masala('mustard_seeds'), ['mustard']],
    ['sambar powder', 'mustard', masala('mustard_seeds', 'sambar_powder'), []],
    ['goda masala that may be there', 'mustard', masala('mustard_seeds', 'goda_masala?'), []],
    ['masala that is not recorded', 'gluten', null, []],
    ['masala that is not recorded', 'mustard', null, []],
  ])('stays blocked with %s (%s)', (_, allergy, seasonings, foods) => {
    const dish = adapt([allergy], seasonings, foods);
    expect(dish.allergens).toContain(allergy);
    expect(dish.leaveOut).toEqual([]);
  });

  it('with two allergies, both must be solved', () => {
    const dish = adapt(['gluten', 'mustard'], masala('hing', 'mustard_seeds'), ['gluten']);
    expect(dish.leaveOut).toEqual([]);
    expect(dish.allergens).toEqual(['gluten', 'mustard']);
    expect(adapt(['gluten', 'milk'], masala('hing'), ['milk']).leaveOut).toEqual([]);
  });

  it('says it in plain words', () => {
    expect(leaveOutText(['hing'])).toBe('Make this without hing');
    expect(leaveOutText(['mustard_seeds'])).toBe('Make this without mustard seeds');
    expect(leaveOutText(['hing', 'mustard_seeds'])).toBe('Make this without hing and mustard seeds');
  });
});

describe('cooking steps', () => {
  it.each([
    ['Add cumin, hing and turmeric.', 'Add cumin and turmeric.'],
    ['Add cumin and a pinch of hing.', 'Add cumin.'],
    ['Add a pinch of hing (asafoetida) and chilli.', 'Add chilli.'],
    ['Heat oil, add hing, cumin and curry leaves.', 'Heat oil, add cumin and curry leaves.'],
    ['Heat oil. Add ½ tsp hing. Add the dal.', 'Heat oil. Add the dal.'],
    ['Sprinkle hing over the dal, then cover.', 'Cover.'],
    ['Add cumin and hing', 'Add cumin'], // no full stop
  ])('without hing: %s', (step, expected) => {
    expect(stepsWithout([step], ['hing'])).toEqual([expected]);
  });

  it.each([
    ['Heat oil, add mustard seeds and let them splutter.', 'Heat oil.'],
    ['Heat oil and add the mustard seeds until they pop.', 'Heat oil.'],
    ['Heat oil, add mustard seeds, cumin and curry leaves.', 'Heat oil, add cumin and curry leaves.'],
    ['When the mustard seeds splutter, add the onion.', 'Add the onion.'],
    ['Heat oil. Add black mustard seeds (rai). Let them splutter.', 'Heat oil.'],
    ['Temper with cumin and mustard seeds and let them splutter.', 'Temper with cumin and let them splutter.'],
  ])('without mustard seeds: %s', (step, expected) => {
    expect(stepsWithout([step], ['mustard_seeds'])).toEqual([expected]);
  });

  it('drops a step that has nothing else, takes out both, and does not touch other steps', () => {
    expect(stepsWithout(['Boil the dal, then mash it.', 'Add a pinch of hing.', 'Serve hot.'], ['hing'])).toEqual(['Boil the dal, then mash it.', 'Serve hot.']);
    expect(stepsWithout(['Heat oil, add mustard seeds, hing and curry leaves.'], ['hing', 'mustard_seeds'])).toEqual(['Heat oil, add curry leaves.']);
    expect(stepsWithout([], ['hing'])).toEqual([]);
  });

  it('blocks the dish when a step cannot be changed with certainty', () => {
    const odd = ['Bloom until the hing smells right and the oil shimmers.'];
    expect(stepsWithout(odd, ['hing'])).toBeNull();
    expect(adapt(['gluten'], masala('hing'), [], odd)).toMatchObject({ leaveOut: [], allergens: ['gluten'], steps: odd });
  });

  it('blocks the dish when the steps name another source', () => {
    for (const step of ['Serve with roti.', 'Dust with atta.', 'Thicken with wheat flour.']) expect(adapt(['gluten'], masala('hing'), [], [step]).allergens, step).toContain('gluten');
    expect(adapt(['mustard'], masala('mustard_seeds'), [], ['Fry in mustard oil.']).leaveOut).toEqual([]);
    // Also when the masala list forgot it
    expect(adapt(['gluten'], masala(), [], ['Add a pinch of hing.']).allergens).toContain('gluten');
    for (const step of ['Crackle the rai in hot oil.', 'Add mohri and curry leaves.']) expect(adapt(['mustard'], masala(), [], [step]).allergens, step).toContain('mustard');
  });

  it('never leaves the word in a dish that is offered', () => {
    const verbs = ['Add', 'Heat oil, add', 'Temper the dal with', 'Mix the besan with', 'Heat ghee and fry'];
    const lists = ['hing', 'hing and cumin', 'cumin, hing and salt', 'cumin and hing', 'a pinch of hing, salt and chilli', '1/4 tsp hing'];
    const ends = ['', ' and mix well', ' until fragrant', ', then add the dal', ' and let it sizzle'];
    for (const v of verbs) for (const l of lists) for (const e of ends) {
      const step = `${v} ${l}${e}.`;
      const dish = adapt(['gluten'], masala('hing'), [], [step]);
      if (dish.leaveOut.length > 0) expect(dish.steps.join(' '), step).not.toMatch(/hing\b/i);
      else expect(dish.allergens, step).toContain('gluten');
    }
  });
});

describe('oats', () => {
  const oats = { name: 'Oats', allergens: [] as Allergen[] };
  it('count as gluten unless the food is certified gluten-free', () => {
    expect(foodAllergens(oats)).toEqual(['gluten']);
    expect(foodAllergens({ ...oats, certifiedGlutenFree: false })).toEqual(['gluten']);
    expect(foodAllergens({ ...oats, allergens: ['gluten'], certifiedGlutenFree: true })).toEqual([]);
  });
  it('the mark cannot make other foods safe', () => {
    for (const name of ['Wheat Flour (Atta)', 'Rava', 'Oats and Wheat Bran']) expect(foodAllergens({ name, allergens: ['gluten'], certifiedGlutenFree: true })).toEqual(['gluten']);
    expect(foodAllergens({ name: 'Oats', allergens: ['gluten', 'milk'], certifiedGlutenFree: true })).toEqual(['milk']);
  });
  it('certified oats say so on the grocery list', () => {
    expect(shownFoodName({ name: 'Oats', certifiedGlutenFree: true })).toBe('Oats, certified gluten-free');
    expect(shownFoodName({ name: 'Oats' })).toBe('Oats');
    expect(shownFoodName({ name: 'Rice', displayName: 'Chawal (Rice)', certifiedGlutenFree: true })).toBe('Chawal (Rice)');
  });
});
