import { useEffect, useMemo, useRef } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { CircleAlert, Plug, WifiOff } from 'lucide-react-native';
import { BackHeader } from '../../../src/components/BackHeader';
import { BusyCard } from '../../../src/components/instamart/BusyCard';
import { Button } from '../../../src/components/Button';
import { CenterMessage } from '../../../src/components/CenterMessage';
import { Screen } from '../../../src/components/Screen';
import { completeConnect, describeInstamartError, readReturnParams, returnErrorText } from '../../../src/lib/instamartService';
import { useAuthStore } from '../../../src/stores/authStore';
import { colors } from '../../../src/theme/tokens';

const ICON = { size: 40, color: colors.primary, strokeWidth: 2 } as const;

/**
 * eat2goal://instamart/connected?code=... (or ?error=...). The API's Swiggy callback sends the browser here.
 * The one-time code is linked with the signed-in user's own login, then the cart fill goes on.
 */
export default function InstamartConnected() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id);
  const raw = useLocalSearchParams<{ code?: string; error?: string }>();
  const params = useMemo(() => readReturnParams(raw), [raw]);
  const code = 'code' in params ? params.code : null;

  const backToFlow = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/instamart');
  };

  const header = <BackHeader title="Connect Swiggy" onBack={backToFlow} />;

  const complete = useMutation({
    mutationFn: completeConnect,
    onSuccess: async () => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      await queryClient.invalidateQueries({ queryKey: ['instamart', userId] });
      backToFlow();
    },
  });
  // Once per code, even if the screen renders again.
  const sent = useRef<string | null>(null);
  useEffect(() => {
    if (code && sent.current !== code) {
      sent.current = code;
      complete.mutate(code);
    }
  }, [code, complete]);

  const again = <Button title="Back to Swiggy cart" onPress={backToFlow} testID="connected-back" />;

  if (!code) {
    const words = returnErrorText('error' in params ? params.error : 'missing');
    return (
      <Screen header={header} footer={again}>
        <CenterMessage icon={<Plug {...ICON} />} title={words.title} message={words.message} />
      </Screen>
    );
  }

  if (complete.isError) {
    const p = describeInstamartError(complete.error);
    const retry = p.offline || p.kind === 'down';
    return (
      <Screen
        header={header}
        footer={retry ? <Button title="Try again" onPress={() => complete.mutate(code)} testID="connected-retry" /> : again}
      >
        <CenterMessage icon={p.offline ? <WifiOff {...ICON} /> : <CircleAlert {...ICON} />} title={p.title} message={p.message} />
      </Screen>
    );
  }

  return (
    <Screen header={header}>
      <BusyCard title="Connecting Swiggy" message="Linking Swiggy with your Eat2Goal account." testID="connected-busy" />
    </Screen>
  );
}
