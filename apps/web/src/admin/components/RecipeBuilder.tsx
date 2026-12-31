import { useMemo, useState } from 'react';
import {
  MAX_RECIPE_STEPS,
  MAX_RECIPE_STEP_LENGTH,
  SEASONING_ALLERGENS,
  computeRecipeNutrition,
  cookMinutesSchema,
  cookedToRawGrams,
  mealTypeSchema,
  rawToCookedGrams,
  recipeStyleSchema,
  regionSchema,
  seasoningIdSchema,
  type Food,
  type FoodNutritionSource,
  type MealType,
  type PortionMeasure,
  type Recipe,
  type Region,
  type RecipeInput,
  type RecipeSeasonings,
  type RecipeStyle,
} from '@eat2goal/shared';
import { Button } from '../../components/Button';

const MEAL_TYPES = mealTypeSchema.options;
const REGIONS = regionSchema.options;
/** Regions whose id is not a good label. */
const REGION_LABELS = { west_indian: 'West', east_indian: 'East & North-East' };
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
  labels,
  selected,
  onToggle,
}: {
  options: readonly T[];
  /** For options that need another text than their id. */
  labels?: Partial<Record<T, string>>;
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
            {labels?.[option] ?? option.replace('_', ' ')}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Masala and tempering that can hide an allergen. "Not recorded" is not the same as "none": the app then treats the
 * recipe as having every allergen that masala can hide.
 */
function SeasoningsEditor({ value, onChange }: { value: RecipeSeasonings; onChange: (value: RecipeSeasonings) => void }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-semibold text-ink-soft">Masala that can hide an allergen</legend>
      <label className="flex items-center gap-2 text-sm text-ink">
        <input type="checkbox" checked={value !== null} onChange={(event) => onChange(event.target.checked ? [] : null)} />
        I checked the masala of this dish
      </label>
      {value === null ? (
        <p className="text-sm text-ink-soft">Not recorded yet, so the recipe counts as having mustard, sesame and gluten.</p>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {seasoningIdSchema.options.map((id) => {
            const saved = value.find((s) => s.id === id);
            const name = id.replaceAll('_', ' ');
            return (
              <label key={id} className="flex flex-col gap-1 text-sm text-ink-soft">
                <span className="capitalize">
                  {name} ({SEASONING_ALLERGENS[id].join(', ')})
                </span>
                <select
                  aria-label={name}
                  value={saved ? (saved.sure ? 'yes' : 'maybe') : 'no'}
                  onChange={(event) => {
                    const rest = value.filter((s) => s.id !== id);
                    onChange(event.target.value === 'no' ? rest : [...rest, { id, sure: event.target.value === 'yes' }]);
                  }}
                  className="rounded-lg border border-line px-2 py-2 text-ink"
                >
                  <option value="no">Not in the dish</option>
                  <option value="yes">In the dish</option>
                  <option value="maybe">Not sure</option>
                </select>
              </label>
            );
          })}
        </div>
      )}
    </fieldset>
  );
}

function toggleInList<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

/** Moves one item up (-1) or down (+1). */
function move<T>(list: T[], index: number, by: -1 | 1): T[] {
  const to = index + by;
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[index], next[to]] = [next[to]!, next[index]!];
  return next;
}

/** The cooking time field: empty means not known. Otherwise a whole number of minutes, 1 to 600, as the API allows. */
function parseCookMinutes(text: string): { ok: true; value: number | null } | { ok: false } {
  if (text.trim() === '') return { ok: true, value: null };
  const result = cookMinutesSchema.safeParse(Number(text));
  return result.success && /^\d+$/.test(text.trim()) ? { ok: true, value: result.data } : { ok: false };
}

/** Steps in order: add, edit, remove and move up or down. At most 20, 500 characters each (the API limits). */
function StepsEditor({ steps, onChange }: { steps: string[]; onChange: (steps: string[]) => void }) {
  const full = steps.length >= MAX_RECIPE_STEPS;
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-semibold text-ink-soft">
        How to make it ({steps.length} of {MAX_RECIPE_STEPS} steps)
      </span>
      {steps.length === 0 ? (
        <p className="text-sm text-ink-soft">No steps yet. Users see &quot;Steps coming soon&quot;.</p>
      ) : null}
      <ol className="flex flex-col gap-2">
        {steps.map((step, index) => (
          <li key={index} className="flex items-start gap-2">
            <span className="w-5 pt-2 text-sm font-bold text-primary">{index + 1}</span>
            <div className="flex flex-1 flex-col gap-1">
              <textarea
                aria-label={`Step ${index + 1}`}
                value={step}
                maxLength={MAX_RECIPE_STEP_LENGTH}
                rows={2}
                onChange={(event) => onChange(steps.map((s, i) => (i === index ? event.target.value : s)))}
                className="rounded-lg border border-line px-3 py-2 text-sm text-ink"
              />
              <span className="text-xs text-ink-soft">
                {step.length} / {MAX_RECIPE_STEP_LENGTH}
              </span>
            </div>
            <div className="flex flex-col gap-1">
              <button
                type="button"
                aria-label={`Move step ${index + 1} up`}
                disabled={index === 0}
                onClick={() => onChange(move(steps, index, -1))}
                className="h-8 rounded-lg border border-line px-2 text-xs font-semibold text-ink disabled:opacity-40"
              >
                Up
              </button>
              <button
                type="button"
                aria-label={`Move step ${index + 1} down`}
                disabled={index === steps.length - 1}
                onClick={() => onChange(move(steps, index, 1))}
                className="h-8 rounded-lg border border-line px-2 text-xs font-semibold text-ink disabled:opacity-40"
              >
                Down
              </button>
            </div>
            <button
              type="button"
              aria-label={`Remove step ${index + 1}`}
              onClick={() => onChange(steps.filter((_, i) => i !== index))}
              className="pt-2 text-xs font-semibold text-danger"
            >
              Remove
            </button>
          </li>
        ))}
      </ol>
      <Button type="button" variant="text" onClick={() => onChange([...steps, ''])} disabled={full}>
        {full ? `Most steps allowed: ${MAX_RECIPE_STEPS}` : '+ Add step'}
      </Button>
    </div>
  );
}

export interface RecipeBuilderProps {
  foods: Food[];
  portionMeasures: PortionMeasure[];
  onSubmit: (input: RecipeInput) => void;
  isSubmitting: boolean;
  /** Edit mode: the saved recipe, loaded into the form. */
  initial?: Recipe;
  onCancel?: () => void;
}

export function RecipeBuilder({
  foods,
  portionMeasures,
  onSubmit,
  isSubmitting,
  initial,
  onCancel,
}: RecipeBuilderProps) {
  const [name, setName] = useState(initial?.name ?? '');
  const [ingredients, setIngredients] = useState<IngredientRow[]>(
    initial ? initial.ingredients.map((i) => ({ foodId: i.foodId, grams: i.rawGrams, state: 'raw' })) : [EMPTY_ROW],
  );
  const [mealTypes, setMealTypes] = useState<MealType[]>(initial?.mealTypes ?? []);
  const [regions, setRegions] = useState<Region[]>(initial?.regions ?? []);
  const [styles, setStyles] = useState<RecipeStyle[]>(initial?.styles ?? []);
  const [tags, setTags] = useState(initial?.tags.join(', ') ?? '');
  const [portionMeasureId, setPortionMeasureId] = useState(initial?.servingMeasure.portionMeasureId ?? '');
  const [quantity, setQuantity] = useState(initial?.servingMeasure.quantity ?? 1);
  const [steps, setSteps] = useState<string[]>(initial?.steps ?? []);
  const [cookMinutes, setCookMinutes] = useState(initial?.cookMinutes != null ? String(initial.cookMinutes) : '');
  const [seasonings, setSeasonings] = useState<RecipeSeasonings>(initial?.seasonings ?? null);
  const [formError, setFormError] = useState<string | null>(null);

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
      { ingredients: validIngredients, seasonings },
      foodsById as Record<string, FoodNutritionSource>,
    );
  }, [ingredients, foodsById, seasonings]);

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
    const time = parseCookMinutes(cookMinutes);
    if (!time.ok) {
      setFormError('Cooking time must be a whole number of minutes, from 1 to 600. Leave it empty if not known.');
      return;
    }
    // Empty step boxes are left out. Remove every step and clear the time to clear them on purpose.
    const savedSteps = steps.map((step) => step.trim()).filter(Boolean);
    setFormError(null);
    const validIngredients = ingredients
      .map((row) => ({ foodId: row.foodId, rawGrams: rawGramsOf(row, foodsById[row.foodId]) }))
      // An optional food of a home recipe is saved with 0 g: it must stay, because its allergens count.
      .filter(({ foodId, rawGrams }) => foodId && (rawGrams > 0 || initial?.ingredients.some((i) => i.foodId === foodId && i.rawGrams === 0)));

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
      steps: savedSteps,
      cookMinutes: time.value,
      seasonings,
    });
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-4 rounded-card border border-line bg-card p-5"
    >
      <h2 className="text-lg font-bold text-ink">{initial ? `Edit ${initial.name}` : 'Build a recipe'}</h2>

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
                    {option.displayName ?? option.name}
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
          labels={REGION_LABELS}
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

      <SeasoningsEditor value={seasonings} onChange={setSeasonings} />

      <StepsEditor steps={steps} onChange={setSteps} />

      <label className="flex w-48 flex-col gap-1 text-sm text-ink-soft">
        Cooking time (minutes)
        <input
          type="number"
          min={1}
          max={600}
          step={1}
          inputMode="numeric"
          value={cookMinutes}
          onChange={(event) => setCookMinutes(event.target.value)}
          placeholder="Not known"
          className="rounded-lg border border-line px-3 py-2 text-ink"
        />
      </label>

      <div
        data-testid="live-nutrition-preview"
        className="rounded-xl bg-primary-tint p-4 text-sm text-ink"
      >
        {livePreview ? (
          <>
            <span className="font-bold">{livePreview.kcal} kcal</span> · {livePreview.protein}g
            protein · {livePreview.carbs}g carbs · {livePreview.fat}g fat · {livePreview.fibre}g
            fibre · <span className="capitalize">{livePreview.dietType}</span>
            {livePreview.jainSafe ? ' · Jain-safe' : ''}
            <div data-testid="live-allergens">
              Allergens: {livePreview.allergens.map((a) => a.replace('_', ' ')).join(', ') || 'none'}
            </div>
          </>
        ) : (
          'Pick at least one food to see live nutrition.'
        )}
      </div>

      {formError ? (
        <p role="alert" className="text-sm text-danger">
          {formError}
        </p>
      ) : null}

      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : initial ? 'Save changes (back to draft for review)' : 'Save recipe as draft'}
        </Button>
        {onCancel ? (
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}
