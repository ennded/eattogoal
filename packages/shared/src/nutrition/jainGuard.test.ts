import { describe, expect, it } from 'vitest';
import { JAIN_EXCLUDED_FOODS, isJainExcludedFood, jainExclusionFor } from './jainGuard.js';

describe('isJainExcludedFood: foods that can never be Jain-safe', () => {
  it.each([
    ['Onion', 'onion'],
    ['Red onions', 'onion'],
    ['Spring Onion', 'onion'],
    ['Shallots', 'onion'],
    ['Pearl onions', 'onion'],
    ['Scallion', 'onion'],
    ['Leek', 'onion'],
    ['Garlic', 'garlic'],
    ['Lahsun', 'garlic'],
    ['Ginger-garlic paste', 'garlic'],
    ['Ginger-chilli paste', 'ginger'],
    ['Garlic paste', 'garlic'],
    ['Potato', 'potato'],
    ['Aloo (boiled)', 'potato'],
    ['Sweet Potato', 'potato'], // also caught by the potato rule
    ['Shakarkand', 'sweet potato'],
    ['Carrot', 'carrot'],
    ['Gajar', 'carrot'],
    ['Beetroot', 'beetroot'],
    ['Radish', 'radish'],
    ['Mooli', 'radish'],
    ['Ginger', 'ginger'],
    ['Fresh ginger', 'ginger'],
    ['Adrak', 'ginger'],
    ['Fresh turmeric', 'turmeric root'],
    ['Turmeric root', 'turmeric root'],
    ['Kachi haldi', 'turmeric root'],
    ['Yam', 'yam'],
    ['Suran (elephant foot yam)', 'yam'],
    ['Arbi', 'arbi'],
    ['Colocasia', 'arbi'],
    ['Taro root', 'arbi'],
    ['Mushroom', 'mushroom'],
    ['Button mushrooms', 'mushroom'],
    ['Khumb', 'mushroom'],
    ['Brinjal', 'brinjal'], // many seeds
    ['Baingan', 'brinjal'],
    ['Small brinjals', 'brinjal'],
    ['Honey', 'honey'],
    ['Shahad', 'honey'],
  ])('%s is excluded (%s)', (name) => {
    expect(isJainExcludedFood(name)).toBe(true);
    expect(jainExclusionFor(name)).not.toBeNull();
  });

  it('says which rule matched', () => {
    expect(jainExclusionFor('Onion')).toBe('onion');
    expect(jainExclusionFor('Shakarkand')).toBe('sweet potato');
    expect(jainExclusionFor('Fresh turmeric')).toBe('turmeric root');
    expect(jainExclusionFor('Button mushroom')).toBe('mushroom');
    expect(jainExclusionFor('Wild honey')).toBe('honey');
  });

  it('ignores upper and lower case', () => {
    expect(isJainExcludedFood('ONION')).toBe(true);
    expect(isJainExcludedFood('gArLiC')).toBe(true);
  });
});

describe('isJainExcludedFood: foods that stay allowed', () => {
  it.each([
    'Rice',
    'Wheat Flour (Atta)',
    'Toor Dal',
    'Moong Dal',
    'Chickpeas (Chana)',
    'Paneer',
    'Curd',
    'Ghee',
    'Tomato',
    'Spinach',
    'Cauliflower',
    'Banana',
    'Turmeric powder', // haldi powder is a normal Jain spice
    'Turmeric',
    'Dry ginger powder', // sonth
    'Sonth',
    'Onion seeds (kalonji)', // nigella, not an onion
    'Cumin',
    'Asafoetida (hing)',
    'Capsicum',
    'Jaggery', // a normal Jain sweetener
    'Sugar',
  ])('%s is not excluded', (name) => {
    expect(isJainExcludedFood(name)).toBe(false);
    expect(jainExclusionFor(name)).toBeNull();
  });

  it('does not match part of a longer word (yam inside another word)', () => {
    expect(isJainExcludedFood('Kayamkulam banana')).toBe(false);
  });
});

describe('the list', () => {
  it('has every item you asked for', () => {
    const labels = JAIN_EXCLUDED_FOODS.map((r) => r.label);
    for (const wanted of ['onion', 'garlic', 'potato', 'sweet potato', 'carrot', 'beetroot', 'radish', 'ginger', 'turmeric root', 'yam', 'arbi', 'mushroom', 'honey']) {
      expect(labels).toContain(wanted);
    }
  });
});
