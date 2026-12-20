import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { goalSelectionSchema, type HealthResponse } from '@eat2goal/shared';
import { fetchHealth } from '../src/lib/health';

// Proves the shared package works in the app: a sample object parsed by a shared Zod schema.
const sampleGoal = goalSelectionSchema.parse({ mainGoal: 'lose', addOns: ['more_protein'] });

type HealthState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'success'; data: HealthResponse };

export default function SpikeScreen() {
  const [health, setHealth] = useState<HealthState>({ status: 'loading' });

  const load = useCallback(async () => {
    setHealth({ status: 'loading' });
    try {
      setHealth({ status: 'success', data: await fetchHealth() });
    } catch (err) {
      setHealth({ status: 'error', message: err instanceof Error ? err.message : 'Unknown error' });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <SafeAreaView style={styles.page}>
      <Text style={styles.title}>Eat2Goal</Text>
      <Text style={styles.subtitle}>Expo spike</Text>

      <View style={styles.card}>
        <Text style={styles.label}>Shared package</Text>
        <Text style={styles.value} testID="shared-value">
          Shared OK: goal = {sampleGoal.mainGoal}, add-on = {sampleGoal.addOns.join(', ')}
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>API health</Text>
        {health.status === 'loading' && (
          <View style={styles.row}>
            <ActivityIndicator color="#17734B" />
            <Text style={styles.value}>Checking the API…</Text>
          </View>
        )}
        {health.status === 'success' && (
          <Text style={[styles.value, styles.success]} testID="health-success">
            API connected: status {health.data.status}, database {health.data.db}, v{health.data.version}
          </Text>
        )}
        {health.status === 'error' && (
          <View style={styles.errorBox}>
            <Text style={[styles.value, styles.error]} testID="health-error">
              API not reachable: {health.message}
            </Text>
            <Pressable accessibilityRole="button" onPress={() => void load()} style={styles.button}>
              <Text style={styles.buttonText}>Try again</Text>
            </Pressable>
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F4F7F3', padding: 20, gap: 16 },
  title: { fontSize: 28, fontWeight: '700', color: '#14201A' },
  subtitle: { fontSize: 14, color: '#55635B', marginTop: -12 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#D5DED7',
    padding: 16,
    gap: 8,
  },
  label: { fontSize: 12, fontWeight: '600', color: '#55635B', textTransform: 'uppercase' },
  value: { fontSize: 16, color: '#14201A' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  success: { color: '#2E9E5B' },
  error: { color: '#C0392B' },
  errorBox: { gap: 12 },
  button: {
    minHeight: 44,
    borderRadius: 999,
    backgroundColor: '#17734B',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    alignSelf: 'flex-start',
  },
  buttonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
});
