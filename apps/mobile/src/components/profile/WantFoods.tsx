import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react-native';
import { MAX_WANTED_FOODS, MIN_FOOD_SEARCH, type WantedFood, type WantedFoodsRequest } from '@eat2goal/shared';
import { shouldRetry } from '../../lib/planService';
import { findWantedFoods } from '../../lib/profileService';
import { colors, fontFamily, radius, sizes, spacing, text } from '../../theme/tokens';
import { TextField } from '../TextField';

/** Wait until the user stops typing, so one word is one request. */
const SEARCH_WAIT_MS = 400;
const MAX_SHOWN = 6;

const WHY: Record<NonNullable<WantedFood['blocked']>, string> = {
  allergen: 'Not safe for your allergies',
  diet: 'Does not fit your diet',
  avoided: 'On your list of foods to avoid',
  no_dish: 'We have no dish with this for you yet',
};

interface WantFoodsProps {
  /** Undefined while the names load, or when they could not be loaded. */
  list: WantedFood[] | undefined;
  failed: boolean;
  /** The answers on this screen, also when they are not saved yet. */
  answers: Omit<WantedFoodsRequest, 'search' | 'ids'>;
  onRetry: () => void;
  onChange: (list: WantedFood[]) => void;
}

/** "Foods I want": chips to remove, and a search to add. A food that cannot be picked shows why. */
export function WantFoods({ list, failed, answers, onRetry, onChange }: WantFoodsProps) {
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const words = typed.trim();
    const timer = setTimeout(() => setSearch(words.length >= MIN_FOOD_SEARCH ? words : ''), SEARCH_WAIT_MS);
    return () => clearTimeout(timer);
  }, [typed]);
  // Not kept: the answers in the key are private.
  const found = useQuery({ queryKey: ['wantSearch', search, answers], queryFn: () => findWantedFoods({ ...answers, search }), enabled: search !== '', retry: shouldRetry, gcTime: 0 });

  if (!list) {
    return failed ? (
      <Pressable onPress={onRetry} accessibilityRole="button" style={styles.retry} testID="want-retry">
        <Text style={text.error}>We could not load your list. It stays as it is. Tap to try again.</Text>
      </Pressable>
    ) : (
      <ActivityIndicator color={colors.primary} testID="want-loading" />
    );
  }
  const results = (search && found.data ? found.data : []).filter((food) => !list.some((f) => f.id === food.id)).slice(0, MAX_SHOWN);
  const full = list.length >= MAX_WANTED_FOODS;
  const gone = list.filter((food) => food.blocked);

  return (
    <View style={styles.wrap}>
      {list.length > 0 ? (
        <View style={styles.chips}>
          {list.map((food) => (
            <Pressable
              key={food.id}
              onPress={() => onChange(list.filter((f) => f.id !== food.id))}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${food.name}`}
              style={[styles.chip, food.blocked && styles.faded]}
              testID={`want-${food.id}`}
            >
              <Text style={styles.chipText}>{food.name}</Text>
              <X size={16} color={colors.inkSoft} strokeWidth={2.5} />
            </Pressable>
          ))}
        </View>
      ) : null}
      {gone.map((food) => (
        <Text key={food.id} style={text.error} testID={`want-blocked-${food.id}`}>{`${food.name}: ${WHY[food.blocked!].toLowerCase()}. Saving takes it off this list.`}</Text>
      ))}
      {full ? (
        <Text style={text.small}>{`Your list is full (${MAX_WANTED_FOODS} foods).`}</Text>
      ) : (
        <TextField label="Search a food" value={typed} onChangeText={setTyped} placeholder="For example oats" autoCorrect={false} maxLength={60} testID="want-search" />
      )}
      {!full && results.length > 0 ? (
        <View style={styles.results}>
          {results.map((food, i) => (
            <Pressable
              key={food.id}
              disabled={food.blocked !== null}
              onPress={() => {
                onChange([...list, food]);
                setTyped('');
                setSearch('');
              }}
              android_ripple={{ color: colors.primaryTint }}
              accessibilityRole="button"
              accessibilityState={{ disabled: food.blocked !== null }}
              accessibilityLabel={food.blocked ? `${food.name}. ${WHY[food.blocked]}` : `Want ${food.name}`}
              style={[styles.result, i > 0 && styles.divider]}
              testID={`add-want-${food.id}`}
            >
              <View style={styles.resultBody}>
                <Text style={[styles.resultText, food.blocked && styles.faded]}>{food.name}</Text>
                {food.blocked ? <Text style={text.small}>{WHY[food.blocked]}</Text> : null}
              </View>
              {food.blocked ? null : <Plus size={20} color={colors.primary} strokeWidth={2} />}
            </Pressable>
          ))}
        </View>
      ) : null}
      {search && found.isFetching ? <ActivityIndicator color={colors.primary} /> : null}
      {search && found.isError ? <Text style={text.error}>Search did not work. Please check your connection.</Text> : null}
      {search && found.isSuccess && !found.isFetching && results.length === 0 ? <Text style={text.small}>No other food with this name.</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  retry: { minHeight: sizes.touch, justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: sizes.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
  },
  chipText: { fontFamily: fontFamily.semibold, fontSize: 14, color: colors.ink, flexShrink: 1 },
  faded: { opacity: 0.55 },
  results: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.card, overflow: 'hidden' },
  result: { minHeight: sizes.touchLarge, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  divider: { borderTopWidth: 1, borderTopColor: colors.track },
  resultBody: { flex: 1, gap: 2 },
  resultText: { ...text.label, fontSize: 15 },
});
