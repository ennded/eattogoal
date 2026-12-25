import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { ShoppingCart } from 'lucide-react-native';
import { describeInstamartError, disconnectInstamart, fetchInstamartStatus } from '../../lib/instamartService';
import { shouldRetry } from '../../lib/planService';
import { useAuthStore } from '../../stores/authStore';
import { useInstamartStore } from '../../stores/instamartStore';
import { colors, fontFamily, fontSize, radius, sizes, spacing, text } from '../../theme/tokens';
import { Button } from '../Button';
import { Sheet } from '../grocery/Sheet';

/** Profile: the Swiggy connection, with Disconnect. Hidden when the feature is off or the status did not load. */
export function SwiggyProfileRow() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id);
  const status = useQuery({ queryKey: ['instamart', userId], queryFn: fetchInstamartStatus, retry: shouldRetry });
  const [asking, setAsking] = useState(false);
  const disconnect = useMutation({
    mutationFn: disconnectInstamart,
    onSuccess: async () => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setAsking(false);
      useInstamartStore.getState().reset();
      queryClient.setQueryData(['instamart', userId], { connected: false, connectedAt: null });
      await queryClient.invalidateQueries({ queryKey: ['instamart', userId] });
    },
  });

  if (!status.data) return null;
  const connected = status.data.connected;
  const close = () => {
    if (!disconnect.isPending) setAsking(false);
  };

  return (
    <View style={styles.row} testID="swiggy-row">
      <View style={styles.top}>
        <ShoppingCart size={22} color={colors.primary} strokeWidth={2} />
        <View style={styles.text}>
          <Text style={styles.title}>Swiggy Instamart</Text>
          <Text style={text.small} testID="swiggy-state">
            {connected ? 'Connected. Eat2Goal can fill your cart, never order or pay.' : 'Not connected. Connect from your grocery list.'}
          </Text>
        </View>
      </View>
      {connected ? (
        <Button
          title="Disconnect Swiggy"
          variant="secondary"
          onPress={() => {
            disconnect.reset();
            setAsking(true);
          }}
          testID="swiggy-disconnect"
        />
      ) : null}

      {asking ? (
        <Sheet title="Disconnect Swiggy?" onClose={close} testID="disconnect-sheet">
          <Text style={text.body}>
            Eat2Goal will stop using your Swiggy account and delete its Swiggy login. Your Swiggy cart and orders stay as they are.
          </Text>
          {disconnect.error ? (
            <Text style={text.error} accessibilityRole="alert">
              {describeInstamartError(disconnect.error).message}
            </Text>
          ) : null}
          <Button title="Disconnect" onPress={() => disconnect.mutate()} loading={disconnect.isPending} testID="disconnect-confirm" />
          <Button title="Keep connected" variant="secondary" onPress={close} disabled={disconnect.isPending} testID="disconnect-cancel" />
        </Sheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    gap: spacing.sm,
    minHeight: sizes.touchLarge + 16,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.card,
    padding: spacing.md,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  text: { flex: 1, gap: 2 },
  title: { fontFamily: fontFamily.bold, fontSize: fontSize.body, color: colors.ink },
});
