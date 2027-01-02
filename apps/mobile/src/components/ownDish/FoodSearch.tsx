import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react-native';
import { MIN_FOOD_SEARCH, type OwnDishFood } from '@eat2goal/shared';
import { searchDishFoods } from '../../lib/ownDishService';
import { shouldRetry } from '../../lib/planService';
import { colors, radius, sizes, spacing, text } from '../../theme/tokens';
import { Button } from '../Button';
import { TextField } from '../TextField';

/** Wait until the user stops typing, so one word is one request. */
const SEARCH_WAIT_MS = 400;
const MAX_SHOWN = 6;

interface FoodSearchProps {
  typed: string;
  onType: (typed: string) => void;
  /** The name of the red ingredient that the next food replaces. */
  replaces?: string;
  onPick: (food: OwnDishFood) => void;
  /** Nothing found: the name goes in the list in red, so it is not forgotten. */
  onUnknown: (name: string) => void;
}

/** Finds a food on our list. */
export function FoodSearch({ typed, onType, replaces, onPick, onUnknown }: FoodSearchProps) {
  const [search, setSearch] = useState('');
  const words = typed.trim();
  useEffect(() => {
    const timer = setTimeout(() => setSearch(words.length >= MIN_FOOD_SEARCH ? words : ''), SEARCH_WAIT_MS);
    return () => clearTimeout(timer);
  }, [words]);
  const found = useQuery({ queryKey: ['dishFoods', search], queryFn: () => searchDishFoods(search), enabled: search !== '', retry: shouldRetry });
  const current = search !== '' && search === words;
  const results = current ? (found.data ?? []).slice(0, MAX_SHOWN) : [];

  return (
    <View style={styles.wrap}>
      <TextField label={replaces ? `Pick a food in place of ${replaces}` : 'Add an ingredient'} value={typed} onChangeText={onType} placeholder="For example palak" autoCorrect={false} maxLength={60} testID="food-search" />
      {results.length > 0 ? (
        <View style={styles.results}>
          {results.map((food, i) => (
            <Pressable
              key={food.foodId}
              onPress={() => onPick(food)}
              android_ripple={{ color: colors.primaryTint }}
              accessibilityRole="button"
              accessibilityLabel={`Add ${food.name}`}
              style={[styles.result, i > 0 && styles.divider]}
              testID={`food-${food.foodId}`}
            >
              <Text style={styles.resultText}>{food.name}</Text>
              <Plus size={20} color={colors.primary} strokeWidth={2} />
            </Pressable>
          ))}
        </View>
      ) : null}
      {current && found.isFetching ? <ActivityIndicator color={colors.primary} /> : null}
      {current && found.isError && !found.isFetching ? (
        <>
          <Text style={text.error}>Search did not work. Please check your connection.</Text>
          <Button title="Try again" variant="secondary" onPress={() => void found.refetch()} testID="food-search-retry" />
        </>
      ) : null}
      {current && found.isSuccess && !found.isFetching && results.length === 0 ? (
        <>
          <Text style={text.error} testID="food-unknown">{`"${words}" is not on our list. Try another name for it.`}</Text>
          {replaces ? null : <Button title="Keep it as a reminder" variant="secondary" onPress={() => onUnknown(words)} testID="food-keep" />}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  results: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.card, overflow: 'hidden' },
  result: { minHeight: sizes.touchLarge, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  divider: { borderTopWidth: 1, borderTopColor: colors.track },
  resultText: { ...text.label, flex: 1, fontSize: 15 },
});
