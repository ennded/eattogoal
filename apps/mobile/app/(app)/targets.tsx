import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { CircleAlert, WifiOff } from 'lucide-react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { BackHeader } from '../../src/components/BackHeader';
import { BlockSkeleton } from '../../src/components/BlockSkeleton';
import { Button } from '../../src/components/Button';
import { CenterMessage } from '../../src/components/CenterMessage';
import { Screen } from '../../src/components/Screen';
import { ApiError, NetworkError } from '../../src/lib/api';
import { formatNumber } from '../../src/lib/format';
import { fetchTargets, redirectForPlanError, shouldRetry } from '../../src/lib/planService';
import { useAuthStore } from '../../src/stores/authStore';
import { colors, fontFamily, fontSize, radius, spacing, text } from '../../src/theme/tokens';

const ICON = { size: 40, color: colors.primary, strokeWidth: 2 } as const;

/** The saved daily targets from GET /profile/targets. Nothing is calculated here. */
export default function TargetsScreen() {
  const router = useRouter();
  const userId = useAuthStore((s) => s.user?.id);
  // The same query as the Plan tab.
  const targets = useQuery({ queryKey: ['targets', userId], queryFn: fetchTargets, retry: shouldRetry });

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/profile'));
  const redirect = redirectForPlanError(targets.isFetching ? null : targets.error, 'load');
  useEffect(() => {
    if (redirect) router.replace(redirect);
  }, [redirect, router]);

  const header = <BackHeader title="Your daily targets" onBack={goBack} />;

  if (redirect || targets.isPending) {
    return (
      <Screen header={header} gap={14}>
        <BlockSkeleton blocks={[96, 96, 96, 96]} label="Loading your targets" testID="targets-loading" />
      </Screen>
    );
  }

  if (!targets.data) {
    const err = targets.error;
    const notReady = err instanceof ApiError && err.code === 'TARGETS_NOT_COMPUTED';
    const footer = notReady ? (
      <Button title="Finish About you" onPress={() => router.replace('/home')} testID="targets-finish" />
    ) : (
      <Button title="Try again" onPress={() => void targets.refetch()} loading={targets.isFetching} testID="targets-retry" />
    );
    const title = err instanceof NetworkError ? "Can't reach Eat2Goal" : notReady ? 'Your targets are not ready' : "We couldn't load your targets";
    const message =
      err instanceof NetworkError
        ? err.message
        : notReady
          ? 'Finish the About you steps and we will work them out.'
          : 'Something went wrong on our side. Please try again.';
    return (
      <Screen header={header} footer={footer}>
        <CenterMessage icon={err instanceof NetworkError ? <WifiOff {...ICON} /> : <CircleAlert {...ICON} />} title={title} message={message} />
      </Screen>
    );
  }

  const { calories, protein, carbs, fat } = targets.data.targets;
  const rows = [
    { key: 'calories', value: `${formatNumber(calories)} kcal`, name: 'Calories', line: 'The energy you get from food each day.', dot: colors.primary },
    { key: 'protein', value: `${formatNumber(protein)} g`, name: 'Protein', line: 'Builds and repairs muscle, and keeps you full.', dot: colors.protein },
    { key: 'carbs', value: `${formatNumber(carbs)} g`, name: 'Carbs', line: 'Your main source of energy, from grains, dals and fruit.', dot: colors.carbs },
    { key: 'fat', value: `${formatNumber(fat)} g`, name: 'Fat', line: 'Helps your body use vitamins and make hormones.', dot: colors.fat },
  ];

  return (
    <Screen header={header} gap={12}>
      <Text style={text.body}>What your meal plan aims for every day.</Text>
      {rows.map((row) => (
        <Animated.View key={row.key} entering={FadeIn.duration(220)} style={styles.card} testID={`target-${row.key}`}>
          <View style={styles.top}>
            <View style={[styles.dot, { backgroundColor: row.dot }]} />
            <Text style={styles.name}>{row.name}</Text>
            <Text style={styles.value}>{row.value}</Text>
          </View>
          <Text style={text.small}>{row.line}</Text>
        </Animated.View>
      ))}
      <Text style={styles.disclaimer}>General wellness guidance, not medical advice.</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, padding: spacing.md, gap: 4 },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  dot: { width: 10, height: 10, borderRadius: 5 },
  name: { flex: 1, fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
  value: { fontFamily: fontFamily.extrabold, fontSize: 20, color: colors.ink },
  disclaimer: { fontFamily: fontFamily.regular, fontSize: fontSize.caption, color: colors.inkSoft, textAlign: 'center' },
});
