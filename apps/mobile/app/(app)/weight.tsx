import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BackHeader } from '../../src/components/BackHeader';
import { BlockSkeleton } from '../../src/components/BlockSkeleton';
import { Button } from '../../src/components/Button';
import { Screen } from '../../src/components/Screen';
import { WEIGHT_ERROR, WeightField } from '../../src/components/WeightField';
import { Sheet } from '../../src/components/grocery/Sheet';
import { joined, useGoBack } from '../../src/components/profile/EditScreen';
import { SavedSheet, needsSheet } from '../../src/components/profile/SavedSheet';
import { WeightChart, entryDay } from '../../src/components/profile/WeightChart';
import { shouldRetry } from '../../src/lib/planService';
import { fetchWeights, logWeight, type Profile, type SavedWeight } from '../../src/lib/profileService';
import { notSavedText, useSaveProfile, type SavedChange } from '../../src/lib/saveProfile';
import { formatKg, isBigChange, parseKg } from '../../src/lib/weight';
import { useAuthStore } from '../../src/stores/authStore';
import { colors, fontFamily, radius, spacing, text } from '../../src/theme/tokens';

const FIRST_SHOWN = 10;

/** The weight log: today's weight, a simple line, and every entry. */
export default function WeightScreen() {
  const goBack = useGoBack();
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id);
  const key = ['weights', userId];
  const log = useQuery({ queryKey: key, queryFn: fetchWeights, retry: shouldRetry });
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string>();
  /** A weight far from the last one, waiting for "Yes, this is right". */
  const [asking, setAsking] = useState<number | null>(null);
  const [saved, setSaved] = useState<SavedChange | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const { save } = useSaveProfile<Profile | SavedWeight>({}, (next, answer) => {
    if ('weights' in answer) {
      queryClient.setQueryData(key, answer.weights);
      setTyped('');
      setJustSaved(true);
    }
    setSaved(needsSheet(next, false) ? next : null);
  });

  const entries = log.data ?? [];
  const last = entries[entries.length - 1];
  const send = (kg: number) => {
    setAsking(null);
    setJustSaved(false);
    save.mutate(() => logWeight(kg));
  };
  const submit = () => {
    const kg = parseKg(typed);
    setError(kg === undefined ? WEIGHT_ERROR : undefined);
    if (kg === undefined) return;
    if (isBigChange(last?.weightKg, kg)) setAsking(kg);
    else send(kg);
  };
  const newestFirst = [...entries].reverse();
  const shown = showAll ? newestFirst : newestFirst.slice(0, FIRST_SHOWN);

  return (
    <>
      <Screen
        header={<BackHeader title="Weight log" onBack={goBack} />}
        paddingTop={spacing.md}
        footer={
          <>
            {save.isError && !saved ? (
              <Text style={text.error} accessibilityRole="alert" testID="save-error">
                {notSavedText(save.error)}
              </Text>
            ) : null}
            <Button title={save.isError && !saved ? 'Try again' : 'Save weight'} onPress={submit} loading={save.isPending} disabled={typed.trim() === ''} testID="weight-save" />
          </>
        }
      >
        <WeightField
          label="Today's weight (kg)"
          value={typed}
          error={error}
          onChange={(next) => {
            setTyped(next);
            setError(undefined);
            setJustSaved(false);
          }}
        />
        <Text style={text.small}>Weight goes up and down a little every day. That is normal. A new weight today replaces the earlier one.</Text>
        {justSaved ? (
          <Text style={[text.small, { color: colors.proteinText }]} accessibilityLiveRegion="polite" testID="weight-saved">
            Saved. Thank you for checking in.
          </Text>
        ) : null}

        {log.isPending ? <BlockSkeleton blocks={[180, 120]} label="Loading your weights" testID="weights-loading" /> : null}
        {log.isError && !log.data ? (
          <View style={styles.card}>
            <Text style={text.body}>We could not load your earlier weights. You can still save a new one.</Text>
            <Button title="Load again" variant="secondary" onPress={() => void log.refetch()} loading={log.isFetching} testID="weights-retry" />
          </View>
        ) : null}
        {entries.length > 1 ? (
          <View style={styles.card}>
            <WeightChart entries={entries} />
          </View>
        ) : null}
        {log.data && entries.length < 2 ? <Text style={text.body}>Add your weight once a week and you will see your line here.</Text> : null}
        {entries.length > 0 ? (
          <View style={styles.card} testID="weight-list">
            {shown.map((entry) => (
              <View key={entry.date} style={styles.row}>
                <Text style={text.label}>{entryDay(entry)}</Text>
                <Text style={styles.kg}>{`${formatKg(entry.weightKg)} kg`}</Text>
              </View>
            ))}
          </View>
        ) : null}
        {newestFirst.length > shown.length ? <Button title="Show all" variant="secondary" onPress={() => setShowAll(true)} testID="weights-all" /> : null}
      </Screen>
      {asking !== null && last ? (
        <Sheet title="Is this right?" onClose={() => setAsking(null)} testID="weight-ask">
          <Text style={text.body}>{`Your last weight was ${formatKg(last.weightKg)} kg. Now you typed ${formatKg(asking)} kg.`}</Text>
          <Button title="Yes, save it" onPress={() => send(asking)} testID="weight-yes" />
          <Button title="Change it" variant="secondary" onPress={() => setAsking(null)} testID="weight-change" />
        </Sheet>
      ) : null}
      {saved ? (
        <SavedSheet
          saved={saved}
          onCheckPlan={() => undefined}
          checking={false}
          onSwitched={(profile) => save.mutate(async () => ({ ...profile, calorieChange: joined(saved, profile) }))}
          onClose={() => setSaved(null)}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.cardLarge, padding: spacing.md, gap: spacing.xs },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 36 },
  kg: { fontFamily: fontFamily.bold, fontSize: 15, color: colors.ink },
});
