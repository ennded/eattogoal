import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { FoodModel } from '../models/Food.js';
import { clearMongoCollections, startMongoMemory, stopMongoMemory } from '../test/mongoMemory.js';
import { addPieceWeights } from './addPieceWeights.js';

beforeAll(startMongoMemory, 300_000);
afterEach(clearMongoCollections);
afterAll(stopMongoMemory);

const food = (name: string, extra = {}) => ({
  name,
  category: 'fruit' as const,
  per100g: { kcal: 89, protein: 1.1, carbs: 23, fat: 0.3, fibre: 2.6 },
  dietType: 'vegan' as const,
  ...extra,
});

describe('addPieceWeights', () => {
  const rows = [{ name: 'Banana', gramsPerPiece: 100 }, { name: 'Tomato', gramsPerPiece: 80 }, { name: 'Kiwi', gramsPerPiece: 70 }, { name: 'Rice' }];

  it('without apply it saves nothing', async () => {
    await FoodModel.create(food('Banana'));
    expect((await addPieceWeights(rows, false))[0]).toBe('Banana gramsPerPiece: would be set to 100 g');
    expect((await FoodModel.findOne({ name: 'Banana' }))?.gramsPerPiece).toBeUndefined();
  });

  it('fills only empty weights, and changes nothing else', async () => {
    await FoodModel.create([food('Banana', { source: 'Mine' }), food('Tomato', { gramsPerPiece: 95 })]);
    expect(await addPieceWeights(rows, true)).toEqual([
      'Banana gramsPerPiece: set to 100 g',
      'Tomato gramsPerPiece: already 95 g, kept',
      'Kiwi gramsPerPiece: food not found, skipped',
    ]);
    expect(await FoodModel.findOne({ name: 'Banana' })).toMatchObject({ gramsPerPiece: 100, source: 'Mine' });
    expect((await FoodModel.findOne({ name: 'Tomato' }))?.gramsPerPiece).toBe(95);
    expect(await FoodModel.countDocuments()).toBe(2);
  });
});
