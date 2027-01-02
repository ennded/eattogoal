import { useEffect } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { CircleAlert, WifiOff } from 'lucide-react-native';
import type { OwnDishCopy, OwnDishResponse } from '@eat2goal/shared';
import { BackHeader } from '../../../src/components/BackHeader';
import { BlockSkeleton } from '../../../src/components/BlockSkeleton';
import { Button } from '../../../src/components/Button';
import { CenterMessage } from '../../../src/components/CenterMessage';
import { OwnDishForm } from '../../../src/components/ownDish/OwnDishForm';
import { Screen } from '../../../src/components/Screen';
import { EMPTY_FORM, describeOwnDishError, fetchDishCopy, fetchOwnDish, toForm } from '../../../src/lib/ownDishService';
import { redirectForPlanError, shouldRetry } from '../../../src/lib/planService';
import { useAuthStore } from '../../../src/stores/authStore';
import { colors } from '../../../src/theme/tokens';

const ICON = { size: 40, color: colors.primary, strokeWidth: 2 } as const;

/** A new own dish: empty, as a copy of a recipe (`from`, with its `sides`), or an own dish to edit (`id`). */
export default function EditOwnDishScreen() {
  const router = useRouter();
  const { id, from, sides } = useLocalSearchParams<{ id?: string; from?: string; sides?: string }>();
  const userId = useAuthStore((s) => s.user?.id);
  const title = id ? 'Edit dish' : from ? 'Change this dish' : 'New dish';
  const start = useQuery<OwnDishResponse | OwnDishCopy>({
    queryKey: id ? ['ownDish', userId, id] : ['ownDishCopy', userId, from, sides ?? ''],
    queryFn: () => (id ? fetchOwnDish(id) : fetchDishCopy(from!, sides)),
    enabled: Boolean(id ?? from),
    retry: shouldRetry,
    // Never under what the user is typing.
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/own-dish'));
  const redirect = redirectForPlanError(start.error, 'load');
  useEffect(() => {
    if (redirect) router.replace(redirect);
  }, [redirect, router]);

  if ((id ?? from) && !start.data) {
    const header = <BackHeader title={title} onBack={goBack} />;
    if (!start.isError || redirect) {
      return (
        <Screen header={header} gap={14}>
          <BlockSkeleton blocks={[56, 80, 160, 160]} label="Loading the dish" testID="own-form-loading" />
        </Screen>
      );
    }
    const problem = describeOwnDishError(start.error, 'load');
    return (
      <Screen header={header} footer={<Button title="Try again" onPress={() => void start.refetch()} loading={start.isFetching} testID="own-form-retry" />}>
        <CenterMessage icon={problem.offline ? <WifiOff {...ICON} /> : <CircleAlert {...ICON} />} title={problem.title} message={problem.message} />
      </Screen>
    );
  }

  const optional = start.data && 'optionalItems' in start.data ? start.data.optionalItems : [];
  const note = from
    ? `This makes your own copy. The recipe stays the same.${optional.length > 0 ? ` Not copied, because it is optional: ${optional.join(', ')}.` : ''}`
    : id
      ? 'A plan that already has this dish keeps the old version.'
      : undefined;
  return (
    <OwnDishForm
      key={id ?? from ?? 'new'}
      title={title}
      start={start.data ? toForm(start.data) : EMPTY_FORM}
      id={id}
      note={note}
      onSaved={(dish) => router.dismissTo({ pathname: '/own-dish', params: { saved: dish.id } })}
      onLeave={goBack}
    />
  );
}

