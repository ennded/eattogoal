import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Minus, Plus } from 'lucide-react-native';
import {
  MAX_OWN_DISH_ITEMS,
  MAX_OWN_DISH_NAME,
  MAX_OWN_DISH_SERVINGS,
  masalaQuestionSchema,
  mealTypeSchema,
  type OwnDishFood,
  type OwnDishResponse,
  type PreviewOwnDishRequest,
} from '@eat2goal/shared';
import { ApiError } from '../../lib/api';
import { describeOwnDishError, newSaveKey, previewOwnDish, saveOwnDish, toItems, whatIsMissing, type DishForm, type FormRow } from '../../lib/ownDishService';
import { useAuthStore } from '../../stores/authStore';
import { colors, fontFamily, radius, sizes, spacing, text } from '../../theme/tokens';
import { BackHeader } from '../BackHeader';
import { Button } from '../Button';
import { Chip } from '../Chip';
import { Sheet } from '../grocery/Sheet';
import { SLOTS } from '../plan/MealCard';
import { PlanNotice } from '../plan/PlanNotice';
import { PressableScale } from '../PressableScale';
import { Screen } from '../Screen';
import { TextField } from '../TextField';
import { FitCard } from './FitCard';
import { FoodSearch } from './FoodSearch';
import { IngredientRow } from './IngredientRow';
import { MasalaQuestion } from './MasalaQuestion';
import { NumbersCard } from './NumbersCard';

/** Wait until the user stops typing, so one amount is one request. */
const PREVIEW_WAIT_MS = 500;

interface OwnDishFormProps {
  title: string;
  start: DishForm;
  /** The dish that is edited. Missing for a new one. */
  id?: string;
  /** A line above the form, such as what a copy leaves out. */
  note?: string;
  onSaved: (dish: OwnDishResponse) => void;
  onLeave: () => void;
}

/** The form of an own dish. The server calculates every number. What is typed stays here until it is saved. */
export function OwnDishForm({ title, start: loaded, id, note, onSaved, onLeave }: OwnDishFormProps) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id);
  const [start] = useState(loaded);
  const [form, setForm] = useState(start);
  const [search, setSearch] = useState('');
  const [replacing, setReplacing] = useState<FormRow | null>(null);
  const [leaving, setLeaving] = useState(false);
  /** After the first try to save, what is missing is said in words. */
  const [tried, setTried] = useState(false);
  const nextKey = useRef(start.rows.length);
  const change = useCallback((part: Partial<DishForm>) => setForm((now) => ({ ...now, ...part })), []);

  const dirty = JSON.stringify(form) !== JSON.stringify(start) || search.trim() !== '';
  const leave = () => {
    if (save.isPending) return;
    if (dirty) setLeaving(true);
    else onLeave();
  };

  // ---- The numbers, while typing ----
  const items = toItems(form.rows);
  const wanted = JSON.stringify({ items, servings: form.servings, masala: form.masala } satisfies PreviewOwnDishRequest);
  const [asked, setAsked] = useState(wanted);
  useEffect(() => {
    const timer = setTimeout(() => setAsked(wanted), PREVIEW_WAIT_MS);
    return () => clearTimeout(timer);
  }, [wanted]);
  const preview = useQuery({
    queryKey: ['ownDishPreview', userId, asked],
    queryFn: () => previewOwnDish(JSON.parse(asked) as PreviewOwnDishRequest),
    enabled: items.length > 0,
    retry: false,
    placeholderData: keepPreviousData,
  });
  const stale = wanted !== asked || preview.isPlaceholderData || preview.isFetching;
  const notCounted = form.rows.filter((row) => toItems([row]).length === 0).map((row) => row.name);

  // ---- Saving ----
  /** The same answers keep their key, so "Try again" after a lost answer never saves the dish twice. */
  const lastSave = useRef({ content: '', key: '' });
  const save = useMutation({
    mutationFn: ({ asNew }: { asNew: boolean }) => {
      const body = { name: form.name.trim(), mealTypes: form.mealTypes, servings: form.servings, items, masala: form.masala };
      const content = JSON.stringify([body, asNew]);
      if (lastSave.current.content !== content) lastSave.current = { content, key: newSaveKey() };
      return saveOwnDish({ ...body, saveKey: lastSave.current.key }, asNew ? undefined : id);
    },
    onSuccess: (dish) => {
      queryClient.setQueryData(['ownDish', userId, dish.id], dish);
      void queryClient.invalidateQueries({ queryKey: ['ownDishes', userId] });
      void queryClient.invalidateQueries({ queryKey: ['dishes', userId] });
      // Whether the old version can still be edited.
      if (id) void queryClient.invalidateQueries({ queryKey: ['recipe', userId, id] });
      onSaved(dish);
    },
  });
  const missing = whatIsMissing(form, search);
  const hasUnknown = form.rows.some((row) => !row.food);
  const gone = id !== undefined && save.error instanceof ApiError && save.error.code === 'NOT_FOUND';
  const submit = () => {
    setTried(true);
    if (missing) return;
    if (id && !dirty) onLeave();
    else save.mutate({ asNew: !id || gone });
  };

  const changeRow = useCallback((key: number, part: Partial<FormRow>) => setForm((now) => ({ ...now, rows: now.rows.map((row) => (row.key === key ? { ...row, ...part } : row)) })), []);
  const removeRow = useCallback((key: number) => {
    setForm((now) => ({ ...now, rows: now.rows.filter((row) => row.key !== key) }));
    setReplacing((now) => (now?.key === key ? null : now));
  }, []);
  const replaceRow = useCallback((row: FormRow) => {
    setReplacing(row);
    setSearch('');
  }, []);
  const addRow = (name: string, food?: OwnDishFood) => {
    if (replacing) changeRow(replacing.key, { name, food, amount: '', unit: 'g' });
    else change({ rows: [...form.rows, { key: nextKey.current++, name, food, amount: '', unit: 'g' }] });
    setReplacing(null);
    setSearch('');
  };

  return (
    <Screen
      header={<BackHeader title={title} onBack={leave} />}
      gap={20}
      footer={
        <>
          {tried && missing ? (
            <Text style={text.error} accessibilityRole="alert" testID="own-missing">
              {missing}
            </Text>
          ) : null}
          <Button title={gone ? 'Save as a new dish' : save.isError ? 'Try again' : 'Save dish'} onPress={submit} loading={save.isPending} disabled={hasUnknown} testID="own-save" />
        </>
      }
    >
      {save.isError ? <PlanNotice problem={describeOwnDishError(save.error, 'save')} /> : null}
      {note ? <Text style={text.body}>{note}</Text> : null}
      <TextField label="Name of your dish" value={form.name} onChangeText={(name) => change({ name })} placeholder="Palak paratha with sambar" maxLength={MAX_OWN_DISH_NAME} testID="own-name" />

      <View style={styles.block}>
        <Text style={styles.section}>Good for</Text>
        <View style={styles.chips}>
          {mealTypeSchema.options.map((slot) => {
            const on = form.mealTypes.includes(slot);
            return <Chip key={slot} label={SLOTS[slot].label} selected={on} onPress={() => change({ mealTypes: on ? form.mealTypes.filter((s) => s !== slot) : mealTypeSchema.options.filter((s) => s === slot || form.mealTypes.includes(s)) })} testID={`own-slot-${slot}`} />;
          })}
        </View>
      </View>

      <View style={styles.block}>
        <Text style={styles.section}>How many servings does it make?</Text>
        <View style={styles.stepper}>
          <Step label="One serving less" disabled={form.servings <= 1} onPress={() => change({ servings: form.servings - 1 })} testID="servings-less">
            <Minus size={22} color={colors.primary} strokeWidth={2.5} />
          </Step>
          <Text style={styles.servings} testID="own-servings" accessibilityLabel={`${form.servings} servings`}>
            {form.servings}
          </Text>
          <Step label="One serving more" disabled={form.servings >= MAX_OWN_DISH_SERVINGS} onPress={() => change({ servings: form.servings + 1 })} testID="servings-more">
            <Plus size={22} color={colors.primary} strokeWidth={2.5} />
          </Step>
        </View>
      </View>

      <View style={styles.block}>
        <Text style={styles.section}>Ingredients</Text>
        <Text style={text.small}>Raw amounts for the whole recipe. You need not add salt and plain spices such as haldi. Do add oil and ghee.</Text>
        {form.rows.map((row) => (
          <IngredientRow key={row.key} row={row} onChange={changeRow} onRemove={removeRow} onReplace={replaceRow} />
        ))}
        {form.rows.length < MAX_OWN_DISH_ITEMS || replacing ? (
          <FoodSearch typed={search} onType={setSearch} replaces={replacing?.name} onPick={(food) => addRow(food.name, food)} onUnknown={(name) => addRow(name)} />
        ) : (
          <Text style={text.small}>{`A dish can have ${MAX_OWN_DISH_ITEMS} ingredients.`}</Text>
        )}
      </View>

      <View style={styles.block}>
        <Text style={styles.section}>Masala</Text>
        <Text style={text.small}>Masala can hide allergens. If you do not answer, we count it as not sure.</Text>
        {masalaQuestionSchema.options.map((question) => (
          <MasalaQuestion key={question} question={question} masala={form.masala} onChange={(masala) => change({ masala })} />
        ))}
      </View>

      <View style={styles.block}>
        <Text style={styles.section}>One serving</Text>
        {items.length === 0 ? (
          <Text style={text.body} testID="own-no-numbers">
            Add an ingredient with an amount to see the numbers.
          </Text>
        ) : (
          <>
            {preview.isError ? (
              <PlanNotice problem={describeOwnDishError(preview.error, 'numbers')}>
                <Button title="Try again" variant="secondary" onPress={() => void preview.refetch()} loading={preview.isFetching} testID="preview-retry" />
              </PlanNotice>
            ) : null}
            {preview.data && !preview.isError ? (
              <>
                <NumbersCard numbers={preview.data} stale={stale} />
                <FitCard fit={preview.data.fit} masala={form.masala} onMasala={(masala) => change({ masala })} />
              </>
            ) : preview.isError ? null : (
              <Text style={text.body}>Calculating...</Text>
            )}
            {notCounted.length > 0 ? <Text style={text.error} testID="own-not-counted">{`Not counted yet: ${notCounted.join(', ')}.`}</Text> : null}
          </>
        )}
      </View>
      <Text style={styles.disclaimer}>General wellness guidance, not medical advice.</Text>

      {leaving ? (
        <Sheet title="Leave without saving?" onClose={() => setLeaving(false)} testID="leave-ask">
          <Text style={text.body}>What you changed in this dish will be lost.</Text>
          <Button title="Keep editing" onPress={() => setLeaving(false)} testID="leave-stay" />
          <Button
            title="Leave without saving"
            variant="secondary"
            onPress={() => {
              setLeaving(false);
              onLeave();
            }}
            testID="leave-go"
          />
        </Sheet>
      ) : null}
    </Screen>
  );
}

function Step({ label, disabled, onPress, testID, children }: { label: string; disabled: boolean; onPress: () => void; testID: string; children: ReactNode }) {
  return (
    <PressableScale onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} style={[styles.step, disabled && styles.off]} testID={testID}>
      {children}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  section: { fontFamily: fontFamily.bold, fontSize: 17, color: colors.ink },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  step: { width: sizes.button, height: sizes.button, borderRadius: radius.pill, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.45 },
  servings: { fontFamily: fontFamily.extrabold, fontSize: 24, color: colors.ink, minWidth: 32, textAlign: 'center' },
  disclaimer: { ...text.small, textAlign: 'center' },
});
