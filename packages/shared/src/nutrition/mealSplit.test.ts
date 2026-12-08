import { describe, it, expect } from 'vitest';
import { mealSplit } from './mealSplit.js';

describe('mealSplit', () => {
  it('splits calories and protein across meals so they sum exactly to the total', () => {
    const targets = { calories: 2820, protein: 115, fat: 78, carbs: 414 };
    const result = mealSplit(targets);

    const totalCalories =
      result.breakfast.calories +
      result.lunch.calories +
      result.snack.calories +
      result.dinner.calories;
    const totalProtein =
      result.breakfast.protein +
      result.lunch.protein +
      result.snack.protein +
      result.dinner.protein;

    expect(totalCalories).toBe(targets.calories);
    expect(totalProtein).toBe(targets.protein);
  });

  it('gives breakfast 25% of calories and 25% of protein', () => {
    const targets = { calories: 2000, protein: 100, fat: 50, carbs: 300 };
    const result = mealSplit(targets);
    expect(result.breakfast.calories).toBe(500);
    expect(result.breakfast.protein).toBe(25);
  });

  it('gives lunch 35% of calories and 30% of protein', () => {
    const targets = { calories: 2000, protein: 100, fat: 50, carbs: 300 };
    const result = mealSplit(targets);
    expect(result.lunch.calories).toBe(700);
    expect(result.lunch.protein).toBe(30);
  });

  it('gives snack 10% of calories and 15% of protein', () => {
    const targets = { calories: 2000, protein: 100, fat: 50, carbs: 300 };
    const result = mealSplit(targets);
    expect(result.snack.calories).toBe(200);
    expect(result.snack.protein).toBe(15);
  });

  it('gives dinner the remaining 30% of calories and 30% of protein', () => {
    const targets = { calories: 2000, protein: 100, fat: 50, carbs: 300 };
    const result = mealSplit(targets);
    expect(result.dinner.calories).toBe(600);
    expect(result.dinner.protein).toBe(30);
  });
});
