import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react-native';
import { MAX_AVOID_FOODS, MIN_FOOD_SEARCH, type FoodChoice } from '@eat2goal/shared';
import { shouldRetry } from '../../lib/planService';
import { searchFoods } from '../../lib/profileService';
import { colors, fontFamily, radius, sizes, spacing, text } from '../../theme/tokens';
import { TextField } from '../TextField';

/** Wait until the user stops typing, so one word is one request. */
const SEARCH_WAIT_MS = 400;
const MAX_SHOWN = 6;

interface AvoidFoodsProps {
  /** Undefined while the names load, or when they could not be loaded. */
  list: FoodChoice[] | undefined;
  failed: boolean;
  onRetry: () => void;
  onChange: (list: FoodChoice[]) => void;
}

/** The "I avoid" list: chips to remove, and a search to add. */
export function AvoidFoods({ list, failed, onRetry, onChange }: AvoidFoodsProps) {
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const words = typed.trim();
    const timer = setTimeout(() => setSearch(words.length >= MIN_FOOD_SEARCH ? words : ''), SEARCH_WAIT_MS);
    return () => clearTimeout(timer);
  }, [typed]);
  // Not kept: what someone avoids is private.
  const found = useQuery({ queryKey: ['foodSearch', search], queryFn: () => searchFoods(search), enabled: search !== '', retry: shouldRetry, gcTime: 0 });

  if (!list) {
    return failed ? (
      <Pressable onPress={onRetry} accessibilityRole="button" style={styles.retry} testID="avoid-retry">
        <Text style={text.error}>We could not load your list. It stays as it is. Tap to try again.</Text>
      </Pressable>
    ) : (
      <ActivityIndicator color={colors.primary} testID="avoid-loading" />
    );
  }
  const results = (search && found.data ? found.data : []).filter((food) => !list.some((f) => f.id === food.id)).slice(0, MAX_SHOWN);
  const full = list.length >= MAX_AVOID_FOODS;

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
              style={styles.chip}
              testID={`avoid-${food.id}`}
            >
              <Text style={styles.chipText}>{food.name}</Text>
              <X size={16} color={colors.inkSoft} strokeWidth={2.5} />
            </Pressable>
          ))}
        </View>
      ) : null}
      {full ? (
        <Text style={text.small}>{`Your list is full (${MAX_AVOID_FOODS} foods).`}</Text>
      ) : (
        <TextField label="Search a food" value={typed} onChangeText={setTyped} placeholder="For example bhindi" autoCorrect={false} maxLength={60} testID="avoid-search" />
      )}
      {!full && results.length > 0 ? (
        <View style={styles.results}>
          {results.map((food, i) => (
            <Pressable
              key={food.id}
              onPress={() => {
                onChange([...list, food]);
                setTyped('');
                setSearch('');
              }}
              android_ripple={{ color: colors.primaryTint }}
              accessibilityRole="button"
              accessibilityLabel={`Avoid ${food.name}`}
              style={[styles.result, i > 0 && styles.divider]}
              testID={`add-avoid-${food.id}`}
            >
              <Text style={styles.resultText}>{food.name}</Text>
              <Plus size={20} color={colors.primary} strokeWidth={2} />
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
  results: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.card, overflow: 'hidden' },
  result: { minHeight: sizes.touchLarge, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  divider: { borderTopWidth: 1, borderTopColor: colors.track },
  resultText: { ...text.label, flex: 1, fontSize: 15 },
});
