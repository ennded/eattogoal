import { useMemo, useState } from 'react';
import {
  computeRecipeNutrition,
  mealTypeSchema,
  recipeStyleSchema,
  regionSchema,
  type Food,
  type FoodNutritionSource,
  type MealType,
  type PortionMeasure,
  type Region,
  type RecipeInput,
  type RecipeStyle,
} from '@eat2goal/shared';
import { Button } from '../../components/Button';

const MEAL_TYPES = mealTypeSchema.options;
const REGIONS = regionSchema.options;
const STYLES = recipeStyleSchema.options;

interface IngredientRow {
  foodId: string;
  rawGrams: number;
}

function ChipToggle<T extends string>({
  options,
  selected,
  onToggle,
}: {
  options: readonly T[];
  selected: T[];
  onToggle: (value: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((option) => {
        const active = selected.includes(option);
        return (
          <button
            key={option}
            type="button"
            onClick={() => onToggle(option)}
            className={`h-9 rounded-full px-3.5 text-sm font-semibold capitalize ${
              active ? 'bg-primary text-white' : 'border border-line bg-card text-ink'
            }`}
          >
            {option.replace('_', ' ')}
          </button>
        );
      })}
    </div>
  );
}

function toggleInList<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

export interface RecipeBuilderProps {
  foods: Food[];
  portionMeasures: PortionMeasure[];
  onSubmit: (input: RecipeInput) => void;
  isSubmitting: boolean;
}

export function RecipeBuilder({
  foods,
  portionMeasures,
  onSubmit,
  isSubmitting,
}: RecipeBuilderProps) {
  const [name, setName] = useState('');
  const [ingredients, setIngredients] = useState<IngredientRow[]>([{ foodId: '', rawGrams: 0 }]);
  const [mealTypes, setMealTypes] = useState<MealType[]>([]);
  const [regions, setRegions] = useState<Region[]>([]);
  const [styles, setStyles] = useState<RecipeStyle[]>([]);
  const [tags, setTags] = useState('');
  const [portionMeasureId, setPortionMeasureId] = useState('');
  const [quantity, setQuantity] = useState(1);

  const foodsById = useMemo(() => {
    const map: Record<string, Food> = {};
    for (const food of foods) map[food.id] = food;
    return map;
  }, [foods]);

  const livePreview = useMemo(() => {
    const validIngredients = ingredients.filter(
      (ingredient) => ingredient.foodId && foodsById[ingredient.foodId],
    );
    if (validIngredients.length === 0) return null;
    return computeRecipeNutrition(
      { ingredients: validIngredients },
      foodsById as Record<string, FoodNutritionSource>,
    );
  }, [ingredients, foodsById]);

  function updateIngredient(index: number, patch: Partial<IngredientRow>) {
    setIngredients((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  function addIngredientRow() {
    setIngredients((rows) => [...rows, { foodId: '', rawGrams: 0 }]);
  }

  function removeIngredientRow(index: number) {
    setIngredients((rows) => rows.filter((_, i) => i !== index));
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const validIngredients = ingredients.filter(
      (ingredient) => ingredient.foodId && ingredient.rawGrams > 0,
    );

    onSubmit({
      name,
      ingredients: validIngredients,
      mealTypes,
      regions,
      styles,
      tags: tags
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
      servingMeasure: { portionMeasureId, quantity },
      status: 'draft',
    });
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-4 rounded-card border border-line bg-card p-5"
    >
      <h2 className="text-lg font-bold text-ink">Build a recipe</h2>

      <label className="flex flex-col gap-1 text-sm text-ink-soft">
        Name
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
          className="rounded-lg border border-line px-3 py-2 text-ink"
          placeholder="e.g. Paneer bhurji with 2 rotis"
        />
      </label>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold text-ink-soft">
          Ingredients (raw grams per serving)
        </span>
        {ingredients.map((ingredient, index) => (
          <div key={index} className="flex items-center gap-2">
            <select
              value={ingredient.foodId}
              onChange={(event) => updateIngredient(index, { foodId: event.target.value })}
              className="flex-1 rounded-lg border border-line px-3 py-2 text-sm text-ink"
            >
              <option value="">Select a food</option>
              {foods.map((food) => (
                <option key={food.id} value={food.id}>
                  {food.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={0}
              step="any"
              aria-label={`Raw grams for ingredient ${index + 1}`}
              value={ingredient.rawGrams}
              onChange={(event) =>
                updateIngredient(index, { rawGrams: Number(event.target.value) })
              }
              className="w-24 rounded-lg border border-line px-3 py-2 text-sm text-ink"
            />
            <span className="text-xs text-ink-soft">g</span>
            <button
              type="button"
              onClick={() => removeIngredientRow(index)}
              className="text-xs font-semibold text-danger"
            >
              Remove
            </button>
          </div>
        ))}
        <Button type="button" variant="text" onClick={addIngredientRow}>
          + Add ingredient
        </Button>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold text-ink-soft">Meal types</span>
        <ChipToggle
          options={MEAL_TYPES}
          selected={mealTypes}
          onToggle={(value) => setMealTypes((list) => toggleInList(list, value))}
        />
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold text-ink-soft">Regions</span>
        <ChipToggle
          options={REGIONS}
          selected={regions}
          onToggle={(value) => setRegions((list) => toggleInList(list, value))}
        />
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold text-ink-soft">Styles</span>
        <ChipToggle
          options={STYLES}
          selected={styles}
          onToggle={(value) => setStyles((list) => toggleInList(list, value))}
        />
      </div>

      <label className="flex flex-col gap-1 text-sm text-ink-soft">
        Tags (comma separated)
        <input
          value={tags}
          onChange={(event) => setTags(event.target.value)}
          className="rounded-lg border border-line px-3 py-2 text-ink"
          placeholder="high-protein, quick"
        />
      </label>

      <div className="flex items-end gap-3">
        <label className="flex flex-1 flex-col gap-1 text-sm text-ink-soft">
          Serving measure
          <select
            value={portionMeasureId}
            onChange={(event) => setPortionMeasureId(event.target.value)}
            required
            className="rounded-lg border border-line px-3 py-2 text-sm text-ink"
          >
            <option value="">Select a measure</option>
            {portionMeasures.map((measure) => (
              <option key={measure.id} value={measure.id}>
                {measure.name}
                {measure.measured ? '' : ' [MEASURE]'}
              </option>
            ))}
          </select>
        </label>
        <label className="flex w-24 flex-col gap-1 text-sm text-ink-soft">
          Quantity
          <input
            type="number"
            min={0}
            step="any"
            value={quantity}
            onChange={(event) => setQuantity(Number(event.target.value))}
            className="rounded-lg border border-line px-3 py-2 text-ink"
          />
        </label>
      </div>

      <div
        data-testid="live-nutrition-preview"
        className="rounded-xl bg-primary-tint p-4 text-sm text-ink"
      >
        {livePreview ? (
          <>
            <span className="font-bold">{livePreview.kcal} kcal</span> · {livePreview.protein}g
            protein · {livePreview.carbs}g carbs · {livePreview.fat}g fat · {livePreview.fibre}g
            fibre · <span className="capitalize">{livePreview.dietType}</span>
          </>
        ) : (
          'Pick at least one food to see live nutrition.'
        )}
      </div>

      <Button type="submit" variant="primary" disabled={isSubmitting}>
        {isSubmitting ? 'Saving…' : 'Save recipe as draft'}
      </Button>
    </form>
  );
}
