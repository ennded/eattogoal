import { useMemo, useState } from 'react';
import {
  computeRecipeNutrition,
  cookedToRawGrams,
  mealTypeSchema,
  rawToCookedGrams,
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
  /** The number as typed: raw or cooked grams, see `state`. */
  grams: number;
  state: 'raw' | 'cooked';
}

const EMPTY_ROW: IngredientRow = { foodId: '', grams: 0, state: 'raw' };

/** Cooked grams can only be typed for a food with a yield factor. Any other food is always raw. */
function isCooked(row: IngredientRow, food: Food | undefined): boolean {
  return row.state === 'cooked' && food?.yieldFactor !== undefined;
}

/** What is saved: always raw grams. */
function rawGramsOf(row: IngredientRow, food: Food | undefined): number {
  return isCooked(row, food) ? cookedToRawGrams(row.grams, food!.yieldFactor!) : row.grams;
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
  const [ingredients, setIngredients] = useState<IngredientRow[]>([EMPTY_ROW]);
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
    const validIngredients = ingredients
      .filter((row) => row.foodId && foodsById[row.foodId])
      .map((row) => ({ foodId: row.foodId, rawGrams: rawGramsOf(row, foodsById[row.foodId]) }));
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
    setIngredients((rows) => [...rows, EMPTY_ROW]);
  }

  function removeIngredientRow(index: number) {
    setIngredients((rows) => rows.filter((_, i) => i !== index));
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const validIngredients = ingredients
      .map((row) => ({ foodId: row.foodId, rawGrams: rawGramsOf(row, foodsById[row.foodId]) }))
      .filter((ingredient) => ingredient.foodId && ingredient.rawGrams > 0);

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
          Ingredients (grams per serving, saved as raw)
        </span>
        {ingredients.map((ingredient, index) => {
          const food = foodsById[ingredient.foodId];
          const cooked = isCooked(ingredient, food);
          return (
            <div key={index} className="flex flex-wrap items-center gap-2">
              <select
                value={ingredient.foodId}
                onChange={(event) => updateIngredient(index, { foodId: event.target.value })}
                className="flex-1 rounded-lg border border-line px-3 py-2 text-sm text-ink"
              >
                <option value="">Select a food</option>
                {foods.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={0}
                step="any"
                aria-label={`${cooked ? 'Cooked' : 'Raw'} grams for ingredient ${index + 1}`}
                value={ingredient.grams}
                onChange={(event) =>
                  updateIngredient(index, { grams: Number(event.target.value) })
                }
                className="w-24 rounded-lg border border-line px-3 py-2 text-sm text-ink"
              />
              <span className="text-xs text-ink-soft">g</span>
              {food?.yieldFactor !== undefined ? (
                <>
                  <select
                    aria-label={`Raw or cooked for ingredient ${index + 1}`}
                    value={ingredient.state}
                    onChange={(event) =>
                      updateIngredient(index, { state: event.target.value as IngredientRow['state'] })
                    }
                    className="rounded-lg border border-line px-2 py-2 text-sm text-ink"
                  >
                    <option value="raw">raw</option>
                    <option value="cooked">cooked</option>
                  </select>
                  <span className="text-xs text-ink-soft">
                    {cooked
                      ? `= ${rawGramsOf(ingredient, food)} g raw`
                      : `= ${rawToCookedGrams(ingredient.grams, food.yieldFactor)} g cooked`}
                  </span>
                </>
              ) : null}
              <button
                type="button"
                onClick={() => removeIngredientRow(index)}
                className="text-xs font-semibold text-danger"
              >
                Remove
              </button>
            </div>
          );
        })}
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
