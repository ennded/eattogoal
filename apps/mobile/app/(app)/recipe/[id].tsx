import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { CircleAlert, Clock, ExternalLink, SearchX, WifiOff } from 'lucide-react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { leaveOutText, scaleIngredients, type MealType } from '@eat2goal/shared';
import { BackHeader } from '../../../src/components/BackHeader';
import { BlockSkeleton } from '../../../src/components/BlockSkeleton';
import { Button } from '../../../src/components/Button';
import { ChoiceTile } from '../../../src/components/Choice';
import { CenterMessage } from '../../../src/components/CenterMessage';
import { Screen } from '../../../src/components/Screen';
import { DeleteDish } from '../../../src/components/ownDish/DeleteDish';
import { AllergyNote } from '../../../src/components/plan/AllergyNote';
import { SLOTS } from '../../../src/components/plan/MealCard';
import { allergenText } from '../../../src/lib/foodChoices';
import { formatNumber } from '../../../src/lib/format';
import { fetchCurrentPlan, redirectForPlanError, shouldRetry } from '../../../src/lib/planService';
import { WEEKDAY_LONG } from '../../../src/lib/planDates';
import { cookTimeText, describeRecipeError, fetchRecipe, findShownMeal, ingredientAmount, openSource } from '../../../src/lib/recipeService';
import { useAuthStore } from '../../../src/stores/authStore';
import { colors, fontFamily, fontSize, radius, spacing, text } from '../../../src/theme/tokens';

const ICON = { size: 40, color: colors.primary, strokeWidth: 2 } as const;

/** How to cook one meal of the plan (mockup 16), for the user's own portion. */
export default function RecipeScreen() {
  const router = useRouter();
  const { id, date, slot, sides } = useLocalSearchParams<{ id: string; date?: string; slot?: string; sides?: string }>();
  const userId = useAuthStore((s) => s.user?.id);
  const [people, setPeople] = useState<1 | 2>(1);
  const [linkFailed, setLinkFailed] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // The same plan query as the Plan tab: the portion and numbers come from that day's meal.
  const plan = useQuery({ queryKey: ['plan', userId], queryFn: fetchCurrentPlan, retry: shouldRetry });
  const recipe = useQuery({ queryKey: ['recipe', userId, id, sides ?? ''], queryFn: () => fetchRecipe(id, sides), retry: shouldRetry, enabled: Boolean(id) });

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/plan'));
  const redirect = redirectForPlanError(recipe.error, 'load') ?? redirectForPlanError(plan.error, 'load');
  useEffect(() => {
    if (redirect) router.replace(redirect);
  }, [redirect, router]);

  const header = <BackHeader title="Recipe" onBack={goBack} />;

  if (redirect || recipe.isPending || plan.isPending) {
    return (
      <Screen header={header} gap={14}>
        <BlockSkeleton blocks={[28, 80, 72, 180, 160]} label="Loading the recipe" testID="recipe-loading" />
      </Screen>
    );
  }

  // The recipe, or the plan it belongs to, did not load.
  const failed = recipe.data ? (plan.data === undefined ? plan.error : null) : recipe.error;
  if (!recipe.data || failed) {
    const problem = describeRecipeError(failed);
    const retry = () => {
      if (recipe.isError) void recipe.refetch();
      if (plan.isError) void plan.refetch();
    };
    const footer =
      problem.fix === 'back' ? (
        <Button title="Back to plan" onPress={goBack} testID="recipe-back" />
      ) : (
        <Button title="Try again" onPress={retry} loading={recipe.isFetching || plan.isFetching} testID="recipe-retry" />
      );
    const icon = problem.offline ? <WifiOff {...ICON} /> : problem.fix === 'back' ? <SearchX {...ICON} /> : <CircleAlert {...ICON} />;
    return (
      <Screen header={header} footer={footer}>
        <CenterMessage icon={icon} title={problem.title} message={problem.message} />
      </Screen>
    );
  }

  const data = recipe.data;
  const found = findShownMeal(plan.data, date, slot, data.id);
  // Opened without its plan meal (the plan changed): one serving, with the recipe's own numbers.
  const portion = found?.meal.portion ?? 1;
  const numbers = found?.meal ?? { kcal: data.nutrition.kcal, protein: data.nutrition.protein, carbs: data.nutrition.carbs, fat: data.nutrition.fat };
  // A meal with sides lists the dish, the bhakri and the dal one by one.
  let row = 0;
  const parts = (data.parts ?? [{ name: data.name, ingredients: data.ingredients }]).map((part) => ({
    title: 'pieces' in part && part.pieces ? `${Math.max(1, Math.round(part.pieces * portion * people))} ${part.name}` : part.name,
    ownAmount: 'ownAmount' in part && part.ownAmount === true,
    items: scaleIngredients(part.ingredients, portion * people).map((item) => ({ ...item, row: row++ })),
  }));
  const own = data.own;
  const canEdit = own?.canEdit === true;
  const change = () => router.push({ pathname: '/own-dish/edit', params: canEdit ? { id: data.id } : { from: data.id, ...(sides ? { sides } : {}) } });
  const slotLabel = slot && slot in SLOTS ? SLOTS[slot as MealType].label : null;
  const when = [slotLabel, found ? WEEKDAY_LONG[found.weekday] : null].filter(Boolean).join(', ');
  const macros = [
    { label: 'kcal', value: formatNumber(numbers.kcal) },
    { label: 'protein', value: `${formatNumber(numbers.protein)} g` },
    { label: 'carbs', value: `${formatNumber(numbers.carbs)} g` },
    { label: 'fat', value: `${formatNumber(numbers.fat)} g` },
  ];

  return (
    <Screen header={header} gap={20} footer={canEdit ? <Button title="Add to my plan" onPress={() => router.push({ pathname: '/own-dish/plan', params: { id: data.id } })} testID="recipe-plan" /> : undefined}>
      <Animated.View entering={FadeIn.duration(220)} style={styles.block}>
        <View style={styles.meta}>
          {when ? <Text style={text.smallBold}>{when}</Text> : null}
          {data.cookMinutes !== null ? (
            <View style={styles.time} testID="recipe-time">
              <Clock size={14} color={colors.inkSoft} strokeWidth={2} />
              <Text style={text.smallBold}>{cookTimeText(data.cookMinutes)}</Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.name} accessibilityRole="header">
          {found?.meal.name ?? data.name}
        </Text>
        <Text style={text.body} testID="recipe-portion">
          {found ? found.meal.homeMeasure : '1 serving'}
        </Text>
        {own ? <Text style={text.small} testID="recipe-own">{canEdit ? 'Your own dish' : 'Your own dish, as it was when you put it in your plan. You changed or deleted it since.'}</Text> : null}
      </Animated.View>

      <AllergyNote leaveOut={data.leaveOut} allergyAlert={data.allergyAlert} dietAlert={data.dietAlert} testID="recipe-leave-out" />

      <View style={styles.block}>
        <Text style={styles.section}>Per person</Text>
        <View style={styles.macros} accessibilityLabel={macros.map((m) => `${m.value} ${m.label}`).join(', ')} accessible>
        {macros.map((m) => (
          <View key={m.label} style={styles.macro} testID={`recipe-${m.label}`}>
            <Text style={styles.macroValue}>{m.value}</Text>
            <Text style={styles.macroLabel}>{m.label}</Text>
          </View>
        ))}
        </View>
      </View>

      <View style={styles.block}>
        <Text style={styles.section}>{people === 1 ? 'Ingredients for 1 person' : 'Ingredients for 2 people'}</Text>
        <View style={styles.people}>
          <ChoiceTile label="1 person" selected={people === 1} onPress={() => setPeople(1)} testID="people-1" />
          <ChoiceTile label="2 people" selected={people === 2} onPress={() => setPeople(2)} testID="people-2" />
        </View>
        <Text style={text.small}>Raw weight, before cooking or peeling. Masala and salt are not listed.</Text>
        {parts.map((part, p) => (
          <View key={part.title} style={styles.part} testID={`part-${p}`}>
            {parts.length > 1 ? <Text style={text.smallBold}>{part.title}</Text> : null}
            <View style={styles.card}>
              {part.items.map((item, n) => (
                <View key={item.row} style={[styles.ingredient, n > 0 && styles.divider]} testID={`ingredient-${item.row}`}>
                  <Text style={styles.ingredientName}>{item.name}</Text>
                  <Text style={styles.amount}>{`${ingredientAmount(item.rawGrams)} raw`}</Text>
                </View>
              ))}
            </View>
            {part.ownAmount ? <Text style={text.small}>This amount is our own. It is not from a recipe source.</Text> : null}
          </View>
        ))}
        {data.plainOil ? (
          <Text style={text.small} testID="recipe-plain-oil">
            Made with plain oil. The source prefers mustard oil.
          </Text>
        ) : null}
        {data.optionalItems?.length ? (
          <Text style={text.body} testID="recipe-optional">{`Optional: ${data.optionalItems.join(', ')}. Not in the numbers or the grocery list.`}</Text>
        ) : null}
      </View>

      {data.allergens.length + data.mayContain.length > 0 ? (
        <View style={styles.block} testID="recipe-allergens">
          <Text style={styles.section}>Allergens</Text>
          {data.allergens.length > 0 ? <Text style={text.body}>{`Contains: ${allergenText(data.allergens)}`}</Text> : null}
          {data.mayContain.length > 0 ? <Text style={text.body}>{`May contain, from masala: ${allergenText(data.mayContain)}`}</Text> : null}
          <Text style={text.small}>Masala brands differ, for example hing often has wheat. Check the pack.</Text>
        </View>
      ) : null}

      {/* An own dish has no steps. */}
      {own ? null : (
      <View style={styles.block}>
        <Text style={styles.section}>How to make it</Text>
        {data.leaveOut?.length && data.steps.length > 0 ? (
          <Text style={text.small} testID="steps-changed">{`We changed the steps for your allergy. ${leaveOutText(data.leaveOut)}.`}</Text>
        ) : null}
        {data.steps.length === 0 ? (
          <Text style={text.body} testID="recipe-no-steps">
            {data.source
              ? 'The steps are on the page of the source. Use the amounts above.'
              : 'Steps for this dish are coming soon. Cook it the way you usually do, with the amounts above.'}
          </Text>
        ) : (
          data.steps.map((step, n) => (
            <View key={n} style={styles.step} testID={`step-${n + 1}`}>
              <Text style={styles.stepNumber}>{n + 1}</Text>
              <Text style={styles.stepText}>{step}</Text>
            </View>
          ))
        )}
        {data.source ? (
          <>
            <Pressable
              onPress={() => void openSource(data.source!.url).then((ok) => setLinkFailed(!ok))}
              android_ripple={{ color: colors.primaryTint }}
              accessibilityRole="link"
              accessibilityLabel={`Recipe from ${data.source.name}. Opens in your browser`}
              style={styles.source}
              testID="recipe-source"
            >
              <ExternalLink size={18} color={colors.primary} strokeWidth={2} />
              <Text style={styles.sourceText}>{`Recipe from ${data.source.name}`}</Text>
            </Pressable>
            {linkFailed ? <Text style={text.small}>We could not open the page. Please try again.</Text> : null}
            <Text style={text.small}>This page does not know your allergies or diet. Follow what this screen says.</Text>
          </>
        ) : null}
      </View>
      )}

      <View style={styles.block}>
        <Button title={canEdit ? 'Edit this dish' : 'Change this dish'} variant="secondary" onPress={change} testID="recipe-change" />
        {canEdit ? <Button title="Delete this dish" variant="secondary" onPress={() => setDeleting(true)} testID="recipe-delete" /> : <Text style={text.small}>Makes your own copy. This one stays the same.</Text>}
      </View>
      {deleting ? <DeleteDish dish={data} onDeleted={goBack} onClose={() => setDeleting(false)} /> : null}

      <Text style={styles.disclaimer}>General wellness guidance, not medical advice.</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.xs },
  meta: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  time: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  name: { fontFamily: fontFamily.extrabold, fontSize: 22, lineHeight: 28, color: colors.ink },
  macros: { flexDirection: 'row', gap: spacing.xs },
  people: { flexDirection: 'row', gap: spacing.xs },
  macro: { flex: 1, alignItems: 'center', paddingVertical: 12, borderRadius: radius.card, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
  macroValue: { fontFamily: fontFamily.extrabold, fontSize: 17, color: colors.ink },
  macroLabel: { fontFamily: fontFamily.regular, fontSize: fontSize.caption, color: colors.inkSoft },
  section: { fontFamily: fontFamily.bold, fontSize: 17, color: colors.ink },
  part: { gap: spacing.xs },
  source: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 44 },
  sourceText: { flex: 1, fontFamily: fontFamily.semibold, fontSize: fontSize.body, color: colors.primary },
  card: { backgroundColor: colors.card, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, paddingHorizontal: spacing.md },
  ingredient: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm, minHeight: 48, paddingVertical: 10 },
  divider: { borderTopWidth: 1, borderTopColor: colors.track },
  ingredientName: { flex: 1, fontFamily: fontFamily.medium, fontSize: fontSize.body, color: colors.ink },
  amount: { fontFamily: fontFamily.semibold, fontSize: fontSize.small, color: colors.inkSoft },
  step: { flexDirection: 'row', gap: 10 },
  stepNumber: { fontFamily: fontFamily.extrabold, fontSize: fontSize.body, lineHeight: 22, color: colors.primary, minWidth: 16 },
  stepText: { flex: 1, fontFamily: fontFamily.regular, fontSize: fontSize.body, lineHeight: 22, color: colors.ink },
  disclaimer: { fontFamily: fontFamily.regular, fontSize: fontSize.caption, color: colors.inkSoft, textAlign: 'center' },
});
