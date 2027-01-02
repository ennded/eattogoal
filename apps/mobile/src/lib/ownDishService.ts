import { z } from 'zod';
import {
  MAX_ITEM_GRAMS,
  MAX_ITEM_MEASURES,
  MASALA_MIXES,
  ownDishCopySchema,
  ownDishFoodSchema,
  ownDishListSchema,
  ownDishNumbersSchema,
  ownDishResponseSchema,
  type AmountUnit,
  type DishFit,
  type Masala,
  type MasalaAnswer,
  type MasalaQuestion,
  type MealType,
  type OwnDishCopy,
  type OwnDishFood,
  type OwnDishItem,
  type OwnDishList,
  type OwnDishNumbers,
  type OwnDishResponse,
  type PreviewOwnDishRequest,
  type SaveOwnDishRequest,
} from '@eat2goal/shared';
import { ApiError, NetworkError, apiRequest, noContent, waitProblem } from './api';
import { allergenText, dietAlertText } from './foodChoices';
import type { PlanProblem } from './planService';

export const fetchOwnDishes = (): Promise<OwnDishList> => apiRequest('/own-dishes', ownDishListSchema);
export const fetchOwnDish = (id: string): Promise<OwnDishResponse> => apiRequest(`/own-dishes/${id}`, ownDishResponseSchema);
/** "Change this dish": a recipe as the start of an own dish. Saves nothing. */
export const fetchDishCopy = (recipeId: string, sides?: string): Promise<OwnDishCopy> =>
  apiRequest(`/own-dishes/copy/${recipeId}${sides ? `?sides=${encodeURIComponent(sides)}` : ''}`, ownDishCopySchema);
export const searchDishFoods = async (search: string): Promise<OwnDishFood[]> =>
  (await apiRequest(`/own-dishes/foods?search=${encodeURIComponent(search)}`, z.object({ foods: z.array(ownDishFoodSchema) }))).foods;
export const previewOwnDish = (body: PreviewOwnDishRequest): Promise<OwnDishNumbers> => apiRequest('/own-dishes/preview', ownDishNumbersSchema, { method: 'POST', body });
export const deleteOwnDish = (id: string): Promise<null> => apiRequest(`/own-dishes/${id}`, noContent, { method: 'DELETE' });
/** An edit gets a new id: the old version stays as it was in the plans that have it. */
export const saveOwnDish = (body: SaveOwnDishRequest, id?: string): Promise<OwnDishResponse> =>
  apiRequest(id ? `/own-dishes/${id}` : '/own-dishes', ownDishResponseSchema, { method: id ? 'PUT' : 'POST', body });

/** Only tells two saves apart, so it does not have to be hard to guess. */
export const newSaveKey = (): string => `${Date.now().toString(36)}-${Array.from({ length: 16 }, () => Math.floor(Math.random() * 36).toString(36)).join('')}`;

export function describeOwnDishError(err: unknown, action: 'load' | 'save' | 'delete' | 'numbers'): Pick<PlanProblem, 'title' | 'message' | 'offline'> {
  const kept = action === 'save' ? ' Nothing you typed is lost.' : '';
  if (err instanceof NetworkError) return { title: "Can't reach Eat2Goal", message: `${err.message}${kept}`, offline: true };
  const wait = waitProblem(err);
  if (wait) return { title: wait.title, message: `${wait.message}${kept}`, offline: false };
  const title = { load: "We couldn't load this", save: 'Not saved', delete: 'Not deleted', numbers: "We couldn't calculate the numbers" }[action];
  if (err instanceof ApiError && err.code === 'NOT_FOUND') return { title: 'Dish not found', message: 'This dish was changed or deleted, maybe on another phone.', offline: false };
  return { title, message: `${err instanceof ApiError && err.status < 500 ? err.message : 'Something went wrong on our side. Please try again.'}${kept}`, offline: false };
}

// ---- The form ----

/** One ingredient in the form. Without `food` it is not on our list, and the dish cannot be saved. */
export interface FormRow {
  key: number;
  name: string;
  food?: OwnDishFood;
  amount: string;
  unit: AmountUnit;
}
export interface DishForm {
  name: string;
  mealTypes: MealType[];
  servings: number;
  rows: FormRow[];
  masala: Masala;
}
export const EMPTY_FORM: DishForm = { name: '', mealTypes: [], servings: 1, rows: [], masala: {} };

export function toForm(dish: OwnDishCopy | OwnDishResponse): DishForm {
  const rows = [
    ...dish.items.map(({ amount, unit, ...food }) => ({ name: food.name, food, amount: String(amount), unit })),
    ...dish.missing.map((name) => ({ name, amount: '', unit: 'g' as const })),
  ];
  return { name: dish.name, mealTypes: dish.mealTypes, servings: dish.servings, rows: rows.map((row, key) => ({ ...row, key })), masala: dish.masala };
}

/** "1,5" is 1.5 too. Null: not a number yet, or not a possible amount. */
export function parseAmount(typed: string, unit: AmountUnit): number | null {
  const clean = typed.trim().replace(',', '.');
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(clean)) return null;
  const amount = Number(clean);
  return amount > 0 && amount <= (unit === 'g' ? MAX_ITEM_GRAMS : MAX_ITEM_MEASURES) ? amount : null;
}

/** The rows that count: a listed food with an amount. */
export const toItems = (rows: readonly FormRow[]): OwnDishItem[] =>
  rows.flatMap(({ food, amount, unit }) => {
    const number = parseAmount(amount, unit);
    return food && number !== null ? [{ foodId: food.foodId, amount: number, unit }] : [];
  });

/** The first thing that is still missing, in the order of the form. Null: it can be saved. `search`: typed, but not picked. */
export function whatIsMissing(form: DishForm, search: string): string | null {
  const unknown = form.rows.find((row) => !row.food);
  const noAmount = form.rows.find((row) => parseAmount(row.amount, row.unit) === null);
  if (form.name.trim() === '') return 'Give your dish a name.';
  if (form.mealTypes.length === 0) return 'Pick at least one meal.';
  if (search.trim() !== '') return `Pick a food for "${search.trim()}", or clear the search.`;
  if (form.rows.length === 0) return 'Add at least one ingredient.';
  if (unknown) return `"${unknown.name}" is not on our list. Pick another food or remove it.`;
  if (noAmount) return `Type how much ${noAmount.name} you use.`;
  return null;
}

// ---- Words ----

export const UNIT_LABELS: Record<AmountUnit, string> = {
  g: 'grams', piece: 'piece', small: 'small', medium: 'medium', large: 'large', clove: 'clove', floret: 'floret', bunch: 'bunch', cup: 'cup', tbsp: 'tbsp', tsp: 'tsp',
};
export const QUESTIONS: Record<MasalaQuestion, { title: string; short: string }> = {
  hing: { title: 'Hing (asafoetida)', short: 'hing' },
  mustard_seeds: { title: 'Mustard seeds (rai)', short: 'mustard seeds' },
  sesame_seeds: { title: 'Sesame seeds (til)', short: 'sesame seeds' },
  mixes: { title: 'Ready-made masala, such as sambar or chaat masala', short: 'ready-made masala' },
};
export const ANSWERS: readonly { value: MasalaAnswer; label: string }[] = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
  { value: 'unsure', label: 'Not sure' },
];
/** "sambar_powder" -> "Sambar powder" */
export const MIX_CHOICES = MASALA_MIXES.map((id) => ({ id, label: `${id[0]!.toUpperCase()}${id.slice(1).replace(/_/g, ' ')}` }));

/** A new answer. The list of mixes only belongs to "yes". */
export function answerMasala(masala: Masala, question: MasalaQuestion, answer: MasalaAnswer): Masala {
  const next = { ...masala, [question]: answer };
  if (question === 'mixes' && answer !== 'yes') delete next.mixIds;
  return next;
}

const DIET_LABELS = { vegan: 'Vegan', veg: 'Vegetarian', egg: 'With egg', nonveg: 'Non-vegetarian' } as const;
export const dietLabel = ({ dietType, jainSafe }: Pick<OwnDishNumbers, 'dietType' | 'jainSafe'>) => `${DIET_LABELS[dietType]}, ${jainSafe ? 'Jain' : 'not Jain'}`;

export interface FitReason {
  text: string;
  /** The masala answers that cause it. The user can change them on the spot. */
  questions: MasalaQuestion[];
}
/** Why this user cannot plan the dish, one sentence for each reason. */
export function fitReasons({ allergies, diet, avoided }: DishFit): FitReason[] {
  const masalaText = (causes: DishFit['allergies'][number]['masala'], what: string) =>
    causes.map(({ question, answer }) =>
      answer === 'unsure' ? `You are not sure about ${QUESTIONS[question].short}. It can have ${what}.` : `The ${QUESTIONS[question].short} in it can have ${what}.`,
    );
  return [
    ...allergies.map(({ allergen, foods, masala }) => {
      const name = allergenText([allergen]).toLowerCase();
      return {
        text: [`Not safe for your ${name} allergy.`, ...(foods.length > 0 ? [`It has ${foods.join(', ')}.`] : []), ...masalaText(masala, name)].join(' '),
        questions: masala.map((m) => m.question),
      };
    }),
    ...(diet
      ? [
          {
            text: [
              `${dietAlertText(diet.dietType)}.`,
              ...(diet.foods.length > 0 ? [`It has ${diet.foods.join(', ')}.`] : []),
              ...masalaText(diet.masala, 'onion or garlic'),
              ...(diet.curdWithPulse ? ['It has curd together with dal, besan or soya.'] : []),
            ].join(' '),
            questions: diet.masala.map((m) => m.question),
          },
        ]
      : []),
    ...(avoided.length > 0 ? [{ text: `It has something you avoid: ${avoided.join(', ')}.`, questions: [] }] : []),
  ];
}
