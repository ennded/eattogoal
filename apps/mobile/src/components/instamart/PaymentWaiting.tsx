import { useEffect, type ReactElement } from 'react';
import { useQuery } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { CircleAlert, WifiOff } from 'lucide-react-native';
import { describeInstamartError, fetchOrder, type SwiggyOrder } from '../../lib/instamartService';
import { shouldRetry } from '../../lib/planService';
import { colors } from '../../theme/tokens';
import { BlockSkeleton } from '../BlockSkeleton';
import { Button } from '../Button';
import { CenterMessage } from '../CenterMessage';
import { Screen } from '../Screen';
import { BusyCard } from './BusyCard';
import { OrderPlaced } from './OrderPlaced';

const ICON = { size: 40, color: colors.primary, strokeWidth: 2 } as const;
const isWaiting = (status: SwiggyOrder['status'] | undefined) => status === 'awaiting_payment' || status === 'placing';
const ENDED: Partial<Record<SwiggyOrder['status'], string>> = {
  failed: 'Order not placed',
  cancelled: 'Order cancelled',
  cart_changed: 'The bill changed',
};

interface PaymentWaitingProps {
  userId: string | undefined;
  orderId: string;
  header: ReactElement;
  /** Opens Swiggy's payment page again. Missing after the app was closed. */
  onPayAgain?: () => void;
  /** The order is finished: it is not "open" any more. */
  onFinished: () => void;
  onTryAgain: () => void;
  onConnectionLost: (err: unknown) => void;
  onOpenSwiggy: () => void;
  onDone: () => void;
}

/** Follows an order until Swiggy says how it ended. It never orders or pays by itself. */
export function PaymentWaiting({ userId, orderId, header, onPayAgain, onFinished, onTryAgain, onConnectionLost, onOpenSwiggy, onDone }: PaymentWaitingProps) {
  const query = useQuery({
    queryKey: ['instamart', userId, 'order', orderId],
    queryFn: () => fetchOrder(orderId),
    retry: shouldRetry,
    refetchInterval: (q) => (isWaiting(q.state.data?.status) ? q.state.data!.pollMs : false),
  });
  const order = query.data;
  const status = order?.status;
  const finished = status !== undefined && !isWaiting(status) && status !== 'unknown';

  useEffect(() => {
    if (!finished) return;
    onFinished();
    const type = status === 'placed' ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning;
    void Haptics.notificationAsync(type).catch(() => undefined);
    // Once per outcome, not each time the parent passes a new onFinished.
  }, [finished, status]);

  const swiggy = <Button title="Open Swiggy" variant="secondary" onPress={onOpenSwiggy} testID="order-open-swiggy" />;

  const lost = query.error ? describeInstamartError(query.error) : null;
  if (lost && (lost.kind === 'reconnect' || lost.kind === 'notConnected')) {
    return (
      <Screen header={header} footer={<Button title="Connect Swiggy" onPress={() => onConnectionLost(query.error)} testID="order-connect" />}>
        <CenterMessage icon={<CircleAlert {...ICON} />} title={lost.title} message="Connect Swiggy again to see how your order ended. Do not order again before that." />
      </Screen>
    );
  }
  if (!order) {
    if (!lost) {
      return (
        <Screen header={header}>
          <BlockSkeleton blocks={[120, 120]} label="Loading your order" testID="order-loading" />
        </Screen>
      );
    }
    return (
      <Screen
        header={header}
        footer={
          <>
            <Button title="Try again" onPress={() => void query.refetch()} loading={query.isFetching} testID="order-retry" />
            {swiggy}
          </>
        }
      >
        <CenterMessage icon={lost.offline ? <WifiOff {...ICON} /> : <CircleAlert {...ICON} />} title={lost.title} message={lost.message} />
      </Screen>
    );
  }

  if (order.status === 'placed') {
    return (
      <Screen
        header={header}
        footer={
          <>
            <Button title="Done" onPress={onDone} testID="order-done" />
            {swiggy}
          </>
        }
      >
        <OrderPlaced order={order} />
      </Screen>
    );
  }
  if (isWaiting(order.status)) {
    const upi = order.status === 'awaiting_payment';
    return (
      <Screen
        header={header}
        footer={
          <>
            {upi && onPayAgain ? <Button title="Open payment again" onPress={onPayAgain} testID="order-pay-again" /> : null}
            {swiggy}
          </>
        }
      >
        <BusyCard title={upi ? 'Waiting for your payment' : 'Placing your order'} message={lost ? `${lost.message} We keep checking.` : order.message} testID="order-waiting" />
      </Screen>
    );
  }
  if (order.status === 'unknown') {
    return (
      <Screen
        header={header}
        footer={
          <>
            <Button title="Check again" onPress={() => void query.refetch()} loading={query.isFetching} testID="order-check-again" />
            {swiggy}
          </>
        }
      >
        <CenterMessage icon={<CircleAlert {...ICON} />} title="We are not sure about this order" message={order.message} />
      </Screen>
    );
  }
  return (
    <Screen
      header={header}
      footer={
        <>
          <Button title="Check the bill again" onPress={onTryAgain} testID="order-try-again" />
          {swiggy}
        </>
      }
    >
      <CenterMessage icon={<CircleAlert {...ICON} />} title={ENDED[order.status] ?? 'Order not placed'} message={order.message} />
    </Screen>
  );
}
